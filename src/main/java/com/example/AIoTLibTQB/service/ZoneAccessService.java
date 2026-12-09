package com.example.AIoTLibTQB.service;

import com.example.AIoTLibTQB.configuration.ZoneProperties;
import com.example.AIoTLibTQB.document.Device;
import com.example.AIoTLibTQB.document.Room;
import com.example.AIoTLibTQB.document.User;
import com.example.AIoTLibTQB.dto.response.ZoneResponse;
import com.example.AIoTLibTQB.enums.ErrorCode;
import com.example.AIoTLibTQB.enums.Permission;
import com.example.AIoTLibTQB.exception.AppException;
import com.example.AIoTLibTQB.repository.DeviceRepository;
import com.example.AIoTLibTQB.repository.RoomRepository;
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
import java.util.Map;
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
    RoomRepository roomRepository;

    @Autowired
    public ZoneAccessService(
            UserRepository userRepository,
            DeviceRepository deviceRepository,
            @Autowired(required = false) ZoneProperties zoneProperties,
            @Autowired(required = false) RoomRepository roomRepository) {
        this.userRepository = userRepository;
        this.deviceRepository = deviceRepository;
        this.zoneProperties = zoneProperties;
        this.roomRepository = roomRepository;
    }

    public ZoneAccessService(
            UserRepository userRepository,
            DeviceRepository deviceRepository,
            ZoneProperties zoneProperties) {
        this(userRepository, deviceRepository, zoneProperties, null);
    }

    public ZoneAccessService(UserRepository userRepository, DeviceRepository deviceRepository) {
        this(userRepository, deviceRepository, null, null);
    }

    public ZoneAccessService(
            UserRepository userRepository,
            ZoneProperties zoneProperties) {
        this(userRepository, null, zoneProperties, null);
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
            return new ZoneScope(false, Set.of());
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
        ZoneScope scope = currentScope();
        if (scope.fullAccess()) {
            return;
        }
        if (device == null || !scope.allows(device.getZoneId())) {
            throw new AppException(ErrorCode.ZONE_ACCESS_DENIED);
        }
    }

    public boolean canAccessRoom(Room room) {
        SecurityContext context = SecurityContextHolder.getContext();
        Authentication auth = context != null ? context.getAuthentication() : null;
        return canAccessRoom(auth, room);
    }

    public boolean canAccessRoom(ZoneScope scope, Room room, Map<String, Set<String>> roomDeviceZones) {
        if (room == null || scope == null) {
            return false;
        }
        if (scope.fullAccess()) {
            return true;
        }
        if (scope.zones().isEmpty()) {
            return false;
        }
        if (room.getZoneId() != null && !room.getZoneId().isBlank()) {
            return scope.allows(room.getZoneId());
        }
        if (room.getId() == null || roomDeviceZones == null) {
            return false;
        }
        Set<String> zones = roomDeviceZones.get(room.getId());
        return zones != null && zones.stream().anyMatch(scope::allows);
    }

    public boolean canAccessRoom(Authentication auth, Room room) {
        if (room == null) {
            return false;
        }
        ZoneScope scope = scopeFor(auth);
        if (scope.fullAccess()) {
            return true;
        }
        if (scope.zones().isEmpty()) {
            return false;
        }
        if (room.getZoneId() != null && !room.getZoneId().isBlank()) {
            return scope.allows(room.getZoneId());
        }
        if (deviceRepository == null || room.getId() == null) {
            return false;
        }
        List<Device> devices = deviceRepository.findByRoomId(room.getId());
        return devices != null && devices.stream().anyMatch(d -> d != null && scope.allows(d.getZoneId()));
    }

    public boolean canAccessRoom(Authentication auth, String roomId) {
        ZoneScope scope = scopeFor(auth);
        if (scope.fullAccess()) {
            return true;
        }
        if (scope.zones().isEmpty() || roomId == null || roomId.isBlank()) {
            return false;
        }
        if (roomRepository != null) {
            Room room = roomRepository.findById(roomId).orElse(null);
            if (room != null) {
                return canAccessRoom(auth, room);
            }
        }
        if (deviceRepository == null) {
            return false;
        }
        List<Device> devices = deviceRepository.findByRoomId(roomId);
        return devices != null && devices.stream().anyMatch(d -> d != null && scope.allows(d.getZoneId()));
    }

    public void assertRoom(Room room) {
        if (!canAccessRoom(room)) {
            throw new AppException(ErrorCode.ZONE_ACCESS_DENIED);
        }
    }

    public void assertRoom(String roomId) {
        ZoneScope scope = currentScope();
        if (scope.fullAccess()) {
            return;
        }
        if (scope.zones().isEmpty() || roomId == null || roomId.isBlank()) {
            throw new AppException(ErrorCode.ZONE_ACCESS_DENIED);
        }
        if (roomRepository != null) {
            Room room = roomRepository.findById(roomId).orElse(null);
            if (room != null && room.getZoneId() != null && !room.getZoneId().isBlank()) {
                if (!scope.allows(room.getZoneId())) {
                    throw new AppException(ErrorCode.ZONE_ACCESS_DENIED);
                }
                return;
            }
        }
        if (deviceRepository == null) {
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
