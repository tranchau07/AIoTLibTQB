package com.example.AIoTLibTQB.controller;

import com.example.AIoTLibTQB.document.FurnitureItemDoc;
import com.example.AIoTLibTQB.document.Room;
import com.example.AIoTLibTQB.document.RoomFurnitureLayout;
import com.example.AIoTLibTQB.document.TelemetryRecord;
import com.example.AIoTLibTQB.dto.response.ApiResponse;
import com.example.AIoTLibTQB.dto.response.PublicRoomStatusResponse;
import com.example.AIoTLibTQB.dto.response.RoomFurnitureResponse;
import com.example.AIoTLibTQB.dto.response.TelemetryResponse;
import com.example.AIoTLibTQB.enums.ErrorCode;
import com.example.AIoTLibTQB.enums.RoomType;
import com.example.AIoTLibTQB.exception.AppException;
import com.example.AIoTLibTQB.repository.RoomFurnitureLayoutRepository;
import com.example.AIoTLibTQB.repository.RoomRepository;
import com.example.AIoTLibTQB.service.LatestTelemetryCache;
import com.example.AIoTLibTQB.service.TelemetryRollupService;
import com.example.AIoTLibTQB.service.TelemetryService;
import com.example.AIoTLibTQB.service.TqbPresetColumnsRegistry;
import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import lombok.AccessLevel;
import lombok.experimental.FieldDefaults;
import lombok.experimental.NonFinal;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.Sort;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.aggregation.Aggregation;
import org.springframework.data.mongodb.core.aggregation.AggregationOptions;
import org.springframework.data.mongodb.core.aggregation.AggregationResults;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.web.bind.annotation.*;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/api/v1/public")
@FieldDefaults(level = AccessLevel.PRIVATE, makeFinal = true)
public class PublicController {

    RoomRepository roomRepository;
    TelemetryService telemetryService;
    RoomFurnitureLayoutRepository roomFurnitureLayoutRepository;
    LatestTelemetryCache latestTelemetryCache;

    private static final Duration PUBLIC_TELEMETRY_STALE_WINDOW = Duration.ofMinutes(10);
    private static final Duration PUBLIC_DB_FALLBACK_WINDOW = Duration.ofHours(24);

    @NonFinal
    MongoTemplate mongoTemplate;

    @NonFinal
    Clock clock = Clock.systemUTC();

    Cache<String, Boolean> emptyRoomNegativeCache = Caffeine.newBuilder()
            .expireAfterWrite(Duration.ofSeconds(15))
            .maximumSize(2000)
            .build();

    @Autowired(required = false)
    public void setMongoTemplate(MongoTemplate mongoTemplate) {
        this.mongoTemplate = mongoTemplate;
    }

    @Autowired(required = false)
    public void setClock(Clock clock) {
        if (clock != null) {
            this.clock = clock;
        }
    }

    @Autowired
    public PublicController(
            RoomRepository roomRepository,
            TelemetryService telemetryService,
            @Autowired(required = false) RoomFurnitureLayoutRepository roomFurnitureLayoutRepository,
            @Autowired(required = false) LatestTelemetryCache latestTelemetryCache) {
        this.roomRepository = roomRepository;
        this.telemetryService = telemetryService;
        this.roomFurnitureLayoutRepository = roomFurnitureLayoutRepository;
        this.latestTelemetryCache = latestTelemetryCache;
    }

    public PublicController(
            RoomRepository roomRepository,
            TelemetryService telemetryService,
            RoomFurnitureLayoutRepository roomFurnitureLayoutRepository) {
        this(roomRepository, telemetryService, roomFurnitureLayoutRepository, null);
    }

    public PublicController(RoomRepository roomRepository, TelemetryService telemetryService) {
        this(roomRepository, telemetryService, null, null);
    }

    private static boolean isPublicRoomVisible(Room room) {
        if (room == null) {
            return false;
        }
        return room.getType() != RoomType.BOOK_STORAGE && !Boolean.FALSE.equals(room.getPublicVisible());
    }

    @GetMapping("/rooms")
    public ApiResponse<List<PublicRoomStatusResponse>> getPublicRooms(
            @RequestParam(required = false) Integer floor
    ) {
        List<Room> rooms = (floor != null)
                ? roomRepository.findByFloor(floor)
                : roomRepository.findAll();

        List<Room> visibleRooms = rooms.stream()
                .filter(PublicController::isPublicRoomVisible)
                .collect(Collectors.toList());

        Map<String, TelemetryResponse> telemetryByRoom = resolveTelemetryBatch(visibleRooms);

        List<PublicRoomStatusResponse> result = visibleRooms.stream()
                .map(room -> toPublicStatus(room, telemetryByRoom.get(room.getId())))
                .collect(Collectors.toList());

        return ApiResponse.<List<PublicRoomStatusResponse>>builder()
                .result(result)
                .build();
    }

    @GetMapping("/rooms/{id}/latest")
    public ApiResponse<PublicRoomStatusResponse> getPublicRoomLatest(@PathVariable String id) {
        Room room = roomRepository.findById(id)
                .orElseThrow(() -> new AppException(ErrorCode.ROOM_NOT_EXISTED));
        if (!isPublicRoomVisible(room)) {
            throw new AppException(ErrorCode.ROOM_NOT_EXISTED);
        }
        return ApiResponse.<PublicRoomStatusResponse>builder()
                .result(toPublicStatus(room))
                .build();
    }

    @GetMapping("/rooms/{id}/furniture")
    public ApiResponse<RoomFurnitureResponse> getPublicRoomFurniture(@PathVariable String id) {
        Room room = roomRepository.findById(id)
                .orElseThrow(() -> new AppException(ErrorCode.ROOM_NOT_EXISTED));
        if (!isPublicRoomVisible(room)) {
            throw new AppException(ErrorCode.ROOM_NOT_EXISTED);
        }
        RoomFurnitureResponse response = roomFurnitureLayoutRepository == null
                ? RoomFurnitureResponse.builder()
                        .roomId(id)
                        .version(null)
                        .items(List.of())
                        .auditHistory(List.of())
                        .build()
                : roomFurnitureLayoutRepository.findByRoomId(id)
                        .map(layout -> {
                            List<FurnitureItemDoc> raw = layout.getItems() != null ? layout.getItems() : List.of();
                            List<FurnitureItemDoc> anonymized = raw.stream()
                                    .filter(it -> !"IOT_NODE".equalsIgnoreCase(it.getTypeId()))
                                    .collect(Collectors.toList());
                            return RoomFurnitureResponse.builder()
                                    .roomId(id)
                                    .version(null)
                                    .items(anonymized)
                                    .updatedAt(null)
                                    .auditHistory(List.of())
                                    .build();
                        })
                        .orElseGet(() -> RoomFurnitureResponse.builder()
                                .roomId(id)
                                .version(null)
                                .items(List.of())
                                .auditHistory(List.of())
                                .build());
        return ApiResponse.<RoomFurnitureResponse>builder()
                .result(response)
                .build();
    }

    private Map<String, TelemetryResponse> resolveTelemetryBatch(List<Room> rooms) {
        Map<String, TelemetryResponse> resolved = new HashMap<>();
        List<String> missRoomIds = new ArrayList<>();

        for (Room room : rooms) {
            if (room == null || room.getId() == null) {
                continue;
            }
            String roomId = room.getId();
            TelemetryResponse cached = latestTelemetryCache != null
                    ? latestTelemetryCache.getRoomTelemetry(roomId).orElse(null)
                    : null;
            if (cached != null) {
                resolved.put(roomId, cached);
                emptyRoomNegativeCache.invalidate(roomId);
            } else if (emptyRoomNegativeCache.getIfPresent(roomId) == null) {
                missRoomIds.add(roomId);
            }
        }

        if (missRoomIds.isEmpty()) {
            return resolved;
        }

        if (mongoTemplate != null) {
            try {
                Instant fallbackSince = clock.instant().minus(PUBLIC_DB_FALLBACK_WINDOW);
                Aggregation aggregation = Aggregation.newAggregation(
                        Aggregation.match(Criteria.where("metadata.roomId").in(missRoomIds)
                                .and("timestamp").gte(fallbackSince)),
                        Aggregation.sort(Sort.Direction.DESC, "timestamp"),
                        Aggregation.group("metadata.roomId").first(Aggregation.ROOT).as("latest"),
                        Aggregation.replaceRoot("latest")
                ).withOptions(AggregationOptions.builder()
                        .allowDiskUse(true)
                        .maxTime(Duration.ofSeconds(5))
                        .build());
                AggregationResults<TelemetryRecord> results =
                        mongoTemplate.aggregate(aggregation, TelemetryRollupService.RAW_COLLECTION, TelemetryRecord.class);
                if (results != null && results.getMappedResults() != null) {
                    for (TelemetryRecord rec : results.getMappedResults()) {
                        if (rec != null && rec.getMetadata() != null && rec.getMetadata().getRoomId() != null) {
                            resolved.put(rec.getMetadata().getRoomId(), toTelemetryResponse(rec));
                        }
                    }
                }
                for (String roomId : missRoomIds) {
                    if (!resolved.containsKey(roomId)) {
                        emptyRoomNegativeCache.put(roomId, Boolean.TRUE);
                    }
                }
                return resolved;
            } catch (Exception ignored) {
            }
        }

        for (String roomId : missRoomIds) {
            try {
                TelemetryResponse tel = telemetryService.getPublicLatestByRoomId(roomId);
                if (tel != null) {
                    resolved.put(roomId, tel);
                } else {
                    emptyRoomNegativeCache.put(roomId, Boolean.TRUE);
                }
            } catch (Exception ignored) {
            }
        }
        return resolved;
    }

    private TelemetryResponse toTelemetryResponse(TelemetryRecord record) {
        return TelemetryResponse.builder()
                .id(record.getId())
                .timestamp(record.getTimestamp())
                .metadata(record.getMetadata())
                .acoustics(record.getAcoustics())
                .airQuality(record.getAirQuality())
                .environment(record.getEnvironment())
                .comfortScore(record.getComfortScore())
                .wifiRssi(record.getWifiRssi())
                .build();
    }

    private PublicRoomStatusResponse toPublicStatus(Room room) {
        TelemetryResponse tel = latestTelemetryCache != null
                ? latestTelemetryCache.getRoomTelemetry(room.getId()).orElse(null)
                : null;
        if (tel == null && emptyRoomNegativeCache.getIfPresent(room.getId()) == null) {
            try {
                tel = telemetryService.getPublicLatestByRoomId(room.getId());
                if (tel == null) {
                    emptyRoomNegativeCache.put(room.getId(), Boolean.TRUE);
                }
            } catch (Exception ignored) {
            }
        }
        return toPublicStatus(room, tel);
    }

    private PublicRoomStatusResponse toPublicStatus(Room room, TelemetryResponse tel) {
        Boolean stale = null;
        if (tel != null && tel.getTimestamp() != null) {
            stale = Duration.between(tel.getTimestamp(), clock.instant()).compareTo(PUBLIC_TELEMETRY_STALE_WINDOW) > 0;
        }
        List<com.example.AIoTLibTQB.document.Point2D> columns = (room.getStructuralColumns() != null && !room.getStructuralColumns().isEmpty())
                ? room.getStructuralColumns()
                : TqbPresetColumnsRegistry.getColumnsForRoomCode(room.getCode());
        return PublicRoomStatusResponse.builder()
                .id(room.getId())
                .code(room.getCode())
                .name(room.getName())
                .floor(room.getFloor())
                .capacity(room.getCapacity())
                .type(room.getType() != null ? room.getType() : RoomType.STUDY_ROOM)
                .boundaryPolygon(room.getBoundaryPolygon())
                .structuralColumns(columns)
                .timestamp(tel != null ? tel.getTimestamp() : null)
                .acoustics(tel != null ? tel.getAcoustics() : null)
                .airQuality(tel != null ? tel.getAirQuality() : null)
                .environment(tel != null ? tel.getEnvironment() : null)
                .comfortScore(tel != null ? tel.getComfortScore() : null)
                .stale(stale)
                .build();
    }
}
