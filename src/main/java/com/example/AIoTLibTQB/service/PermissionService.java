package com.example.AIoTLibTQB.service;

import com.example.AIoTLibTQB.document.Permission;
import com.example.AIoTLibTQB.dto.request.PermissionRequest;
import com.example.AIoTLibTQB.dto.response.PermissionResponse;
import com.example.AIoTLibTQB.enums.ErrorCode;
import com.example.AIoTLibTQB.exception.AppException;
import com.example.AIoTLibTQB.mapper.PermissionMapper;
import com.example.AIoTLibTQB.repository.PermissionRepository;
import com.example.AIoTLibTQB.repository.RoleRepository;
import lombok.AccessLevel;
import lombok.RequiredArgsConstructor;
import lombok.experimental.FieldDefaults;
import org.springframework.stereotype.Service;

import java.util.List;
import java.util.Locale;

@Service
@RequiredArgsConstructor
@FieldDefaults(level = AccessLevel.PRIVATE, makeFinal = true)
public class PermissionService {

    PermissionRepository permissionRepository;
    RoleRepository roleRepository;
    PermissionMapper permissionMapper;

    public PermissionResponse create(PermissionRequest request) {
        String normalizedName = request.getName() != null ? request.getName().trim().toUpperCase(Locale.ROOT) : "";
        if (normalizedName.isEmpty()) {
            throw new AppException(ErrorCode.PERMISSION_NAME_REQUIRED);
        }
        if (permissionRepository.existsById(normalizedName)) {
            throw new AppException(ErrorCode.PERMISSION_EXISTED);
        }
        Permission permission = permissionMapper.toPermission(request);
        permission.setName(normalizedName);
        return permissionMapper.toPermissionResponse(permissionRepository.save(permission));
    }

    public List<PermissionResponse> getListPermission() {
        return permissionMapper.toPermissionResponses(permissionRepository.findAll());
    }

    public void delete(String name) {
        String normalizedName = name != null ? name.trim().toUpperCase(Locale.ROOT) : "";
        if (!permissionRepository.existsById(normalizedName)) {
            throw new AppException(ErrorCode.PERMISSION_NOT_EXISTED);
        }
        if (roleRepository.existsByPermissionsName(normalizedName)) {
            throw new AppException(ErrorCode.PERMISSION_IN_USE);
        }
        permissionRepository.deleteById(normalizedName);
    }
}
