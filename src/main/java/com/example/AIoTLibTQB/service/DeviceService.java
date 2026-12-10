package com.example.AIoTLibTQB.service;

import com.example.AIoTLibTQB.configuration.CustomJwtDecoder;
import com.example.AIoTLibTQB.document.Device;
import com.example.AIoTLibTQB.document.Room;
import com.example.AIoTLibTQB.dto.request.DeviceAuthRequest;
import com.example.AIoTLibTQB.dto.request.DeviceRegistrationRequest;
import com.example.AIoTLibTQB.dto.response.AuthenticationResponse;
import com.example.AIoTLibTQB.dto.response.DeviceRegistrationResponse;
import com.example.AIoTLibTQB.dto.response.DeviceResponse;
import com.example.AIoTLibTQB.enums.ErrorCode;
import com.example.AIoTLibTQB.exception.AppException;
import com.example.AIoTLibTQB.repository.DeviceRepository;
import com.example.AIoTLibTQB.repository.RoomRepository;
import lombok.AccessLevel;
import lombok.experimental.FieldDefaults;
import lombok.experimental.NonFinal;
import lombok.extern.slf4j.Slf4j;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.crypto.password.PasswordEncoder;
import com.example.AIoTLibTQB.dto.request.DeviceUpdateRequest;
import com.example.AIoTLibTQB.dto.response.PageResponse;
import com.example.AIoTLibTQB.repository.UserRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.data.mongodb.core.query.Update;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

@Slf4j
@Service
@FieldDefaults(level = AccessLevel.PRIVATE, makeFinal = true)
public class DeviceService {

    private static final String DUMMY_BCRYPT_HASH =
            "$2a$10$7EqJtq98hPqEX7fNZaFWoOHi6M1y1l1W8fN5k6d9eV0pJ6N7S9m1u";

    DeviceRepository deviceRepository;
    PasswordEncoder  passwordEncoder;
    AuthenticationService authenticationService;
    UserRepository userRepository;
    DiscoveredDeviceService discoveredDeviceService;
    @NonFinal
    DeviceMetadataCache deviceMetadataCache;
    @NonFinal
    AlertService alertService;
    @NonFinal
    ZoneAccessService zoneAccessService;
    @NonFinal
    RoomRepository roomRepository;
    @NonFinal
    LatestTelemetryCache latestTelemetryCache;
    @NonFinal
    MongoTemplate mongoTemplate;
    @NonFinal
    DeviceWatchdogService deviceWatchdogService;
    @NonFinal
    DeviceCommandPublisher deviceCommandPublisher;
    @NonFinal
    CustomJwtDecoder customJwtDecoder;

    @Autowired(required = false)
    public void setCustomJwtDecoder(CustomJwtDecoder customJwtDecoder) {
        this.customJwtDecoder = customJwtDecoder;
    }

    @Autowired(required = false)
    public void setLatestTelemetryCache(LatestTelemetryCache latestTelemetryCache) {
        this.latestTelemetryCache = latestTelemetryCache;
    }

    @Autowired(required = false)
    public void setMongoTemplate(MongoTemplate mongoTemplate) {
        this.mongoTemplate = mongoTemplate;
    }

    @Autowired(required = false)
    public void setDeviceWatchdogService(DeviceWatchdogService deviceWatchdogService) {
        this.deviceWatchdogService = deviceWatchdogService;
    }

    @Autowired(required = false)
    public void setDeviceCommandPublisher(DeviceCommandPublisher deviceCommandPublisher) {
        this.deviceCommandPublisher = deviceCommandPublisher;
    }

    public DeviceService(
            DeviceRepository deviceRepository,
            PasswordEncoder passwordEncoder,
            AuthenticationService authenticationService,
            UserRepository userRepository,
            DiscoveredDeviceService discoveredDeviceService,
            @Autowired(required = false) DeviceMetadataCache deviceMetadataCache) {
        this(deviceRepository, passwordEncoder, authenticationService, userRepository,
                discoveredDeviceService, deviceMetadataCache, null, null);
    }

    public DeviceService(
            DeviceRepository deviceRepository,
            PasswordEncoder passwordEncoder,
            AuthenticationService authenticationService,
            UserRepository userRepository,
            DiscoveredDeviceService discoveredDeviceService,
            @Autowired(required = false) DeviceMetadataCache deviceMetadataCache,
            @Autowired(required = false) AlertService alertService) {
        this(deviceRepository, passwordEncoder, authenticationService, userRepository,
                discoveredDeviceService, deviceMetadataCache, alertService, null);
    }

    public DeviceService(
            DeviceRepository deviceRepository,
            PasswordEncoder passwordEncoder,
            AuthenticationService authenticationService,
            UserRepository userRepository,
            DiscoveredDeviceService discoveredDeviceService,
            @Autowired(required = false) DeviceMetadataCache deviceMetadataCache,
            @Autowired(required = false) AlertService alertService,
            @Autowired(required = false) ZoneAccessService zoneAccessService) {
        this(deviceRepository, passwordEncoder, authenticationService, userRepository,
                discoveredDeviceService, deviceMetadataCache, alertService, zoneAccessService, null);
    }

    @Autowired
    public DeviceService(
            DeviceRepository deviceRepository,
            PasswordEncoder passwordEncoder,
            AuthenticationService authenticationService,
            UserRepository userRepository,
            DiscoveredDeviceService discoveredDeviceService,
            @Autowired(required = false) DeviceMetadataCache deviceMetadataCache,
            @Autowired(required = false) AlertService alertService,
            @Autowired(required = false) ZoneAccessService zoneAccessService,
            @Autowired(required = false) RoomRepository roomRepository) {
        this.deviceRepository = deviceRepository;
        this.passwordEncoder = passwordEncoder;
        this.authenticationService = authenticationService;
        this.userRepository = userRepository;
        this.discoveredDeviceService = discoveredDeviceService;
        this.deviceMetadataCache = deviceMetadataCache;
        this.alertService = alertService;
        this.zoneAccessService = zoneAccessService;
        this.roomRepository = roomRepository;
    }

    private ZoneAccessService resolveZoneAccess() {
        return zoneAccessService != null
                ? zoneAccessService
                : new ZoneAccessService(userRepository, deviceRepository);
    }

    private static final long ONLINE_THRESHOLD_MINUTES = 2L;
    private static final int WEAK_WIFI_RSSI_THRESHOLD = -75;

    @PreAuthorize("hasAuthority('MANAGE_DEVICES')")
    public DeviceRegistrationResponse register(DeviceRegistrationRequest request) {
        return deviceRepository.findByHardwareId(request.getHardwareId())
                .map(existing -> {
                    resolveZoneAccess().assertDevice(existing);
                    log.info("Device '{}' already registered (hardwareId={}), returning existing.",
                            existing.getName(), existing.getHardwareId());
                    return toRegistrationResponse(existing, null, true);
                })
                .orElseGet(() -> createNewDevice(request));
    }

    @PreAuthorize("hasAuthority('MANAGE_DEVICES')")
    public DeviceRegistrationResponse regenerateApiKey(String deviceId) {
        Device device = findById(deviceId);
        resolveZoneAccess().assertDevice(device);
        String rawKey = generateAndHashApiKey(device);
        device.setCredentialsUpdatedAt(Instant.now().truncatedTo(ChronoUnit.SECONDS));
        Device saved = deviceRepository.save(device);
        evictDeviceJwtCache(saved);
        log.warn("API Key regenerated for device '{}' (id={})", saved.getName(), saved.getId());
        return toRegistrationResponse(saved, rawKey, false);
    }

    public AuthenticationResponse authenticateDevice(DeviceAuthRequest request) {
        String rawApiKey = request.getApiKey() != null ? request.getApiKey() : "";
        Device device = deviceRepository.findByHardwareId(request.getHardwareId()).orElse(null);
        if (device == null) {
            passwordEncoder.matches(rawApiKey, DUMMY_BCRYPT_HASH);
            throw new AppException(ErrorCode.INVALID_API_KEY);
        }

        if (!passwordEncoder.matches(rawApiKey, device.getApiKeyHash())) {
            throw new AppException(ErrorCode.INVALID_API_KEY);
        }

        if (!device.isActive()) {
            throw new AppException(ErrorCode.DEVICE_INACTIVE);
        }

        device.setLastSeenAt(Instant.now());
        deviceRepository.save(device);

        String token = authenticationService.generateDeviceToken(device);
        log.debug("Device '{}' authenticated successfully.", device.getName());
        return AuthenticationResponse.builder().token(token).build();
    }

    @PreAuthorize("hasAuthority('VIEW_DEVICE_STATUS')")
    public List<DeviceResponse> getAll() {
        ZoneAccessService.ZoneScope scope = resolveZoneAccess().currentScope();
        if (scope.fullAccess()) {
            return deviceRepository.findAll().stream()
                    .map(this::toDeviceResponse)
                    .collect(Collectors.toList());
        }
        return deviceRepository.findAll().stream()
                .filter(d -> scope.allows(d.getZoneId()))
                .map(this::toDeviceResponse)
                .collect(Collectors.toList());
    }

    @PreAuthorize("hasAuthority('VIEW_DEVICE_STATUS')")
    public PageResponse<DeviceResponse> getAll(Pageable pageable, String zoneId, String roomId) {
        return getAll(pageable, zoneId, roomId, null, null);
    }

    @PreAuthorize("hasAuthority('VIEW_DEVICE_STATUS')")
    public PageResponse<DeviceResponse> getAll(
            Pageable pageable,
            String zoneId,
            String roomId,
            String search,
            String status) {
        ZoneAccessService.ZoneScope scope = resolveZoneAccess().currentScope();
        String trimmedZone = zoneId != null && !zoneId.isBlank() ? zoneId.trim() : null;
        String trimmedRoom = roomId != null && !roomId.isBlank() ? roomId.trim() : null;
        String trimmedSearch = search != null && !search.isBlank() ? search.trim() : null;
        String normalizedStatus = status != null && !status.isBlank() ? status.trim().toLowerCase(Locale.ROOT) : null;
        if (normalizedStatus != null
                && !"online".equals(normalizedStatus)
                && !"offline".equals(normalizedStatus)
                && !"weak-wifi".equals(normalizedStatus)) {
            throw new AppException(ErrorCode.INVALID_PARAMETER);
        }

        if (!scope.fullAccess() && trimmedZone != null && !scope.allows(trimmedZone)) {
            throw new AppException(ErrorCode.ZONE_ACCESS_DENIED);
        }

        if (mongoTemplate != null) {
            Query query = new Query();
            if (!scope.fullAccess()) {
                if (scope.zones().isEmpty()) {
                    return PageResponse.<DeviceResponse>builder()
                            .content(List.of())
                            .page(pageable.getPageNumber())
                            .size(pageable.getPageSize())
                            .totalElements(0)
                            .totalPages(0)
                            .last(true)
                            .build();
                }
                if (trimmedZone != null) {
                    query.addCriteria(Criteria.where("zoneId").is(trimmedZone));
                } else {
                    query.addCriteria(Criteria.where("zoneId").in(scope.zones()));
                }
            } else if (trimmedZone != null) {
                query.addCriteria(Criteria.where("zoneId").is(trimmedZone));
            }
            if (trimmedRoom != null) {
                query.addCriteria(Criteria.where("roomId").is(trimmedRoom));
            }
            if (trimmedSearch != null) {
                String escaped = Pattern.quote(trimmedSearch);
                query.addCriteria(new Criteria().orOperator(
                        Criteria.where("name").regex(escaped, "i"),
                        Criteria.where("hardwareId").regex(escaped, "i"),
                        Criteria.where("location").regex(escaped, "i")
                ));
            }
            Instant onlineCutoff = Instant.now().minus(ONLINE_THRESHOLD_MINUTES, ChronoUnit.MINUTES);
            if ("online".equals(normalizedStatus)) {
                query.addCriteria(Criteria.where("connectionState").ne("OFFLINE")
                        .and("lastSeenAt").gt(onlineCutoff));
            } else if ("offline".equals(normalizedStatus)) {
                query.addCriteria(new Criteria().orOperator(
                        Criteria.where("connectionState").is("OFFLINE"),
                        Criteria.where("lastSeenAt").is(null),
                        Criteria.where("lastSeenAt").lte(onlineCutoff)
                ));
            } else if ("weak-wifi".equals(normalizedStatus)) {
                query.addCriteria(Criteria.where("lastWifiRssi").lt(WEAK_WIFI_RSSI_THRESHOLD));
            }

            long total = mongoTemplate.count(query, Device.class);
            List<Device> rows = mongoTemplate.find(query.with(pageable), Device.class);
            int pageSize = pageable.getPageSize() > 0 ? pageable.getPageSize() : 10;
            int totalPages = (int) Math.ceil((double) total / pageSize);
            boolean last = (long) (pageable.getPageNumber() + 1) * pageSize >= total;
            return PageResponse.<DeviceResponse>builder()
                    .content(rows.stream().map(this::toDeviceResponse).collect(Collectors.toList()))
                    .page(pageable.getPageNumber())
                    .size(pageSize)
                    .totalElements(total)
                    .totalPages(totalPages)
                    .last(last)
                    .build();
        }

        if (!scope.fullAccess() || trimmedSearch != null || normalizedStatus != null) {
            List<Device> source;
            if (trimmedZone != null) {
                source = deviceRepository.findByZoneId(trimmedZone);
            } else if (trimmedRoom != null) {
                source = deviceRepository.findByRoomId(trimmedRoom);
            } else {
                source = deviceRepository.findAll();
            }
            List<Device> filtered = filterInMemory(source, scope, trimmedZone, trimmedRoom, trimmedSearch, normalizedStatus);
            return toPageResponse(filtered, pageable);
        }

        if (trimmedZone != null) {
            List<Device> devices = deviceRepository.findByZoneId(trimmedZone);
            if (trimmedRoom != null) {
                devices = devices.stream()
                        .filter(d -> trimmedRoom.equals(d.getRoomId()))
                        .collect(Collectors.toList());
            }
            return toPageResponse(devices, pageable);
        }

        if (trimmedRoom != null) {
            List<Device> devices = deviceRepository.findByRoomId(trimmedRoom);
            return toPageResponse(devices, pageable);
        }

        Page<Device> page = deviceRepository.findAll(pageable);
        List<DeviceResponse> content = page.getContent().stream()
                .map(this::toDeviceResponse)
                .collect(Collectors.toList());

        return PageResponse.<DeviceResponse>builder()
                .content(content)
                .page(page.getNumber())
                .size(page.getSize())
                .totalElements(page.getTotalElements())
                .totalPages(page.getTotalPages())
                .last(page.isLast())
                .build();
    }

    private List<Device> filterInMemory(
            List<Device> source,
            ZoneAccessService.ZoneScope scope,
            String zoneId,
            String roomId,
            String search,
            String status) {
        if (source == null) {
            return List.of();
        }
        String lowerSearch = search != null ? search.toLowerCase(Locale.ROOT) : null;
        Instant onlineCutoff = Instant.now().minus(ONLINE_THRESHOLD_MINUTES, ChronoUnit.MINUTES);
        List<Device> result = new ArrayList<>();
        for (Device d : source) {
            if (d == null) continue;
            if (!scope.fullAccess() && !scope.allows(d.getZoneId())) continue;
            if (zoneId != null && !zoneId.equals(d.getZoneId())) continue;
            if (roomId != null && !roomId.equals(d.getRoomId())) continue;
            if (lowerSearch != null) {
                boolean matchName = d.getName() != null && d.getName().toLowerCase(Locale.ROOT).contains(lowerSearch);
                boolean matchHw = d.getHardwareId() != null && d.getHardwareId().toLowerCase(Locale.ROOT).contains(lowerSearch);
                boolean matchLoc = d.getLocation() != null && d.getLocation().toLowerCase(Locale.ROOT).contains(lowerSearch);
                if (!matchName && !matchHw && !matchLoc) continue;
            }
            if (status != null) {
                boolean online = !"OFFLINE".equalsIgnoreCase(d.getConnectionState())
                        && d.getLastSeenAt() != null
                        && d.getLastSeenAt().isAfter(onlineCutoff);
                if ("online".equals(status) && !online) continue;
                if ("offline".equals(status) && online) continue;
                if ("weak-wifi".equals(status) && (d.getLastWifiRssi() == null || d.getLastWifiRssi() >= WEAK_WIFI_RSSI_THRESHOLD)) continue;
            }
            result.add(d);
        }
        return result;
    }

    private PageResponse<DeviceResponse> toPageResponse(List<Device> list, Pageable pageable) {
        long rawOffset = pageable.getOffset();
        int pageSize = Math.max(1, pageable.getPageSize());
        List<Device> sub;
        if (rawOffset < 0 || rawOffset >= list.size()) {
            sub = List.of();
        } else {
            int start = (int) rawOffset;
            int end = (int) Math.min(rawOffset + pageSize, list.size());
            sub = list.subList(start, end);
        }
        List<DeviceResponse> content = sub.stream().map(this::toDeviceResponse).collect(Collectors.toList());
        int totalPages = (int) Math.ceil((double) list.size() / pageSize);
        boolean isLast = (long) (pageable.getPageNumber() + 1) * pageSize >= list.size();

        return PageResponse.<DeviceResponse>builder()
                .content(content)
                .page(pageable.getPageNumber())
                .size(pageable.getPageSize())
                .totalElements(list.size())
                .totalPages(totalPages)
                .last(isLast)
                .build();
    }

    @PreAuthorize("hasAuthority('VIEW_DEVICE_STATUS')")
    public DeviceResponse getById(String id) {
        Device device = findById(id);
        resolveZoneAccess().assertDevice(device);
        return toDeviceResponse(device);
    }

    @PreAuthorize("hasAuthority('VIEW_DEVICE_STATUS')")
    public List<DeviceResponse> getByZone(String zoneId) {
        String normalizedZone = zoneId != null ? zoneId.trim() : "";
        resolveZoneAccess().assertKnownZone(normalizedZone);
        resolveZoneAccess().assertZone(normalizedZone);

        return deviceRepository.findByZoneId(normalizedZone).stream()
                .map(this::toDeviceResponse)
                .collect(Collectors.toList());
    }

    @PreAuthorize("hasAuthority('MANAGE_DEVICES')")
    public DeviceResponse update(String id, DeviceUpdateRequest request) {
        if (request == null) {
            throw new AppException(ErrorCode.INVALID_REQUEST_PAYLOAD);
        }
        Device device = findById(id);
        resolveZoneAccess().assertDevice(device);
        String previousRoomId = device.getRoomId();

        if (request.getName() != null && !request.getName().isBlank()) {
            device.setName(request.getName());
        }
        if (request.getZoneId() != null && !request.getZoneId().isBlank()) {
            String normalizedZone = request.getZoneId().trim();
            resolveZoneAccess().assertKnownZone(normalizedZone);
            resolveZoneAccess().assertZone(normalizedZone);
            device.setZoneId(normalizedZone);
        }
        if (request.getRoomId() != null) {
            String normalizedRoomId = request.getRoomId().isBlank() ? null : request.getRoomId().trim();
            if (normalizedRoomId != null) {
                validateRoomExistsAndMatchesZone(normalizedRoomId, device.getZoneId());
                resolveZoneAccess().assertRoom(normalizedRoomId);
            }
            device.setRoomId(normalizedRoomId);
        } else if (device.getRoomId() != null && request.getZoneId() != null && !request.getZoneId().isBlank()) {
            validateRoomExistsAndMatchesZone(device.getRoomId(), device.getZoneId());
        }
        if (request.getPosX() != null) {
            device.setPosX(request.getPosX());
        }
        if (request.getPosY() != null) {
            device.setPosY(request.getPosY());
        }
        if (request.getDeviceType() != null && !request.getDeviceType().isBlank()) {
            device.setDeviceType(request.getDeviceType());
        }
        if (request.getLocation() != null) {
            String trimmedLoc = request.getLocation().trim();
            device.setLocation(trimmedLoc.isEmpty() ? null : trimmedLoc);
        }
        if (request.getFirmwareVersion() != null && !request.getFirmwareVersion().isBlank()) {
            device.setFirmwareVersion(request.getFirmwareVersion());
        }

        Device saved = deviceRepository.save(device);
        if (deviceMetadataCache != null && saved.getHardwareId() != null) {
            deviceMetadataCache.invalidate(saved.getHardwareId());
        }
        if (previousRoomId != null && !previousRoomId.equals(saved.getRoomId())) {
            if (latestTelemetryCache != null) {
                latestTelemetryCache.removeDeviceTelemetry(previousRoomId, saved.getId());
            }
            if (alertService != null) {
                alertService.resolveActiveAlertsForDevice(saved.getId(), saved.getHardwareId());
            }
        }
        return toDeviceResponse(saved);
    }

    @PreAuthorize("hasAuthority('MANAGE_DEVICES')")
    public DeviceResponse toggleStatus(String id, boolean active) {
        Device device = findById(id);
        resolveZoneAccess().assertDevice(device);
        device.setActive(active);
        if (!active) {
            device.setCredentialsUpdatedAt(Instant.now().truncatedTo(ChronoUnit.SECONDS));
        }
        Device saved = deviceRepository.save(device);
        evictDeviceJwtCache(saved);
        if (deviceMetadataCache != null && saved.getHardwareId() != null) {
            deviceMetadataCache.invalidate(saved.getHardwareId());
        }
        if (!active && latestTelemetryCache != null) {
            latestTelemetryCache.removeDeviceTelemetry(saved.getRoomId(), saved.getId());
        }
        if (!active && alertService != null) {
            alertService.resolveActiveAlertsForDevice(saved.getId(), saved.getHardwareId());
        }
        if (!active && deviceWatchdogService != null && saved.getHardwareId() != null) {
            deviceWatchdogService.removeOfflineDevice(saved.getHardwareId());
        }
        if (!active && deviceCommandPublisher != null && saved.getHardwareId() != null) {
            deviceCommandPublisher.clearDeviceState(saved.getHardwareId());
        }
        if (!active && saved.getHardwareId() != null) {
            log.warn("Device deactivated in DB; revoke MQTT credentials via: deploy/mqtt-device-user.sh revoke {} --kick",
                    saved.getHardwareId());
        }
        return toDeviceResponse(saved);
    }

    @PreAuthorize("hasAuthority('ADMIN')")
    public void delete(String id) {
        Device device = findById(id);
        resolveZoneAccess().assertDevice(device);
        deviceRepository.deleteById(id);
        evictDeviceJwtCache(device);
        if (deviceMetadataCache != null && device.getHardwareId() != null) {
            deviceMetadataCache.invalidate(device.getHardwareId());
        }
        if (latestTelemetryCache != null) {
            latestTelemetryCache.removeDeviceTelemetry(device.getRoomId(), device.getId());
        }
        if (alertService != null) {
            alertService.resolveActiveAlertsForDevice(device.getId(), device.getHardwareId());
        }
        if (deviceWatchdogService != null && device.getHardwareId() != null) {
            deviceWatchdogService.removeOfflineDevice(device.getHardwareId());
        }
        if (deviceCommandPublisher != null && device.getHardwareId() != null) {
            deviceCommandPublisher.clearDeviceState(device.getHardwareId());
        }
        if (device.getHardwareId() != null) {
            log.warn("Device deleted from DB; revoke MQTT credentials via: deploy/mqtt-device-user.sh revoke {} --kick",
                    device.getHardwareId());
        }
    }

    public void updateLastSeen(String deviceId) {
        Device device = deviceRepository.findById(deviceId)
                .orElseThrow(() -> new AppException(ErrorCode.DEVICE_NOT_EXISTED));
        if (!device.isActive()) {
            throw new AppException(ErrorCode.DEVICE_INACTIVE);
        }
        Instant now = Instant.now();
        if (mongoTemplate != null) {
            mongoTemplate.updateFirst(
                    Query.query(Criteria.where("_id").is(device.getId())),
                    new Update().set("lastSeenAt", now).set("connectionState", "ONLINE"),
                    Device.class
            );
        } else {
            device.setLastSeenAt(now);
            device.setConnectionState("ONLINE");
            deviceRepository.save(device);
        }
        if (deviceWatchdogService != null && device.getHardwareId() != null) {
            deviceWatchdogService.removeOfflineDevice(device.getHardwareId());
        }
        if (alertService != null && device.getHardwareId() != null) {
            alertService.resolveDeviceOfflineAlert(device.getHardwareId());
        }
        if (deviceMetadataCache != null && device.getHardwareId() != null) {
            deviceMetadataCache.invalidate(device.getHardwareId());
        }
    }

    private void validateRoomExistsAndMatchesZone(String roomId, String deviceZoneId) {
        if (roomRepository == null || roomId == null) {
            return;
        }
        java.util.Optional<Room> roomOpt = roomRepository.findById(roomId);
        if (roomOpt != null && roomOpt.isPresent()) {
            Room targetRoom = roomOpt.get();
            if (targetRoom.getZoneId() != null && !targetRoom.getZoneId().isBlank()
                    && deviceZoneId != null && !deviceZoneId.isBlank()
                    && !deviceZoneId.trim().equals(targetRoom.getZoneId().trim())) {
                throw new AppException(ErrorCode.INVALID_PARAMETER);
            }
            return;
        }
        if (!roomRepository.existsById(roomId)) {
            throw new AppException(ErrorCode.ROOM_NOT_EXISTED);
        }
    }

    private void evictDeviceJwtCache(Device device) {
        if (customJwtDecoder != null && device != null) {
            customJwtDecoder.evictDevice(device.getId(), device.getHardwareId());
        }
    }

    private Device findById(String id) {
        return deviceRepository.findById(id)
                .orElseThrow(() -> new AppException(ErrorCode.DEVICE_NOT_EXISTED));
    }

    private DeviceRegistrationResponse createNewDevice(DeviceRegistrationRequest request) {
        resolveZoneAccess().assertKnownZone(request.getZoneId());
        String normalizedZone = request.getZoneId() != null ? request.getZoneId().trim() : null;
        resolveZoneAccess().assertZone(normalizedZone);
        String normalizedRoomId = (request.getRoomId() != null && !request.getRoomId().isBlank())
                ? request.getRoomId().trim()
                : null;
        if (normalizedRoomId != null) {
            validateRoomExistsAndMatchesZone(normalizedRoomId, normalizedZone);
            resolveZoneAccess().assertRoom(normalizedRoomId);
        }
        Device device = Device.builder()
                .name(request.getName())
                .hardwareId(request.getHardwareId())
                .zoneId(normalizedZone)
                .roomId(normalizedRoomId)
                .posX(request.getPosX())
                .posY(request.getPosY())
                .deviceType(request.getDeviceType())
                .location(request.getLocation())
                .firmwareVersion(request.getFirmwareVersion())
                .isActive(true)
                .build();

        String rawKey = generateAndHashApiKey(device);
        Device saved = deviceRepository.save(device);
        discoveredDeviceService.removeDiscovered(saved.getHardwareId());

        log.info("New device registered: '{}' (hardwareId={}, zone={}, room={})",
                saved.getName(), saved.getHardwareId(), saved.getZoneId(), saved.getRoomId());
        return toRegistrationResponse(saved, rawKey, false);
    }

    private String generateAndHashApiKey(Device device) {
        String rawKey = UUID.randomUUID().toString().replace("-", "");
        device.setApiKeyHash(passwordEncoder.encode(rawKey));
        return rawKey;
    }

    private DeviceRegistrationResponse toRegistrationResponse(
            Device device, String rawApiKey, boolean alreadyExisted) {
        return DeviceRegistrationResponse.builder()
                .id(device.getId())
                .name(device.getName())
                .hardwareId(device.getHardwareId())
                .zoneId(device.getZoneId())
                .roomId(device.getRoomId())
                .posX(device.getPosX())
                .posY(device.getPosY())
                .deviceType(device.getDeviceType())
                .location(device.getLocation())
                .firmwareVersion(device.getFirmwareVersion())
                .isActive(device.isActive())
                .createdAt(device.getCreatedAt())
                .rawApiKey(rawApiKey)
                .alreadyExisted(alreadyExisted)
                .build();
    }

    private DeviceResponse toDeviceResponse(Device device) {
        boolean online = !"OFFLINE".equalsIgnoreCase(device.getConnectionState()) &&
                device.getLastSeenAt() != null &&
                device.getLastSeenAt().isAfter(
                        Instant.now().minus(ONLINE_THRESHOLD_MINUTES, ChronoUnit.MINUTES));
        return DeviceResponse.builder()
                .id(device.getId())
                .name(device.getName())
                .hardwareId(device.getHardwareId())
                .zoneId(device.getZoneId())
                .roomId(device.getRoomId())
                .posX(device.getPosX())
                .posY(device.getPosY())
                .deviceType(device.getDeviceType())
                .location(device.getLocation())
                .firmwareVersion(device.getFirmwareVersion())
                .lastWifiRssi(device.getLastWifiRssi())
                .isActive(device.isActive())
                .lastSeenAt(device.getLastSeenAt())
                .connectionState(device.getConnectionState())
                .lastOfflineAt(device.getLastOfflineAt())
                .createdAt(device.getCreatedAt())
                .updatedAt(device.getUpdatedAt())
                .online(online)
                .build();
    }
}
