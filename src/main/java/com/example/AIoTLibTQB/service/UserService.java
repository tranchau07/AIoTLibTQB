package com.example.AIoTLibTQB.service;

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

import java.time.Instant;
import java.util.Collection;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

@Service
@FieldDefaults(level = AccessLevel.PRIVATE, makeFinal = true)
public class UserService {

    UserRepository userRepository;
    UserMapper userMapper;
    PasswordEncoder passwordEncoder;
    RoleRepository roleRepository;
    ZoneAccessService zoneAccessService;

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
        if (userRepository.existsByUsername(request.getUsername())) {
            throw new AppException(ErrorCode.USER_EXISTED);
        }

        User user = userMapper.toUser(request);
        user.setPassword(passwordEncoder.encode(request.getPassword()));

        Role defaultRole = roleRepository.findById(com.example.AIoTLibTQB.enums.Role.USER.name())
                .orElseThrow(() -> new AppException(ErrorCode.ROLE_NOT_EXISTED));
        user.setRoles(new HashSet<>(List.of(defaultRole)));

        var auth = SecurityContextHolder.getContext().getAuthentication();
        boolean canManageUsers = hasManageUsersAuthority(auth);
        if (canManageUsers && request.getRoles() != null && !request.getRoles().isEmpty()) {
            assertRoleAssignmentAllowed(auth, request.getRoles());
            List<Role> customRoles = roleRepository.findAllById(request.getRoles());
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

        userMapper.updateUser(user, request);

        if (canManageUsers && request.getPassword() != null && !request.getPassword().isBlank()) {
            user.setPassword(passwordEncoder.encode(request.getPassword()));
            user.setCredentialsUpdatedAt(Instant.now());
        }

        if (canManageUsers) {
            if (request.getRoles() != null) {
                assertRoleAssignmentAllowed(auth, request.getRoles());
                List<Role> roles = roleRepository.findAllById(request.getRoles());
                user.setRoles(new HashSet<>(roles));
                user.setCredentialsUpdatedAt(Instant.now());
            }
            if (request.getAssignedZones() != null) {
                user.setAssignedZones(validateAndNormalizeZones(request.getAssignedZones()));
                user.setCredentialsUpdatedAt(Instant.now());
            }
        }

        return userMapper.toUserResponse(userRepository.save(user));
    }

    public void changePassword(PasswordChangeRequest request) {
        var auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth == null || auth.getName() == null) {
            throw new AppException(ErrorCode.UNAUTHENTICATED);
        }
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
        user.setCredentialsUpdatedAt(Instant.now());
        userRepository.save(user);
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

        user.setActive(activeFlag);
        user.setCredentialsUpdatedAt(Instant.now());
        return userMapper.toUserResponse(userRepository.save(user));
    }

    @PreAuthorize("hasAuthority('MANAGE_USERS')")
    public void deleteById(String id) {
        var userOpt = userRepository.findById(id);
        if (userOpt.isPresent()) {
            var auth = SecurityContextHolder.getContext().getAuthentication();
            if (auth != null && userOpt.get().getUsername().equals(auth.getName())) {
                throw new AppException(ErrorCode.CANNOT_DELETE_SELF);
            }
        }
        userRepository.deleteById(id);
    }
}
