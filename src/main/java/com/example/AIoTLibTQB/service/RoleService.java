package com.example.AIoTLibTQB.service;

import com.example.AIoTLibTQB.configuration.CustomJwtDecoder;
import com.example.AIoTLibTQB.document.Permission;
import com.example.AIoTLibTQB.document.Role;
import com.example.AIoTLibTQB.document.User;
import com.example.AIoTLibTQB.dto.request.RoleRequest;
import com.example.AIoTLibTQB.dto.response.RoleResponse;
import com.example.AIoTLibTQB.enums.ErrorCode;
import com.example.AIoTLibTQB.exception.AppException;
import com.example.AIoTLibTQB.mapper.RoleMapper;
import com.example.AIoTLibTQB.repository.PermissionRepository;
import com.example.AIoTLibTQB.repository.RoleRepository;
import com.example.AIoTLibTQB.repository.UserRepository;
import com.mongodb.client.result.UpdateResult;
import lombok.AccessLevel;
import lombok.RequiredArgsConstructor;
import lombok.experimental.FieldDefaults;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.data.mongodb.core.query.Update;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

@Slf4j
@Service
@RequiredArgsConstructor
@FieldDefaults(level = AccessLevel.PRIVATE, makeFinal = true)
public class RoleService {

    RoleRepository roleRepository;
    PermissionRepository permissionRepository;
    UserRepository userRepository;
    RoleMapper roleMapper;
    MongoTemplate mongoTemplate;

    @Autowired(required = false)
    @lombok.experimental.NonFinal
    CustomJwtDecoder customJwtDecoder;

    public void setCustomJwtDecoder(CustomJwtDecoder customJwtDecoder) {
        this.customJwtDecoder = customJwtDecoder;
    }

    public RoleResponse create(RoleRequest request) {
        String normalizedName = request.getName() != null ? request.getName().trim().toUpperCase(Locale.ROOT) : "";
        if (normalizedName.isEmpty()) {
            throw new AppException(ErrorCode.ROLE_NAME_REQUIRED);
        }
        if (roleRepository.existsById(normalizedName)) {
            throw new AppException(ErrorCode.ROLE_EXISTED);
        }

        Role role = roleMapper.toRole(request);
        role.setName(normalizedName);

        if (request.getPermissions() != null && !request.getPermissions().isEmpty()) {
            List<Permission> permissions = resolvePermissionsStrict(request.getPermissions());
            role.setPermissions(new HashSet<>(permissions));
        }

        return roleMapper.toRoleResponse(roleRepository.save(role));
    }

    public List<RoleResponse> getListRole() {
        return roleMapper.toRoleResponses(roleRepository.findAll());
    }

    public RoleResponse update(String roleName, RoleRequest request) {
        String normalizedName = roleName != null ? roleName.trim().toUpperCase(Locale.ROOT) : "";
        Role role = roleRepository.findById(normalizedName)
                .orElseThrow(() -> new AppException(ErrorCode.ROLE_NOT_EXISTED));

        if (request.getDescription() != null) {
            role.setDescription(request.getDescription());
        }

        if (request.getPermissions() != null) {
            Set<String> normalizedRequested = normalizePermissionNames(request.getPermissions());
            if ("ADMIN".equalsIgnoreCase(role.getName())) {
                boolean requestedCoreAdminPerms =
                        normalizedRequested.contains(com.example.AIoTLibTQB.enums.Permission.MANAGE_ROLES.name())
                        && normalizedRequested.contains(com.example.AIoTLibTQB.enums.Permission.MANAGE_USERS.name());
                if (!requestedCoreAdminPerms) {
                    throw new AppException(ErrorCode.ADMIN_CORE_PERMISSION_LOCKED);
                }
            }
            List<Permission> permissions = resolvePermissionsStrict(request.getPermissions());
            if ("ADMIN".equalsIgnoreCase(role.getName())) {
                Set<String> resolvedNames = new HashSet<>();
                for (Permission permission : permissions) {
                    if (permission != null && permission.getName() != null) {
                        resolvedNames.add(permission.getName());
                    }
                }
                boolean hasCoreAdminPerms =
                        resolvedNames.contains(com.example.AIoTLibTQB.enums.Permission.MANAGE_ROLES.name())
                        && resolvedNames.contains(com.example.AIoTLibTQB.enums.Permission.MANAGE_USERS.name());
                if (!hasCoreAdminPerms) {
                    throw new AppException(ErrorCode.ADMIN_CORE_PERMISSION_LOCKED);
                }
            }
            role.setPermissions(new HashSet<>(permissions));
        }

        Role updatedRole = roleRepository.save(role);

        syncRoleInUsers(updatedRole);
        evictAllUsersJwtCache();

        return roleMapper.toRoleResponse(updatedRole);
    }

    public void delete(String name) {
        String normalizedName = name != null ? name.trim().toUpperCase(Locale.ROOT) : "";
        for (com.example.AIoTLibTQB.enums.Role systemRole : com.example.AIoTLibTQB.enums.Role.values()) {
            if (systemRole.name().equalsIgnoreCase(normalizedName)) {
                throw new AppException(ErrorCode.CANNOT_DELETE_SYSTEM_ROLE);
            }
        }
        if (!roleRepository.existsById(normalizedName)) {
            throw new AppException(ErrorCode.ROLE_NOT_EXISTED);
        }
        Query query = Query.query(Criteria.where("roles.name").is(normalizedName));
        Update update = new Update()
                .pull("roles", Query.query(Criteria.where("name").is(normalizedName)))
                .set("credentialsUpdatedAt", Instant.now().truncatedTo(ChronoUnit.SECONDS));
        UpdateResult result = mongoTemplate.updateMulti(query, update, User.class);
        if (result != null) {
            log.info("Revoked role '{}' from {} user(s) via updateMulti", normalizedName, result.getModifiedCount());
        }
        roleRepository.deleteById(normalizedName);
        evictAllUsersJwtCache();
    }

    public void deleteRole(String name) {
        delete(name);
    }

    public void syncRoleInUsers(Role updatedRole) {
        if (updatedRole == null || updatedRole.getName() == null) {
            return;
        }
        Query query = Query.query(Criteria.where("roles.name").is(updatedRole.getName()));
        Update update = new Update()
                .set("roles.$", updatedRole)
                .set("credentialsUpdatedAt", Instant.now().truncatedTo(ChronoUnit.SECONDS));

        UpdateResult result = mongoTemplate.updateMulti(query, update, User.class);
        if (result != null) {
            log.info("Synced updated role '{}' into {} user(s) via updateMulti",
                    updatedRole.getName(), result.getModifiedCount());
        }
    }

    private Set<String> normalizePermissionNames(Set<String> rawPermissions) {
        Set<String> normalized = new LinkedHashSet<>();
        for (String perm : rawPermissions) {
            if (perm != null && !perm.isBlank()) {
                normalized.add(perm.trim().toUpperCase(Locale.ROOT));
            }
        }
        return normalized;
    }

    private List<Permission> resolvePermissionsStrict(Set<String> rawPermissions) {
        Set<String> normalized = normalizePermissionNames(rawPermissions);
        if (normalized.isEmpty()) {
            return List.of();
        }
        List<Permission> found = permissionRepository.findAllById(rawPermissions);
        if (found == null || found.size() < normalized.size()) {
            throw new AppException(ErrorCode.PERMISSION_NOT_EXISTED);
        }
        return found;
    }

    private void evictAllUsersJwtCache() {
        if (customJwtDecoder != null) {
            customJwtDecoder.evictAllUsers();
        }
    }
}
