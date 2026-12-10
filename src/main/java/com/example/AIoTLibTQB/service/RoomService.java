package com.example.AIoTLibTQB.service;

import com.example.AIoTLibTQB.document.FurnitureAuditEntry;
import com.example.AIoTLibTQB.document.FurnitureItemDoc;
import com.example.AIoTLibTQB.document.Point2D;
import com.example.AIoTLibTQB.document.Room;
import com.example.AIoTLibTQB.document.RoomFurnitureLayout;
import com.example.AIoTLibTQB.document.RoomThresholdConfig;
import com.example.AIoTLibTQB.dto.request.RoomCreationRequest;
import com.example.AIoTLibTQB.dto.request.RoomFurnitureUpdateRequest;
import com.example.AIoTLibTQB.dto.request.RoomThresholdUpdateRequest;
import com.example.AIoTLibTQB.dto.request.RoomUpdateRequest;
import com.example.AIoTLibTQB.dto.response.PageResponse;
import com.example.AIoTLibTQB.dto.response.RoomFurnitureResponse;
import com.example.AIoTLibTQB.dto.response.RoomResponse;
import com.example.AIoTLibTQB.enums.ErrorCode;
import com.example.AIoTLibTQB.enums.RoomType;
import com.example.AIoTLibTQB.exception.AppException;
import com.example.AIoTLibTQB.repository.DeviceRepository;
import com.example.AIoTLibTQB.repository.RoomFurnitureLayoutRepository;
import com.example.AIoTLibTQB.repository.RoomRepository;
import lombok.AccessLevel;
import lombok.experimental.FieldDefaults;
import lombok.experimental.NonFinal;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.dao.OptimisticLockingFailureException;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.Pageable;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Collectors;

@Slf4j
@Service
@FieldDefaults(level = AccessLevel.PRIVATE, makeFinal = true)
public class RoomService {

    RoomRepository roomRepository;
    DeviceRepository deviceRepository;
    ComfortScoreService comfortScoreService;
    LatestTelemetryCache latestTelemetryCache;
    AlertRuleEngine alertRuleEngine;
    RoomFurnitureLayoutRepository roomFurnitureLayoutRepository;
    ZoneAccessService zoneAccessService;

    @NonFinal
    MongoTemplate mongoTemplate;

    @NonFinal
    TelemetryConflationService telemetryConflationService;

    @Autowired(required = false)
    public void setMongoTemplate(MongoTemplate mongoTemplate) {
        this.mongoTemplate = mongoTemplate;
    }

    @Autowired(required = false)
    public void setTelemetryConflationService(TelemetryConflationService telemetryConflationService) {
        this.telemetryConflationService = telemetryConflationService;
    }

    @Autowired
    public RoomService(RoomRepository roomRepository,
                       DeviceRepository deviceRepository,
                       @Autowired(required = false) ComfortScoreService comfortScoreService,
                       @Autowired(required = false) LatestTelemetryCache latestTelemetryCache,
                       @Autowired(required = false) AlertRuleEngine alertRuleEngine,
                       @Autowired(required = false) RoomFurnitureLayoutRepository roomFurnitureLayoutRepository,
                       @Autowired(required = false) ZoneAccessService zoneAccessService) {
        this.roomRepository = roomRepository;
        this.deviceRepository = deviceRepository;
        this.comfortScoreService = comfortScoreService;
        this.latestTelemetryCache = latestTelemetryCache;
        this.alertRuleEngine = alertRuleEngine;
        this.roomFurnitureLayoutRepository = roomFurnitureLayoutRepository;
        this.zoneAccessService = zoneAccessService;
    }

    public RoomService(RoomRepository roomRepository,
                       DeviceRepository deviceRepository,
                       ComfortScoreService comfortScoreService,
                       LatestTelemetryCache latestTelemetryCache,
                       AlertRuleEngine alertRuleEngine,
                       RoomFurnitureLayoutRepository roomFurnitureLayoutRepository) {
        this(roomRepository, deviceRepository, comfortScoreService, latestTelemetryCache, alertRuleEngine, roomFurnitureLayoutRepository, null);
    }

    public RoomService(RoomRepository roomRepository,
                       DeviceRepository deviceRepository,
                       ComfortScoreService comfortScoreService,
                       LatestTelemetryCache latestTelemetryCache,
                       AlertRuleEngine alertRuleEngine) {
        this(roomRepository, deviceRepository, comfortScoreService, latestTelemetryCache, alertRuleEngine, null, null);
    }

    public RoomService(RoomRepository roomRepository,
                       DeviceRepository deviceRepository,
                       ComfortScoreService comfortScoreService,
                       LatestTelemetryCache latestTelemetryCache) {
        this(roomRepository, deviceRepository, comfortScoreService, latestTelemetryCache, null, null, null);
    }

    public RoomService(RoomRepository roomRepository, DeviceRepository deviceRepository) {
        this(roomRepository, deviceRepository, null, null, null, null, null);
    }

    @PreAuthorize("hasAuthority('MANAGE_ZONES')")
    public RoomResponse create(RoomCreationRequest request) {
        if (request == null) {
            throw new AppException(ErrorCode.INVALID_REQUEST_PAYLOAD);
        }
        if (request.getCode() == null || request.getCode().isBlank()) {
            throw new AppException(ErrorCode.ROOM_CODE_REQUIRED);
        }
        if (request.getName() == null || request.getName().isBlank()) {
            throw new AppException(ErrorCode.ROOM_NAME_REQUIRED);
        }
        if (request.getFloor() == null) {
            throw new AppException(ErrorCode.FLOOR_REQUIRED);
        }

        validateRoomNumericBounds(request.getFloor(), request.getCapacity(), request.getTargetComfortScore());
        if (!FurnitureGeometryValidator.validateBoundaryPolygon(request.getBoundaryPolygon())) {
            throw new AppException(ErrorCode.INVALID_PARAMETER);
        }
        validateStructuralColumns(request.getStructuralColumns());

        String normalizedCode = request.getCode().trim().toUpperCase();
        if (roomRepository.existsByCode(normalizedCode)) {
            throw new AppException(ErrorCode.ROOM_EXISTED);
        }

        RoomType resolvedType = request.getType() != null ? request.getType() : RoomType.STUDY_ROOM;
        String normalizedZoneId = (request.getZoneId() != null && !request.getZoneId().isBlank())
                ? request.getZoneId().trim()
                : null;
        if (zoneAccessService != null) {
            if (normalizedZoneId != null) {
                zoneAccessService.assertKnownZone(normalizedZoneId);
                zoneAccessService.assertZone(normalizedZoneId);
            } else if (!zoneAccessService.currentScope().fullAccess()) {
                throw new AppException(ErrorCode.ZONE_ID_REQUIRED);
            }
        }
        Boolean resolvedPublicVisible = request.getPublicVisible() != null
                ? request.getPublicVisible()
                : resolvedType != RoomType.BOOK_STORAGE;
        RoomThresholdConfig validatedThresholds = request.getThresholds() != null
                ? buildAndValidateThresholds(resolvedType, null, request.getThresholds())
                : null;

        Room room = Room.builder()
                .code(normalizedCode)
                .name(request.getName().trim())
                .floor(request.getFloor())
                .capacity(request.getCapacity())
                .description(request.getDescription())
                .targetComfortScore(request.getTargetComfortScore())
                .boundaryPolygon(request.getBoundaryPolygon())
                .type(resolvedType)
                .zoneId(normalizedZoneId)
                .publicVisible(resolvedPublicVisible)
                .structuralColumns(request.getStructuralColumns())
                .thresholds(validatedThresholds)
                .build();

        try {
            Room saved = roomRepository.save(room);
            log.info("New room created: '{}' (code={}, floor={})", saved.getName(), saved.getCode(), saved.getFloor());
            return toRoomResponse(saved);
        } catch (DuplicateKeyException ex) {
            throw new AppException(ErrorCode.ROOM_EXISTED);
        }
    }

    private boolean isRoomVisibleToCaller(Room room) {
        if (zoneAccessService == null) {
            return true;
        }
        return zoneAccessService.canAccessRoom(room);
    }

    private void assertRoomAccess(Room room) {
        if (zoneAccessService != null) {
            zoneAccessService.assertRoom(room);
        }
    }

    public List<RoomResponse> getAll() {
        return roomRepository.findAll().stream()
                .filter(this::isRoomVisibleToCaller)
                .map(this::toRoomResponse)
                .collect(Collectors.toList());
    }

    public PageResponse<RoomResponse> getAll(Pageable pageable, Integer floor) {
        ZoneAccessService.ZoneScope scope = zoneAccessService != null ? zoneAccessService.currentScope() : null;
        if (mongoTemplate != null) {
            Query query = new Query();
            if (floor != null) {
                query.addCriteria(Criteria.where("floor").is(floor));
            }
            if (scope != null && !scope.fullAccess()) {
                Set<String> allowedZones = scope.zones();
                if (allowedZones.isEmpty()) {
                    return PageResponse.<RoomResponse>builder()
                            .content(List.of())
                            .page(pageable.getPageNumber())
                            .size(pageable.getPageSize())
                            .totalElements(0)
                            .totalPages(0)
                            .last(true)
                            .build();
                }
                List<String> deviceRoomIds = deviceRepository.findByZoneIdIn(allowedZones).stream()
                        .filter(Objects::nonNull)
                        .map(d -> d.getRoomId())
                        .filter(rid -> rid != null && !rid.isBlank())
                        .distinct()
                        .toList();
                List<Criteria> orCriteria = new ArrayList<>();
                orCriteria.add(Criteria.where("zoneId").in(allowedZones));
                if (!deviceRoomIds.isEmpty()) {
                    orCriteria.add(new Criteria().andOperator(
                            new Criteria().orOperator(
                                    Criteria.where("zoneId").is(null),
                                    Criteria.where("zoneId").is("")
                            ),
                            Criteria.where("_id").in(deviceRoomIds)
                    ));
                }
                query.addCriteria(new Criteria().orOperator(orCriteria.toArray(Criteria[]::new)));
            }
            long total = mongoTemplate.count(query, Room.class);
            List<Room> rows = mongoTemplate.find(query.with(pageable), Room.class);
            int pageSize = pageable.getPageSize() > 0 ? pageable.getPageSize() : 10;
            int totalPages = (int) Math.ceil((double) total / pageSize);
            boolean last = (long) (pageable.getPageNumber() + 1) * pageSize >= total;
            return PageResponse.<RoomResponse>builder()
                    .content(rows.stream().map(this::toRoomResponse).collect(Collectors.toList()))
                    .page(pageable.getPageNumber())
                    .size(pageSize)
                    .totalElements(total)
                    .totalPages(totalPages)
                    .last(last)
                    .build();
        }

        if (floor != null || (scope != null && !scope.fullAccess())) {
            List<Room> matchingRooms = (floor != null ? roomRepository.findByFloor(floor) : roomRepository.findAll())
                    .stream()
                    .filter(this::isRoomVisibleToCaller)
                    .collect(Collectors.toList());
            long rawOffset = pageable.getOffset();
            int pageSize = Math.max(1, pageable.getPageSize());
            List<Room> sub;
            if (rawOffset < 0 || rawOffset >= matchingRooms.size()) {
                sub = List.of();
            } else {
                int start = (int) rawOffset;
                int end = (int) Math.min(rawOffset + pageSize, matchingRooms.size());
                sub = matchingRooms.subList(start, end);
            }
            Page<Room> page = new PageImpl<>(sub, pageable, matchingRooms.size());
            return PageResponse.<RoomResponse>builder()
                    .content(page.getContent().stream().map(this::toRoomResponse).collect(Collectors.toList()))
                    .page(page.getNumber())
                    .size(page.getSize())
                    .totalElements(page.getTotalElements())
                    .totalPages(page.getTotalPages())
                    .last(page.isLast())
                    .build();
        }

        Page<Room> page = roomRepository.findAll(pageable);
        return PageResponse.<RoomResponse>builder()
                .content(page.getContent().stream().map(this::toRoomResponse).collect(Collectors.toList()))
                .page(page.getNumber())
                .size(page.getSize())
                .totalElements(page.getTotalElements())
                .totalPages(page.getTotalPages())
                .last(page.isLast())
                .build();
    }

    public RoomResponse getById(String id) {
        Room room = findRoomById(id);
        assertRoomAccess(room);
        return toRoomResponse(room);
    }

    public RoomResponse getByCode(String code) {
        Room room = roomRepository.findByCode(code.trim().toUpperCase())
                .orElseThrow(() -> new AppException(ErrorCode.ROOM_NOT_EXISTED));
        assertRoomAccess(room);
        return toRoomResponse(room);
    }

    public List<RoomResponse> getByFloor(Integer floor) {
        return roomRepository.findByFloor(floor).stream()
                .filter(this::isRoomVisibleToCaller)
                .map(this::toRoomResponse)
                .collect(Collectors.toList());
    }

    @Autowired(required = false)
    @lombok.experimental.NonFinal
    DeviceMetadataCache deviceMetadataCache;

    public void setDeviceMetadataCache(DeviceMetadataCache deviceMetadataCache) {
        this.deviceMetadataCache = deviceMetadataCache;
    }

    @PreAuthorize("hasAuthority('MANAGE_ZONES')")
    public RoomResponse update(String id, RoomUpdateRequest request) {
        if (request == null) {
            throw new AppException(ErrorCode.INVALID_REQUEST_PAYLOAD);
        }
        validateRoomNumericBounds(request.getFloor(), request.getCapacity(), request.getTargetComfortScore());
        if (request.getBoundaryPolygon() != null
                && !FurnitureGeometryValidator.validateBoundaryPolygon(request.getBoundaryPolygon())) {
            throw new AppException(ErrorCode.INVALID_PARAMETER);
        }
        validateStructuralColumns(request.getStructuralColumns());

        Room room = findRoomById(id);
        assertRoomAccess(room);
        String previousZoneId = room.getZoneId();

        if (request.getZoneId() != null && !request.getZoneId().isBlank()) {
            String normalizedZone = request.getZoneId().trim();
            if (zoneAccessService != null) {
                zoneAccessService.assertKnownZone(normalizedZone);
                zoneAccessService.assertZone(normalizedZone);
            }
            room.setZoneId(normalizedZone);
        }
        if (request.getPublicVisible() != null) {
            room.setPublicVisible(request.getPublicVisible());
        } else if (request.getType() == RoomType.BOOK_STORAGE) {
            room.setPublicVisible(false);
        }
        if (request.getStructuralColumns() != null) {
            room.setStructuralColumns(request.getStructuralColumns());
        }

        if (request.getName() != null && !request.getName().isBlank()) {
            room.setName(request.getName().trim());
        }
        if (request.getFloor() != null) {
            room.setFloor(request.getFloor());
        }
        if (Boolean.TRUE.equals(request.getClearCapacity())) {
            room.setCapacity(null);
        } else if (request.getCapacity() != null) {
            room.setCapacity(request.getCapacity());
        }
        if (request.getDescription() != null) {
            String trimmedDesc = request.getDescription().trim();
            room.setDescription(trimmedDesc.isEmpty() ? null : trimmedDesc);
        }
        if (request.getTargetComfortScore() != null) {
            room.setTargetComfortScore(request.getTargetComfortScore());
        }
        if (request.getBoundaryPolygon() != null) {
            room.setBoundaryPolygon(request.getBoundaryPolygon());
        }
        if (request.getType() != null) {
            room.setType(request.getType());
        }

        Room updated = roomRepository.save(room);
        if (updated.getZoneId() != null && !Objects.equals(previousZoneId, updated.getZoneId()) && deviceRepository != null) {
            List<com.example.AIoTLibTQB.document.Device> roomDevices = deviceRepository.findByRoomId(id);
            if (roomDevices != null) {
                for (com.example.AIoTLibTQB.document.Device dev : roomDevices) {
                    if (dev != null && !updated.getZoneId().equals(dev.getZoneId())) {
                        dev.setZoneId(updated.getZoneId());
                        deviceRepository.save(dev);
                        if (deviceMetadataCache != null && dev.getHardwareId() != null) {
                            deviceMetadataCache.invalidate(dev.getHardwareId());
                        }
                    }
                }
            }
        }
        if (comfortScoreService != null) {
            comfortScoreService.invalidateRoomTypeCache(id);
        }
        if (latestTelemetryCache != null) {
            latestTelemetryCache.removeRoomTelemetry(id);
        }
        if (alertRuleEngine != null) {
            alertRuleEngine.invalidateRoomCache(id);
            if (updated.getType() != RoomType.BOOK_STORAGE) {
                alertRuleEngine.onRoomTypeChanged(id, updated.getType());
            }
        }
        log.info("Room updated: '{}' (code={})", updated.getName(), updated.getCode());
        return toRoomResponse(updated);
    }

    @PreAuthorize("hasAuthority('MANAGE_ALERT_CONFIG')")
    public RoomResponse updateThresholds(String id, RoomThresholdUpdateRequest request) {
        if (request == null) {
            throw new AppException(ErrorCode.INVALID_REQUEST_PAYLOAD);
        }
        Room room = findRoomById(id);
        assertRoomAccess(room);
        RoomType rType = room.getType() != null ? room.getType() : RoomType.STUDY_ROOM;
        RoomThresholdConfig merged = buildAndValidateThresholds(rType, room.getThresholds(), request);

        room.setThresholds(merged);
        Room updated = roomRepository.save(room);
        if (alertRuleEngine != null) {
            alertRuleEngine.invalidateRoomCache(id);
        }
        log.info("Room thresholds updated: '{}' (code={})", updated.getName(), updated.getCode());
        return toRoomResponse(updated);
    }

    private void validateRoomNumericBounds(Integer floor, Integer capacity, Double targetComfortScore) {
        if (floor != null && (floor < 0 || floor > 20)) {
            throw new AppException(ErrorCode.INVALID_PARAMETER);
        }
        if (capacity != null && capacity < 0) {
            throw new AppException(ErrorCode.INVALID_PARAMETER);
        }
        if (targetComfortScore != null
                && (!Double.isFinite(targetComfortScore) || targetComfortScore < 0.0 || targetComfortScore > 100.0)) {
            throw new AppException(ErrorCode.INVALID_PARAMETER);
        }
    }

    private void validateStructuralColumns(List<com.example.AIoTLibTQB.document.Point2D> columns) {
        if (columns == null) {
            return;
        }
        if (columns.size() > 100) {
            throw new AppException(ErrorCode.INVALID_PARAMETER);
        }
        for (com.example.AIoTLibTQB.document.Point2D pt : columns) {
            if (pt == null || pt.getX() == null || pt.getY() == null
                    || !Double.isFinite(pt.getX()) || !Double.isFinite(pt.getY())
                    || pt.getX() < 0.0 || pt.getX() > 1.0
                    || pt.getY() < 0.0 || pt.getY() > 1.0) {
                throw new AppException(ErrorCode.INVALID_PARAMETER);
            }
        }
    }

    private RoomThresholdConfig buildAndValidateThresholds(
            RoomType rType,
            RoomThresholdConfig baseConfig,
            RoomThresholdUpdateRequest request) {
        RoomThresholdConfig base = baseConfig != null
                ? baseConfig.mergeWithDefaults(rType)
                : RoomThresholdConfig.defaultFor(rType);

        Double resolvedHumidityMin = request.getHumidityMin() != null
                ? request.getHumidityMin()
                : (rType == RoomType.BOOK_STORAGE
                        ? base.getHumidityMin()
                        : (baseConfig != null ? baseConfig.getHumidityMin() : null));
        Double resolvedHumidityMax = request.getHumidityMax() != null
                ? request.getHumidityMax()
                : (rType == RoomType.BOOK_STORAGE
                        ? base.getHumidityMax()
                        : (baseConfig != null ? baseConfig.getHumidityMax() : null));

        RoomThresholdConfig merged = RoomThresholdConfig.builder()
                .noiseAvgMax(request.getNoiseAvgMax() != null ? request.getNoiseAvgMax() : base.getNoiseAvgMax())
                .noisePeakMax(request.getNoisePeakMax() != null ? request.getNoisePeakMax() : base.getNoisePeakMax())
                .noisePeakImmediate(request.getNoisePeakImmediate() != null ? request.getNoisePeakImmediate() : base.getNoisePeakImmediate())
                .tempMin(request.getTempMin() != null ? request.getTempMin() : base.getTempMin())
                .tempMax(request.getTempMax() != null ? request.getTempMax() : base.getTempMax())
                .humidityMin(resolvedHumidityMin)
                .humidityMax(resolvedHumidityMax)
                .pm25Max(request.getPm25Max() != null ? request.getPm25Max() : base.getPm25Max())
                .build();

        if (!isFiniteOrNull(merged.getNoiseAvgMax()) || !isFiniteOrNull(merged.getNoisePeakMax())
                || !isFiniteOrNull(merged.getNoisePeakImmediate()) || !isFiniteOrNull(merged.getTempMin())
                || !isFiniteOrNull(merged.getTempMax()) || !isFiniteOrNull(merged.getHumidityMin())
                || !isFiniteOrNull(merged.getHumidityMax()) || !isFiniteOrNull(merged.getPm25Max())) {
            throw new AppException(ErrorCode.INVALID_PARAMETER);
        }
        if ((merged.getNoiseAvgMax() != null && (merged.getNoiseAvgMax() < 30.0 || merged.getNoiseAvgMax() > 120.0))
                || (merged.getNoisePeakMax() != null && (merged.getNoisePeakMax() < 30.0 || merged.getNoisePeakMax() > 130.0))
                || (merged.getNoisePeakImmediate() != null && (merged.getNoisePeakImmediate() < 40.0 || merged.getNoisePeakImmediate() > 140.0))
                || (merged.getTempMin() != null && (merged.getTempMin() < -10.0 || merged.getTempMin() > 50.0))
                || (merged.getTempMax() != null && (merged.getTempMax() < -10.0 || merged.getTempMax() > 60.0))
                || (merged.getHumidityMin() != null && (merged.getHumidityMin() < 0.0 || merged.getHumidityMin() > 100.0))
                || (merged.getHumidityMax() != null && (merged.getHumidityMax() < 0.0 || merged.getHumidityMax() > 100.0))
                || (merged.getPm25Max() != null && (merged.getPm25Max() < 1.0 || merged.getPm25Max() > 500.0))) {
            throw new AppException(ErrorCode.INVALID_PARAMETER);
        }
        if (merged.getTempMin() != null && merged.getTempMax() != null && merged.getTempMin() >= merged.getTempMax()) {
            throw new AppException(ErrorCode.INVALID_PARAMETER);
        }
        Double effectiveHumMin = merged.getHumidityMin() != null ? merged.getHumidityMin() : base.getHumidityMin();
        Double effectiveHumMax = merged.getHumidityMax() != null ? merged.getHumidityMax() : base.getHumidityMax();
        if ((merged.getHumidityMin() != null || merged.getHumidityMax() != null)
                && effectiveHumMin != null && effectiveHumMax != null && effectiveHumMin >= effectiveHumMax) {
            throw new AppException(ErrorCode.INVALID_PARAMETER);
        }
        if (merged.getNoiseAvgMax() != null && merged.getNoisePeakMax() != null && merged.getNoiseAvgMax() >= merged.getNoisePeakMax()) {
            throw new AppException(ErrorCode.INVALID_PARAMETER);
        }
        if (merged.getNoisePeakMax() != null && merged.getNoisePeakImmediate() != null && merged.getNoisePeakMax() > merged.getNoisePeakImmediate()) {
            throw new AppException(ErrorCode.INVALID_PARAMETER);
        }
        return merged;
    }

    private static boolean isFiniteOrNull(Double val) {
        return val == null || Double.isFinite(val);
    }

    @PreAuthorize("hasAuthority('ADMIN')")
    public void delete(String id) {
        Room room = findRoomById(id);
        assertRoomAccess(room);
        if (!deviceRepository.findByRoomId(id).isEmpty()) {
            throw new AppException(ErrorCode.ROOM_HAS_DEVICES);
        }
        roomRepository.deleteById(id);
        if (roomFurnitureLayoutRepository != null) {
            roomFurnitureLayoutRepository.findByRoomId(id).ifPresent(roomFurnitureLayoutRepository::delete);
        }
        if (comfortScoreService != null) {
            comfortScoreService.invalidateRoomTypeCache(id);
        }
        if (latestTelemetryCache != null) {
            latestTelemetryCache.removeRoomTelemetry(id);
        }
        if (alertRuleEngine != null) {
            alertRuleEngine.onRoomDeleted(id);
        }
        if (telemetryConflationService != null) {
            telemetryConflationService.removeRoomSignature(id);
        }
        log.warn("Room deleted: (id={})", id);
    }

    @PreAuthorize("hasAuthority('ADMIN')")
    public void deleteRoom(String id) {
        delete(id);
    }

    public RoomFurnitureResponse getFurnitureLayout(String roomId, boolean includeSensitive) {
        Room room = findRoomById(roomId);
        assertRoomAccess(room);
        if (roomFurnitureLayoutRepository == null) {
            return RoomFurnitureResponse.builder()
                    .roomId(roomId)
                    .version(null)
                    .items(List.of())
                    .auditHistory(List.of())
                    .build();
        }
        return roomFurnitureLayoutRepository.findByRoomId(roomId)
                .map(layout -> toFurnitureResponse(layout, layout.getVersion(), includeSensitive))
                .orElseGet(() -> RoomFurnitureResponse.builder()
                        .roomId(roomId)
                        .version(null)
                        .items(List.of())
                        .auditHistory(List.of())
                        .build());
    }

    @PreAuthorize("hasAnyAuthority('EDIT_FURNITURE', 'MANAGE_ZONES')")
    public RoomFurnitureResponse updateFurnitureLayout(
            String roomId,
            RoomFurnitureUpdateRequest request,
            String operatorUsername) {
        return updateFurnitureLayout(roomId, request, operatorUsername, true);
    }

    @PreAuthorize("hasAnyAuthority('EDIT_FURNITURE', 'MANAGE_ZONES')")
    public RoomFurnitureResponse updateFurnitureLayout(
            String roomId,
            RoomFurnitureUpdateRequest request,
            String operatorUsername,
            boolean includeSensitive) {
        if (request == null || request.getItems() == null) {
            throw new AppException(ErrorCode.INVALID_REQUEST_PAYLOAD);
        }
        Room room = findRoomById(roomId);
        assertRoomAccess(room);
        List<FurnitureItemDoc> sanitizedItems = sanitizeAndValidateFurnitureItems(room, request.getItems());

        RoomFurnitureLayout existing = roomFurnitureLayoutRepository != null
                ? roomFurnitureLayoutRepository.findByRoomId(roomId).orElse(null)
                : null;

        if (!includeSensitive && existing != null && existing.getItems() != null) {
            Set<String> incomingIds = sanitizedItems.stream()
                    .map(FurnitureItemDoc::getId)
                    .collect(Collectors.toSet());
            for (FurnitureItemDoc prev : existing.getItems()) {
                if (prev != null && "IOT_NODE".equalsIgnoreCase(prev.getTypeId())
                        && prev.getId() != null && !incomingIds.contains(prev.getId())) {
                    sanitizedItems.add(prev);
                    incomingIds.add(prev.getId());
                }
            }
        }

        Long requestedExpectedVersion = request.getExpectedVersion();
        Long previousVersionObj = existing != null ? existing.getVersion() : null;
        boolean isUpdate = existing != null;

        if (isUpdate) {
            if (!Objects.equals(requestedExpectedVersion, previousVersionObj)) {
                throw new AppException(ErrorCode.FURNITURE_VERSION_CONFLICT);
            }
        } else if (requestedExpectedVersion != null && requestedExpectedVersion != 0L) {
            throw new AppException(ErrorCode.FURNITURE_VERSION_CONFLICT);
        }

        Instant now = Instant.now();
        String actor = (operatorUsername != null && !operatorUsername.isBlank())
                ? operatorUsername.trim()
                : "system";
        Long nextAuditVersion = isUpdate
                ? (previousVersionObj != null ? previousVersionObj + 1L : 0L)
                : 0L;

        String summary = (request.getChangeNote() != null && !request.getChangeNote().isBlank())
                ? request.getChangeNote().trim()
                : String.format("Cập nhật bố cục nội thất (%d đối tượng)", sanitizedItems.size());

        RoomFurnitureLayout target = isUpdate
                ? existing
                : RoomFurnitureLayout.builder()
                        .roomId(roomId)
                        .items(new ArrayList<>())
                        .auditHistory(new ArrayList<>())
                        .build();

        target.setItems(new ArrayList<>(sanitizedItems));
        target.setUpdatedBy(actor);
        target.setUpdatedAt(now);

        List<FurnitureAuditEntry> history = target.getAuditHistory() != null
                ? new ArrayList<>(target.getAuditHistory())
                : new ArrayList<>();
        history.add(FurnitureAuditEntry.builder()
                .timestamp(now)
                .username(actor)
                .actionSummary(summary)
                .version(nextAuditVersion)
                .build());
        if (history.size() > 50) {
            history = new ArrayList<>(history.subList(history.size() - 50, history.size()));
        }
        target.setAuditHistory(history);

        if (roomFurnitureLayoutRepository == null) {
            return toFurnitureResponse(target, nextAuditVersion, includeSensitive);
        }

        try {
            RoomFurnitureLayout saved = roomFurnitureLayoutRepository.save(target);
            RoomFurnitureLayout effective = saved != null ? saved : target;
            Long resolvedVersion;
            if (isUpdate) {
                resolvedVersion = (effective.getVersion() != null && !Objects.equals(effective.getVersion(), previousVersionObj))
                        ? effective.getVersion()
                        : nextAuditVersion;
            } else {
                resolvedVersion = effective.getVersion() != null ? effective.getVersion() : 0L;
            }
            if (!effective.getAuditHistory().isEmpty()) {
                FurnitureAuditEntry lastEntry = effective.getAuditHistory().get(effective.getAuditHistory().size() - 1);
                lastEntry.setVersion(resolvedVersion);
            }
            log.info("Furniture layout updated for room '{}' ({}): version={}, items={}, by={}",
                    room.getCode(), roomId, resolvedVersion, sanitizedItems.size(), actor);
            return toFurnitureResponse(effective, resolvedVersion, includeSensitive);
        } catch (OptimisticLockingFailureException | DuplicateKeyException ex) {
            throw new AppException(ErrorCode.FURNITURE_VERSION_CONFLICT);
        }
    }

    private List<FurnitureItemDoc> sanitizeAndValidateFurnitureItems(Room room, List<FurnitureItemDoc> rawItems) {
        List<Point2D> structuralColumns = (room.getStructuralColumns() != null && !room.getStructuralColumns().isEmpty())
                ? room.getStructuralColumns()
                : TqbPresetColumnsRegistry.getColumnsForRoomCode(room.getCode());
        List<FurnitureItemDoc> normalized = new ArrayList<>(rawItems.size());
        Set<String> seenIds = new HashSet<>();
        for (FurnitureItemDoc raw : rawItems) {
            if (raw == null || raw.getId() == null || raw.getId().isBlank()
                    || raw.getTypeId() == null || raw.getTypeId().isBlank()
                    || raw.getX() == null || raw.getY() == null
                    || raw.getWidthM() == null || raw.getDepthM() == null
                    || !Double.isFinite(raw.getX()) || !Double.isFinite(raw.getY())
                    || !Double.isFinite(raw.getWidthM()) || !Double.isFinite(raw.getDepthM())
                    || raw.getX() < 0.0 || raw.getX() > 1.0
                    || raw.getY() < 0.0 || raw.getY() > 1.0
                    || raw.getWidthM() < 0.1 || raw.getWidthM() > 25.0
                    || raw.getDepthM() < 0.1 || raw.getDepthM() > 25.0
                    || (raw.getRotationDeg() != null && !Double.isFinite(raw.getRotationDeg()))) {
                throw new AppException(ErrorCode.INVALID_REQUEST_PAYLOAD);
            }
            String trimmedId = raw.getId().trim();
            if (!seenIds.add(trimmedId)) {
                throw new AppException(ErrorCode.INVALID_REQUEST_PAYLOAD);
            }
            double rot = raw.getRotationDeg() != null ? raw.getRotationDeg() : 0.0;
            FurnitureItemDoc item = FurnitureItemDoc.builder()
                    .id(trimmedId)
                    .typeId(raw.getTypeId().trim().toUpperCase())
                    .label(raw.getLabel() != null ? raw.getLabel().trim() : "")
                    .x(raw.getX())
                    .y(raw.getY())
                    .widthM(raw.getWidthM())
                    .depthM(raw.getDepthM())
                    .rotationDeg(rot)
                    .locked(Boolean.TRUE.equals(raw.getLocked()))
                    .build();

            if (!FurnitureGeometryValidator.isFurnitureInsideRoom(item, room.getBoundaryPolygon())) {
                throw new AppException(ErrorCode.FURNITURE_OUT_OF_BOUNDS);
            }
            if (FurnitureGeometryValidator.doesFurnitureOverlapColumn(
                    item, structuralColumns, FurnitureGeometryValidator.STRUCTURAL_COLUMN_SIZE_M)) {
                throw new AppException(ErrorCode.FURNITURE_OUT_OF_BOUNDS);
            }
            normalized.add(item);
        }

        for (int i = 0; i < normalized.size(); i++) {
            for (int j = i + 1; j < normalized.size(); j++) {
                if (FurnitureGeometryValidator.doFurnitureItemsOverlap(normalized.get(i), normalized.get(j))) {
                    throw new AppException(ErrorCode.FURNITURE_OUT_OF_BOUNDS);
                }
            }
        }
        return normalized;
    }

    private RoomFurnitureResponse toFurnitureResponse(
            RoomFurnitureLayout layout,
            Long resolvedVersion,
            boolean includeSensitive) {
        List<FurnitureItemDoc> rawItems = layout.getItems() != null ? layout.getItems() : List.of();
        List<FurnitureItemDoc> visibleItems = includeSensitive
                ? new ArrayList<>(rawItems)
                : rawItems.stream()
                        .filter(it -> !"IOT_NODE".equalsIgnoreCase(it.getTypeId()))
                        .collect(Collectors.toList());

        List<FurnitureAuditEntry> history = includeSensitive && layout.getAuditHistory() != null
                ? new ArrayList<>(layout.getAuditHistory())
                : List.of();

        return RoomFurnitureResponse.builder()
                .roomId(layout.getRoomId())
                .version(includeSensitive ? resolvedVersion : null)
                .items(visibleItems)
                .updatedBy(includeSensitive ? layout.getUpdatedBy() : null)
                .updatedAt(includeSensitive ? layout.getUpdatedAt() : null)
                .auditHistory(history)
                .build();
    }

    private Room findRoomById(String id) {
        return roomRepository.findById(id)
                .orElseThrow(() -> new AppException(ErrorCode.ROOM_NOT_EXISTED));
    }

    private RoomResponse toRoomResponse(Room room) {
        RoomType rType = room.getType() != null ? room.getType() : RoomType.STUDY_ROOM;
        RoomThresholdConfig cfg = room.getThresholds() != null
                ? room.getThresholds().mergeWithDefaults(rType)
                : RoomThresholdConfig.defaultFor(rType);
        return RoomResponse.builder()
                .id(room.getId())
                .code(room.getCode())
                .name(room.getName())
                .floor(room.getFloor())
                .capacity(room.getCapacity())
                .description(room.getDescription())
                .targetComfortScore(room.getTargetComfortScore())
                .boundaryPolygon(room.getBoundaryPolygon())
                .type(rType)
                .zoneId(room.getZoneId())
                .publicVisible(room.getPublicVisible() != null ? room.getPublicVisible() : rType != RoomType.BOOK_STORAGE)
                .structuralColumns((room.getStructuralColumns() != null && !room.getStructuralColumns().isEmpty())
                        ? room.getStructuralColumns()
                        : TqbPresetColumnsRegistry.getColumnsForRoomCode(room.getCode()))
                .thresholds(cfg)
                .createdAt(room.getCreatedAt())
                .updatedAt(room.getUpdatedAt())
                .build();
    }
}
