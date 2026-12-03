package com.example.AIoTLibTQB.service;

import com.example.AIoTLibTQB.configuration.ZoneProperties;
import com.example.AIoTLibTQB.document.Device;
import com.example.AIoTLibTQB.document.User;
import com.example.AIoTLibTQB.dto.response.ZoneResponse;
import com.example.AIoTLibTQB.enums.ErrorCode;
import com.example.AIoTLibTQB.enums.Permission;
import com.example.AIoTLibTQB.exception.AppException;
import com.example.AIoTLibTQB.repository.DeviceRepository;
import com.example.AIoTLibTQB.repository.UserRepository;
import lombok.AccessLevel;
import lombok.experimental.FieldDefaults;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;

import java.util.Collections;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

@Service
@FieldDefaults(level = AccessLevel.PRIVATE, makeFinal = true)
public class ZoneAccessService {

    public static final String VIEW_ALL_ZONES_AUTHORITY = Permission.VIEW_ALL_ZONES.name();

    UserRepository userRepository;
    DeviceRepository deviceRepository;
    ZoneProperties zoneProperties;

    @Autowired
    public ZoneAccessService(
            UserRepository userRepository,
            DeviceRepository deviceRepository,
            @Autowired(required = false) ZoneProperties zoneProperties) {
        this.userRepository = userRepository;
        this.deviceRepository = deviceRepository;
        this.zoneProperties = zoneProperties;
    }

    public ZoneAccessService(UserRepository userRepository, DeviceRepository deviceRepository) {
        this(userRepository, deviceRepository, null);
    }

    public ZoneAccessService(
            UserRepository userRepository,
            ZoneProperties zoneProperties) {
        this(userRepository, null, zoneProperties);
    }

    public record ZoneScope(boolean fullAccess, Set<String> zones) {
        public boolean allows(String zoneId) {
            if (fullAccess) {
                return true;
            }
            if (zoneId == null || zoneId.isBlank()) {
                return false;
            }
            return zones.contains(zoneId.trim());
        }
    }

    public ZoneScope currentScope() {
        SecurityContext context = SecurityContextHolder.getContext();
        Authentication auth = context != null ? context.getAuthentication() : null;
        return scopeFor(auth);
    }

    public ZoneScope scopeFor(Authentication auth) {
        if (auth == null) {
            return new ZoneScope(true, Set.of());
        }

        boolean hasViewAllZones = auth.getAuthorities() != null && auth.getAuthorities().stream()
                .filter(Objects::nonNull)
                .map(GrantedAuthority::getAuthority)
                .anyMatch(VIEW_ALL_ZONES_AUTHORITY::equals);
        if (hasViewAllZones) {
            return new ZoneScope(true, Set.of());
        }

        String username = auth.getName();
        if (username == null || username.isBlank() || userRepository == null) {
            return new ZoneScope(false, Set.of());
        }

        User user = userRepository.findByUsername(username).orElse(null);
        if (user == null || user.getAssignedZones() == null || user.getAssignedZones().isEmpty()) {
            return new ZoneScope(false, Set.of());
        }

        Set<String> assigned = user.getAssignedZones().stream()
                .filter(Objects::nonNull)
                .map(String::trim)
                .filter(z -> !z.isEmpty())
                .collect(Collectors.toUnmodifiableSet());
        return new ZoneScope(false, assigned);
    }

    public void assertZone(String zoneId) {
        ZoneScope scope = currentScope();
        if (!scope.allows(zoneId)) {
            throw new AppException(ErrorCode.ZONE_ACCESS_DENIED);
        }
    }

    public void assertDevice(Device device) {
        if (device == null) {
            return;
        }
        ZoneScope scope = currentScope();
        if (!scope.allows(device.getZoneId())) {
            throw new AppException(ErrorCode.ZONE_ACCESS_DENIED);
        }
    }

    public void assertRoom(String roomId) {
        ZoneScope scope = currentScope();
        if (scope.fullAccess()) {
            return;
        }
        if (scope.zones().isEmpty() || deviceRepository == null) {
            throw new AppException(ErrorCode.ZONE_ACCESS_DENIED);
        }
        List<Device> devices = deviceRepository.findByRoomId(roomId);
        if (devices == null || devices.isEmpty()) {
            throw new AppException(ErrorCode.ZONE_ACCESS_DENIED);
        }
        boolean anyMatch = devices.stream()
                .anyMatch(d -> d != null && scope.allows(d.getZoneId()));
        if (!anyMatch) {
            throw new AppException(ErrorCode.ZONE_ACCESS_DENIED);
        }
    }

    public void assertKnownZone(String zoneId) {
        if (zoneId == null || zoneId.isBlank()) {
            throw new AppException(ErrorCode.ZONE_ID_REQUIRED);
        }
        if (zoneProperties != null
                && zoneProperties.getDefinitions() != null
                && !zoneProperties.getDefinitions().isEmpty()
                && !zoneProperties.isKnown(zoneId)) {
            throw new AppException(ErrorCode.ZONE_ID_INVALID);
        }
    }

    public List<ZoneResponse> listDefinitions() {
        if (zoneProperties == null || zoneProperties.getDefinitions() == null) {
            return Collections.emptyList();
        }
        return zoneProperties.getDefinitions().stream()
                .filter(Objects::nonNull)
                .filter(def -> def.getId() != null && !def.getId().isBlank())
                .map(def -> ZoneResponse.builder()
                        .id(def.getId())
                        .name(def.getName() != null ? def.getName() : def.getId())
                        .build())
                .toList();
    }
}
