package com.example.AIoTLibTQB.service;

import com.example.AIoTLibTQB.configuration.CustomJwtDecoder;
import com.example.AIoTLibTQB.document.Role;
import com.example.AIoTLibTQB.document.User;
import com.example.AIoTLibTQB.dto.request.PasswordChangeRequest;
import com.example.AIoTLibTQB.dto.request.UserCreationRequest;
import com.example.AIoTLibTQB.dto.request.UserStatusRequest;
import com.example.AIoTLibTQB.dto.request.UserUpdateRequest;
import com.example.AIoTLibTQB.dto.response.PageResponse;
import com.example.AIoTLibTQB.dto.response.UserResponse;
import com.example.AIoTLibTQB.enums.ErrorCode;
import com.example.AIoTLibTQB.enums.Permission;
import com.example.AIoTLibTQB.exception.AppException;
import com.example.AIoTLibTQB.mapper.UserMapper;
import com.example.AIoTLibTQB.repository.RoleRepository;
import com.example.AIoTLibTQB.repository.UserRepository;
import lombok.AccessLevel;
import lombok.experimental.FieldDefaults;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.security.access.prepost.PostAuthorize;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Collection;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Objects;
import java.util.Set;

@Service
@FieldDefaults(level = AccessLevel.PRIVATE, makeFinal = true)
public class UserService {

    UserRepository userRepository;
    UserMapper userMapper;
    PasswordEncoder passwordEncoder;
    RoleRepository roleRepository;
    ZoneAccessService zoneAccessService;

    @Autowired(required = false)
    @lombok.experimental.NonFinal
    CustomJwtDecoder customJwtDecoder;

    public void setCustomJwtDecoder(CustomJwtDecoder customJwtDecoder) {
        this.customJwtDecoder = customJwtDecoder;
    }

    public UserService(
            UserRepository userRepository,
            UserMapper userMapper,
            PasswordEncoder passwordEncoder,
            RoleRepository roleRepository) {
        this(userRepository, userMapper, passwordEncoder, roleRepository, null);
    }

    @Autowired
    public UserService(
            UserRepository userRepository,
            UserMapper userMapper,
            PasswordEncoder passwordEncoder,
            RoleRepository roleRepository,
            @Autowired(required = false) ZoneAccessService zoneAccessService) {
        this.userRepository = userRepository;
        this.userMapper = userMapper;
        this.passwordEncoder = passwordEncoder;
        this.roleRepository = roleRepository;
        this.zoneAccessService = zoneAccessService;
    }

    private boolean hasManageUsersAuthority(Authentication auth) {
        return auth != null
                && auth.getAuthorities() != null
                && auth.getAuthorities().stream()
                .anyMatch(a -> Permission.MANAGE_USERS.name().equals(a.getAuthority()));
    }

    private boolean hasAdminAuthority(Authentication auth) {
        return auth != null
                && auth.getAuthorities() != null
                && auth.getAuthorities().stream()
                .anyMatch(a -> com.example.AIoTLibTQB.enums.Role.ADMIN.name().equals(a.getAuthority())
                        || ("ROLE_" + com.example.AIoTLibTQB.enums.Role.ADMIN.name()).equals(a.getAuthority()));
    }

    private void assertRoleAssignmentAllowed(Authentication auth, Collection<String> requestedRoles) {
        if (requestedRoles == null || requestedRoles.isEmpty()) {
            return;
        }
        boolean assignsAdmin = requestedRoles.stream()
                .anyMatch(r -> r != null && com.example.AIoTLibTQB.enums.Role.ADMIN.name().equalsIgnoreCase(r.trim()));
        if (assignsAdmin && !hasAdminAuthority(auth)) {
            throw new AppException(ErrorCode.UNAUTHORIZED);
        }
    }

    private boolean isTargetAdmin(User user) {
        return user != null
                && user.getRoles() != null
                && user.getRoles().stream()
                .filter(Objects::nonNull)
                .map(Role::getName)
                .filter(Objects::nonNull)
                .anyMatch(name -> com.example.AIoTLibTQB.enums.Role.ADMIN.name().equalsIgnoreCase(name.trim()));
    }

    private void assertAdminTargetProtected(Authentication auth, User targetUser) {
        if (isTargetAdmin(targetUser) && !hasAdminAuthority(auth)) {
            throw new AppException(ErrorCode.UNAUTHORIZED);
        }
    }

    private void assertNotLastActiveAdmin(User targetUser) {
        if (!isTargetAdmin(targetUser) || !targetUser.isActive()) {
            return;
        }
        List<User> admins = userRepository.findByRolesName(com.example.AIoTLibTQB.enums.Role.ADMIN.name());
        if (admins == null || admins.isEmpty()) {
            return;
        }
        long otherActiveAdmins = admins.stream()
                .filter(Objects::nonNull)
                .filter(User::isActive)
                .filter(u -> !Objects.equals(u.getId(), targetUser.getId()))
                .count();
        if (otherActiveAdmins == 0) {
            throw new AppException(ErrorCode.LAST_ACTIVE_ADMIN);
        }
    }

    private void validatePasswordByteLength(String password) {
        if (password != null && password.getBytes(StandardCharsets.UTF_8).length > 72) {
            throw new AppException(ErrorCode.PASSWORD_TOO_LONG);
        }
    }

    private List<Role> resolveRequestedRolesStrict(Collection<String> rawRoles) {
        Set<String> requestedNames = new LinkedHashSet<>();
        for (String raw : rawRoles) {
            if (raw != null && !raw.isBlank()) {
                requestedNames.add(raw.trim());
            }
        }
        if (requestedNames.isEmpty()) {
            return List.of();
        }
        List<Role> found = roleRepository.findAllById(rawRoles);
        if (found == null || found.size() < requestedNames.size()) {
            throw new AppException(ErrorCode.ROLE_NOT_EXISTED);
        }
        return found;
    }

    private void evictJwtCache(String username) {
        if (customJwtDecoder != null && username != null && !username.isBlank()) {
            customJwtDecoder.evictUser(username);
        }
    }

    private Set<String> validateAndNormalizeZones(Collection<String> rawZones) {
        Set<String> normalized = new HashSet<>();
        if (rawZones == null) {
            return normalized;
        }
        for (String zoneId : rawZones) {
            if (zoneId == null || zoneId.isBlank()) {
                continue;
            }
            String trimmed = zoneId.trim();
            if (zoneAccessService != null) {
                zoneAccessService.assertKnownZone(trimmed);
            }
            normalized.add(trimmed);
        }
        return normalized;
    }

    @PreAuthorize("hasAuthority('MANAGE_USERS')")
    public UserResponse create(UserCreationRequest request) {
        String normalizedUsername = request.getUsername() != null ? request.getUsername().trim() : "";
        if (userRepository.existsByUsername(normalizedUsername)) {
            throw new AppException(ErrorCode.USER_EXISTED);
        }
        validatePasswordByteLength(request.getPassword());

        User user = userMapper.toUser(request);
        user.setUsername(normalizedUsername);
        user.setPassword(passwordEncoder.encode(request.getPassword()));
        if (request.getEmail() != null && request.getEmail().isBlank()) {
            user.setEmail(null);
        }
        if (request.getPhone() != null && request.getPhone().isBlank()) {
            user.setPhone(null);
        }

        Role defaultRole = roleRepository.findById(com.example.AIoTLibTQB.enums.Role.USER.name())
                .orElseThrow(() -> new AppException(ErrorCode.ROLE_NOT_EXISTED));
        user.setRoles(new HashSet<>(List.of(defaultRole)));

        var auth = SecurityContextHolder.getContext().getAuthentication();
        boolean canManageUsers = hasManageUsersAuthority(auth);
        if (canManageUsers && request.getRoles() != null && !request.getRoles().isEmpty()) {
            assertRoleAssignmentAllowed(auth, request.getRoles());
            List<Role> customRoles = resolveRequestedRolesStrict(request.getRoles());
            if (!customRoles.isEmpty()) {
                user.setRoles(new HashSet<>(customRoles));
            }
        }
        if (!canManageUsers) {
            user.setAssignedZones(new HashSet<>());
        } else if (request.getAssignedZones() != null) {
            user.setAssignedZones(validateAndNormalizeZones(request.getAssignedZones()));
        }

        return userMapper.toUserResponse(userRepository.save(user));
    }

    public UserResponse getMyInfo() {
        String username = SecurityContextHolder.getContext().getAuthentication().getName();
        User user = userRepository.findByUsername(username)
                .orElseThrow(() -> new AppException(ErrorCode.USER_DID_NOT_EXIST));
        return userMapper.toUserResponse(user);
    }

    @PreAuthorize("hasAuthority('MANAGE_USERS')")
    public PageResponse<UserResponse> getAll(Pageable pageable) {
        Page<User> page = userRepository.findAll(pageable);
        List<UserResponse> content = userMapper.toUserResponses(page.getContent());
        return PageResponse.<UserResponse>builder()
                .content(content)
                .page(page.getNumber())
                .size(page.getSize())
                .totalElements(page.getTotalElements())
                .totalPages(page.getTotalPages())
                .last(page.isLast())
                .build();
    }

    @PostAuthorize("hasAuthority('MANAGE_USERS') or returnObject.username == authentication.name")
    public UserResponse getByID(String id) {
        User user = userRepository.findById(id)
                .orElseThrow(() -> new AppException(ErrorCode.USER_DID_NOT_EXIST));
        return userMapper.toUserResponse(user);
    }

    public UserResponse update(UserUpdateRequest request, String id) {
        User user = userRepository.findById(id)
                .orElseThrow(() -> new AppException(ErrorCode.USER_DID_NOT_EXIST));

        var auth = SecurityContextHolder.getContext().getAuthentication();
        boolean canManageUsers = hasManageUsersAuthority(auth);
        boolean isSelf = auth != null && user.getUsername() != null && user.getUsername().equals(auth.getName());

        if (!canManageUsers && !isSelf) {
            throw new AppException(ErrorCode.UNAUTHORIZED);
        }
        if (canManageUsers && !isSelf) {
            assertAdminTargetProtected(auth, user);
        }

        userMapper.updateUser(user, request);
        if (request.getEmail() != null && request.getEmail().isBlank()) {
            user.setEmail(null);
        }
        if (request.getPhone() != null && request.getPhone().isBlank()) {
            user.setPhone(null);
        }

        boolean credentialsChanged = false;
        Instant truncatedNow = Instant.now().truncatedTo(ChronoUnit.SECONDS);

        if (canManageUsers && request.getPassword() != null && !request.getPassword().isBlank()) {
            validatePasswordByteLength(request.getPassword());
            user.setPassword(passwordEncoder.encode(request.getPassword()));
            user.setCredentialsUpdatedAt(truncatedNow);
            credentialsChanged = true;
        }

        if (canManageUsers) {
            if (request.getRoles() != null) {
                assertRoleAssignmentAllowed(auth, request.getRoles());
                List<Role> roles = resolveRequestedRolesStrict(request.getRoles());
                boolean keepsAdmin = roles.stream()
                        .filter(Objects::nonNull)
                        .map(Role::getName)
                        .filter(Objects::nonNull)
                        .anyMatch(name -> com.example.AIoTLibTQB.enums.Role.ADMIN.name().equalsIgnoreCase(name.trim()));
                if (isTargetAdmin(user) && !keepsAdmin) {
                    assertNotLastActiveAdmin(user);
                }
                user.setRoles(new HashSet<>(roles));
                user.setCredentialsUpdatedAt(truncatedNow);
                credentialsChanged = true;
            }
            if (request.getAssignedZones() != null) {
                user.setAssignedZones(validateAndNormalizeZones(request.getAssignedZones()));
                user.setCredentialsUpdatedAt(truncatedNow);
                credentialsChanged = true;
            }
        }

        User saved = userRepository.save(user);
        if (credentialsChanged) {
            evictJwtCache(user.getUsername());
        }
        return userMapper.toUserResponse(saved);
    }

    public void changePassword(PasswordChangeRequest request) {
        var auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth == null || auth.getName() == null) {
            throw new AppException(ErrorCode.UNAUTHENTICATED);
        }
        validatePasswordByteLength(request.getNewPassword());
        String currentUsername = auth.getName();
        User user = userRepository.findByUsername(currentUsername)
                .orElseThrow(() -> new AppException(ErrorCode.USER_DID_NOT_EXIST));

        if (!passwordEncoder.matches(request.getOldPassword(), user.getPassword())) {
            throw new AppException(ErrorCode.OLD_PASSWORD_INCORRECT);
        }

        if (request.getOldPassword().equals(request.getNewPassword())) {
            throw new AppException(ErrorCode.PASSWORD_SAME_AS_OLD);
        }

        user.setPassword(passwordEncoder.encode(request.getNewPassword()));
        user.setCredentialsUpdatedAt(Instant.now().truncatedTo(ChronoUnit.SECONDS));
        userRepository.save(user);
        evictJwtCache(currentUsername);
    }

    @PreAuthorize("hasAuthority('MANAGE_USERS')")
    public UserResponse toggleStatus(String id, UserStatusRequest request) {
        if (request == null || request.getActive() == null) {
            throw new AppException(ErrorCode.INVALID_REQUEST_PAYLOAD);
        }
        User user = userRepository.findById(id)
                .orElseThrow(() -> new AppException(ErrorCode.USER_DID_NOT_EXIST));

        boolean activeFlag = Boolean.TRUE.equals(request.getActive());
        var auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth != null && user.getUsername().equals(auth.getName()) && !activeFlag) {
            throw new AppException(ErrorCode.CANNOT_DEACTIVATE_SELF);
        }
        if (auth != null) {
            assertAdminTargetProtected(auth, user);
        }
        if (!activeFlag) {
            assertNotLastActiveAdmin(user);
        }

        user.setActive(activeFlag);
        user.setCredentialsUpdatedAt(Instant.now().truncatedTo(ChronoUnit.SECONDS));
        User saved = userRepository.save(user);
        evictJwtCache(user.getUsername());
        return userMapper.toUserResponse(saved);
    }

    @PreAuthorize("hasAuthority('MANAGE_USERS')")
    public void deleteById(String id) {
        User user = userRepository.findById(id)
                .orElseThrow(() -> new AppException(ErrorCode.USER_DID_NOT_EXIST));
        var auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth != null && user.getUsername().equals(auth.getName())) {
            throw new AppException(ErrorCode.CANNOT_DELETE_SELF);
        }
        if (auth != null) {
            assertAdminTargetProtected(auth, user);
        }
        assertNotLastActiveAdmin(user);
        userRepository.deleteById(id);
        evictJwtCache(user.getUsername());
    }
}
