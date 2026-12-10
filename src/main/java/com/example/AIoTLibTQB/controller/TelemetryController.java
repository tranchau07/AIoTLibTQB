package com.example.AIoTLibTQB.controller;

import com.example.AIoTLibTQB.document.Device;
import com.example.AIoTLibTQB.document.Room;
import com.example.AIoTLibTQB.document.RoomThresholdConfig;
import com.example.AIoTLibTQB.dto.response.ApiResponse;
import com.example.AIoTLibTQB.dto.response.TelemetryBucketResponse;
import com.example.AIoTLibTQB.dto.response.TelemetryResponse;
import com.example.AIoTLibTQB.dto.response.TelemetrySummaryResponse;
import com.example.AIoTLibTQB.enums.RoomType;
import com.example.AIoTLibTQB.repository.DeviceRepository;
import com.example.AIoTLibTQB.repository.RoomRepository;
import com.example.AIoTLibTQB.service.LatestTelemetryCache;
import com.example.AIoTLibTQB.service.TelemetryService;
import com.example.AIoTLibTQB.service.ZoneAccessService;
import lombok.AccessLevel;
import lombok.RequiredArgsConstructor;
import lombok.experimental.FieldDefaults;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

@RestController
@RequestMapping("/api/v1/telemetry")
@RequiredArgsConstructor
@FieldDefaults(level = AccessLevel.PRIVATE, makeFinal = true)
public class TelemetryController {

    TelemetryService telemetryService;

    @Autowired(required = false)
    @lombok.experimental.NonFinal
    LatestTelemetryCache latestTelemetryCache;

    @Autowired(required = false)
    @lombok.experimental.NonFinal
    RoomRepository roomRepository;

    @Autowired(required = false)
    @lombok.experimental.NonFinal
    ZoneAccessService zoneAccessService;

    @Autowired(required = false)
    @lombok.experimental.NonFinal
    DeviceRepository deviceRepository;

    public void setLatestTelemetryCache(LatestTelemetryCache latestTelemetryCache) {
        this.latestTelemetryCache = latestTelemetryCache;
    }

    public void setRoomRepository(RoomRepository roomRepository) {
        this.roomRepository = roomRepository;
    }

    public void setZoneAccessService(ZoneAccessService zoneAccessService) {
        this.zoneAccessService = zoneAccessService;
    }

    public void setDeviceRepository(DeviceRepository deviceRepository) {
        this.deviceRepository = deviceRepository;
    }

    @PreAuthorize("hasAuthority('READ_SENSOR_DATA')")
    @GetMapping("/device/{deviceId}/latest")
    public ApiResponse<TelemetryResponse> getLatestByDeviceId(@PathVariable String deviceId) {
        return ApiResponse.<TelemetryResponse>builder()
                .result(telemetryService.getLatestByDeviceId(deviceId))
                .build();
    }

    @PreAuthorize("hasAuthority('READ_SENSOR_DATA')")
    @GetMapping("/room/{roomId}/latest")
    public ApiResponse<TelemetryResponse> getLatestByRoomId(@PathVariable String roomId) {
        return ApiResponse.<TelemetryResponse>builder()
                .result(telemetryService.getLatestByRoomId(roomId))
                .build();
    }

    @PreAuthorize("hasAuthority('READ_SENSOR_DATA')")
    @GetMapping("/rooms/latest")
    public ApiResponse<Map<String, TelemetryResponse>> getLatestByRooms(
            @RequestParam(required = false) List<String> roomIds) {
        Map<String, TelemetryResponse> cachedAll = (latestTelemetryCache != null)
                ? latestTelemetryCache.getAllRoomLatest()
                : Collections.emptyMap();

        Set<String> candidateIds = new HashSet<>();
        if (roomIds != null && !roomIds.isEmpty()) {
            for (String raw : roomIds) {
                if (raw == null || raw.isBlank()) continue;
                for (String token : raw.split(",")) {
                    String trimmed = token.trim();
                    if (!trimmed.isEmpty()) {
                        candidateIds.add(trimmed);
                    }
                }
            }
        } else {
            if (cachedAll != null) {
                candidateIds.addAll(cachedAll.keySet());
            }
            if (roomRepository != null) {
                for (Room r : roomRepository.findAll()) {
                    if (r != null && r.getId() != null) {
                        candidateIds.add(r.getId());
                    }
                }
            }
        }

        if (candidateIds.isEmpty()) {
            return ApiResponse.<Map<String, TelemetryResponse>>builder()
                    .result(Collections.emptyMap())
                    .build();
        }

        ZoneAccessService.ZoneScope scope = zoneAccessService != null ? zoneAccessService.currentScope() : null;
        Map<String, Room> roomMap = new HashMap<>();
        if (roomRepository != null) {
            Iterable<Room> fetchedRooms = roomRepository.findAllById(candidateIds);
            if (fetchedRooms != null) {
                for (Room r : fetchedRooms) {
                    if (r != null && r.getId() != null) {
                        roomMap.put(r.getId(), r);
                    }
                }
            }
        }
        Map<String, Set<String>> roomDeviceZones = null;
        if (scope != null && !scope.fullAccess() && deviceRepository != null) {
            boolean needsDeviceZoneLookup = roomMap.values().stream()
                    .anyMatch(r -> r != null && (r.getZoneId() == null || r.getZoneId().isBlank()));
            if (needsDeviceZoneLookup) {
                roomDeviceZones = new HashMap<>();
                List<Device> devices = deviceRepository.findAll();
                if (devices != null) {
                    for (Device d : devices) {
                        if (d != null && d.getRoomId() != null && d.getZoneId() != null && !d.getZoneId().isBlank()) {
                            roomDeviceZones.computeIfAbsent(d.getRoomId(), k -> new HashSet<>()).add(d.getZoneId().trim());
                        }
                    }
                }
            }
        }

        Set<String> allowedIds = new HashSet<>();
        for (String roomId : candidateIds) {
            if (scope != null && !scope.fullAccess()) {
                Room room = roomMap.get(roomId);
                boolean allowed = room != null && (roomDeviceZones != null
                        ? zoneAccessService.canAccessRoom(scope, room, roomDeviceZones)
                        : zoneAccessService.canAccessRoom(room));
                if (!allowed) {
                    continue;
                }
            }
            allowedIds.add(roomId);
        }

        Map<String, TelemetryResponse> response = new HashMap<>();
        List<String> missingIds = new java.util.ArrayList<>();
        for (String roomId : allowedIds) {
            TelemetryResponse hit = cachedAll != null ? cachedAll.get(roomId) : null;
            if (hit != null) {
                response.put(roomId, hit);
            } else {
                missingIds.add(roomId);
            }
        }
        if (!missingIds.isEmpty()) {
            Map<String, TelemetryResponse> fromDb = telemetryService.getLatestByRoomIds(missingIds);
            if (fromDb != null) {
                for (Map.Entry<String, TelemetryResponse> e : fromDb.entrySet()) {
                    if (e.getKey() != null && e.getValue() != null) {
                        response.put(e.getKey(), e.getValue());
                    }
                }
            }
        }

        return ApiResponse.<Map<String, TelemetryResponse>>builder()
                .result(response)
                .build();
    }

    @PreAuthorize("hasAuthority('READ_SENSOR_DETAIL')")
    @GetMapping("/device/{deviceId}")
    public ApiResponse<List<TelemetryResponse>> getHistoryByDeviceId(
            @PathVariable String deviceId,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) Instant start,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) Instant end) {
        TelemetryService.HistorySlice slice = telemetryService.getHistoryByDeviceIdWithMeta(deviceId, start, end);
        applyTruncationHeaders(slice);
        return ApiResponse.<List<TelemetryResponse>>builder()
                .result(slice.records())
                .build();
    }

    @PreAuthorize("hasAuthority('READ_SENSOR_DETAIL')")
    @GetMapping("/room/{roomId}")
    public ApiResponse<List<TelemetryResponse>> getHistoryByRoomId(
            @PathVariable String roomId,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) Instant start,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) Instant end) {
        TelemetryService.HistorySlice slice = telemetryService.getHistoryByRoomIdWithMeta(roomId, start, end);
        applyTruncationHeaders(slice);
        return ApiResponse.<List<TelemetryResponse>>builder()
                .result(slice.records())
                .build();
    }

    private void applyTruncationHeaders(TelemetryService.HistorySlice slice) {
        if (slice == null) {
            return;
        }
        var attrs = org.springframework.web.context.request.RequestContextHolder.getRequestAttributes();
        if (attrs instanceof org.springframework.web.context.request.ServletRequestAttributes servletAttrs) {
            var response = servletAttrs.getResponse();
            if (response != null) {
                response.setHeader("X-Data-Truncated", String.valueOf(slice.truncated()));
                response.setHeader("X-Data-Limit", String.valueOf(TelemetryService.MAX_HISTORY_RECORDS));
            }
        }
    }

    @PreAuthorize("hasAuthority('READ_SENSOR_DATA')")
    @GetMapping("/room/{roomId}/buckets")
    public ApiResponse<TelemetryBucketResponse> getBucketsByRoomId(
            @PathVariable String roomId,
            @RequestParam(defaultValue = "1h") String interval,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) Instant start,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) Instant end) {
        return ApiResponse.<TelemetryBucketResponse>builder()
                .result(telemetryService.getBucketsByRoomId(roomId, interval, start, end))
                .build();
    }

    @PreAuthorize("hasAuthority('READ_SENSOR_DATA')")
    @GetMapping("/overview/summary")
    public ApiResponse<TelemetrySummaryResponse> getOverviewSummary() {
        Map<String, TelemetryResponse> allLatest = (latestTelemetryCache != null)
                ? latestTelemetryCache.getAllRoomLatest()
                : Collections.emptyMap();
        if (allLatest == null) {
            allLatest = Collections.emptyMap();
        }

        ZoneAccessService.ZoneScope scope = zoneAccessService != null ? zoneAccessService.currentScope() : null;
        Map<String, Room> roomMap = new HashMap<>();
        List<Room> allDbRooms = Collections.emptyList();
        if (roomRepository != null) {
            List<Room> fetchedAll = roomRepository.findAll();
            if (fetchedAll != null && !fetchedAll.isEmpty()) {
                allDbRooms = fetchedAll;
                for (Room r : fetchedAll) {
                    if (r != null && r.getId() != null) {
                        roomMap.put(r.getId(), r);
                    }
                }
            } else if (!allLatest.isEmpty()) {
                Iterable<Room> fetchedRooms = roomRepository.findAllById(allLatest.keySet());
                if (fetchedRooms != null) {
                    for (Room r : fetchedRooms) {
                        if (r != null && r.getId() != null) {
                            roomMap.put(r.getId(), r);
                        }
                    }
                }
            }
        }

        Map<String, Set<String>> roomDeviceZones = null;
        if (scope != null && !scope.fullAccess() && deviceRepository != null) {
            boolean needsDeviceZoneLookup = roomMap.values().stream()
                    .anyMatch(r -> r != null && (r.getZoneId() == null || r.getZoneId().isBlank()));
            if (needsDeviceZoneLookup) {
                roomDeviceZones = new HashMap<>();
                List<Device> devices = deviceRepository.findAll();
                if (devices != null) {
                    for (Device d : devices) {
                        if (d != null && d.getRoomId() != null && d.getZoneId() != null && !d.getZoneId().isBlank()) {
                            roomDeviceZones.computeIfAbsent(d.getRoomId(), k -> new HashSet<>()).add(d.getZoneId().trim());
                        }
                    }
                }
            }
        }

        int scopedDbRoomCount = 0;
        for (Room r : allDbRooms) {
            if (r == null) {
                continue;
            }
            if (scope != null && !scope.fullAccess()) {
                boolean allowed = roomDeviceZones != null
                        ? zoneAccessService.canAccessRoom(scope, r, roomDeviceZones)
                        : zoneAccessService.canAccessRoom(r);
                if (!allowed) {
                    continue;
                }
            }
            scopedDbRoomCount++;
        }

        if (allLatest.isEmpty()) {
            return ApiResponse.<TelemetrySummaryResponse>builder()
                    .result(TelemetrySummaryResponse.builder()
                            .totalRooms(scopedDbRoomCount)
                            .optimalRoomsCount(0)
                            .averageComfortScore(0.0)
                            .overallGrade("N/A")
                            .bestRoom(null)
                            .attentionRoom(null)
                            .worstRoom(null)
                            .build())
                    .build();
        }

        int liveRoomsInScope = 0;
        int optimalCount = 0;
        double sumScore = 0.0;
        int scoreCount = 0;

        Map.Entry<String, TelemetryResponse> bestEntry = null;
        Room bestRoomEntity = null;
        Map.Entry<String, TelemetryResponse> worstEntry = null;
        Room worstRoomEntity = null;
        Map.Entry<String, TelemetryResponse> attentionEntry = null;
        Room attentionRoomEntity = null;
        double maxScore = -1.0;
        double minScore = Double.MAX_VALUE;
        double minAttentionScore = Double.MAX_VALUE;

        for (Map.Entry<String, TelemetryResponse> entry : allLatest.entrySet()) {
            String roomId = entry.getKey();
            Room room = roomId != null ? roomMap.get(roomId) : null;
            if (room == null && roomRepository != null && roomId != null && roomMap.isEmpty()) {
                room = roomRepository.findById(roomId).orElse(null);
            }
            if (scope != null && !scope.fullAccess()) {
                boolean allowed = false;
                if (room != null) {
                    allowed = roomDeviceZones != null
                            ? zoneAccessService.canAccessRoom(scope, room, roomDeviceZones)
                            : zoneAccessService.canAccessRoom(room);
                }
                if (!allowed) {
                    continue;
                }
            }

            liveRoomsInScope++;
            TelemetryResponse t = entry.getValue();
            Double score = (t != null && t.getComfortScore() != null) ? t.getComfortScore().getOverall() : null;
            double targetScore = (room != null && room.getTargetComfortScore() != null)
                    ? room.getTargetComfortScore()
                    : 75.0;

            if (score != null) {
                sumScore += score;
                scoreCount++;
                if (score >= targetScore) {
                    optimalCount++;
                } else if (score < minAttentionScore) {
                    minAttentionScore = score;
                    attentionEntry = entry;
                    attentionRoomEntity = room;
                }
                if (score > maxScore) {
                    maxScore = score;
                    bestEntry = entry;
                    bestRoomEntity = room;
                }
                if (score < minScore) {
                    minScore = score;
                    worstEntry = entry;
                    worstRoomEntity = room;
                }
            }
        }

        int totalRooms = scopedDbRoomCount > 0 ? Math.max(scopedDbRoomCount, liveRoomsInScope) : liveRoomsInScope;
        if (totalRooms == 0) {
            return ApiResponse.<TelemetrySummaryResponse>builder()
                    .result(TelemetrySummaryResponse.builder()
                            .totalRooms(0)
                            .optimalRoomsCount(0)
                            .averageComfortScore(0.0)
                            .overallGrade("N/A")
                            .bestRoom(null)
                            .attentionRoom(null)
                            .worstRoom(null)
                            .build())
                    .build();
        }

        Double avgScore = (scoreCount > 0)
                ? BigDecimal.valueOf(sumScore / scoreCount).setScale(2, RoundingMode.HALF_UP).doubleValue()
                : 0.0;

        String overallGrade = scoreCount > 0 ? determineOverallGrade(avgScore) : "N/A";

        TelemetrySummaryResponse.RoomSummaryInfo bestRoomInfo = (bestEntry != null)
                ? toRoomSummaryInfo(bestEntry.getKey(), bestEntry.getValue(), bestRoomEntity)
                : null;
        TelemetrySummaryResponse.RoomSummaryInfo worstRoomInfo = (worstEntry != null)
                ? toRoomSummaryInfo(worstEntry.getKey(), worstEntry.getValue(), worstRoomEntity)
                : null;
        TelemetrySummaryResponse.RoomSummaryInfo attentionRoomInfo = (attentionEntry != null)
                ? toRoomSummaryInfo(attentionEntry.getKey(), attentionEntry.getValue(), attentionRoomEntity)
                : null;

        return ApiResponse.<TelemetrySummaryResponse>builder()
                .result(TelemetrySummaryResponse.builder()
                        .totalRooms(totalRooms)
                        .optimalRoomsCount(optimalCount)
                        .averageComfortScore(avgScore)
                        .overallGrade(overallGrade)
                        .bestRoom(bestRoomInfo)
                        .attentionRoom(attentionRoomInfo)
                        .worstRoom(worstRoomInfo)
                        .build())
                .build();
    }

    private String determineOverallGrade(Double score) {
        if (score == null) return "N/A";
        if (score >= 90.0) return "Platinum";
        if (score >= 75.0) return "Gold";
        if (score >= 60.0) return "Silver";
        if (score >= 45.0) return "Bronze";
        return "Poor";
    }

    private TelemetrySummaryResponse.RoomSummaryInfo toRoomSummaryInfo(String roomId, TelemetryResponse t, Room room) {
        String resolvedRoomName = room != null && room.getName() != null
                ? room.getName()
                : ((roomRepository != null && roomId != null)
                        ? roomRepository.findById(roomId).map(Room::getName).orElse(roomId)
                        : roomId);

        if (t == null) {
            return TelemetrySummaryResponse.RoomSummaryInfo.builder()
                    .roomId(roomId)
                    .roomName(resolvedRoomName)
                    .build();
        }

        Double score = (t.getComfortScore() != null) ? t.getComfortScore().getOverall() : null;
        String grade = (t.getComfortScore() != null) ? t.getComfortScore().getGrade() : null;
        Double temp = (t.getEnvironment() != null) ? t.getEnvironment().getTemperature() : null;
        Double hum = (t.getEnvironment() != null) ? t.getEnvironment().getHumidity() : null;
        Double noise = (t.getAcoustics() != null) ? t.getAcoustics().getNoiseAvg() : null;
        Double pm25 = (t.getAirQuality() != null) ? t.getAirQuality().getPm2_5() : null;

        double targetScore = (room != null && room.getTargetComfortScore() != null)
                ? room.getTargetComfortScore()
                : 75.0;
        RoomThresholdConfig cfg = null;
        if (room != null) {
            RoomType rType = room.getType() != null ? room.getType() : RoomType.STUDY_ROOM;
            cfg = room.getThresholds() != null
                    ? room.getThresholds().mergeWithDefaults(rType)
                    : RoomThresholdConfig.defaultFor(rType);
        }
        double noiseMax = (cfg != null && cfg.getNoiseAvgMax() != null) ? cfg.getNoiseAvgMax() : 65.0;
        double pm25Max = (cfg != null && cfg.getPm25Max() != null) ? cfg.getPm25Max() : 50.0;
        double tempMin = (cfg != null && cfg.getTempMin() != null) ? cfg.getTempMin() : 18.0;
        double tempMax = (cfg != null && cfg.getTempMax() != null) ? cfg.getTempMax() : 32.0;
        Double humMin = cfg != null ? cfg.getHumidityMin() : null;
        Double humMax = cfg != null ? cfg.getHumidityMax() : null;
        boolean isBookStorage = room != null && room.getType() == RoomType.BOOK_STORAGE;

        String bottleneckReason = null;
        if (score != null && score < targetScore) {
            if (noise != null && noise > noiseMax) {
                bottleneckReason = String.format("Average noise level (%.1f dBA) exceeded threshold (%.1f dBA)", noise, noiseMax);
            } else if (pm25 != null && pm25 > pm25Max) {
                bottleneckReason = String.format("PM2.5 fine dust (%.1f µg/m³) exceeded threshold (%.1f µg/m³)", pm25, pm25Max);
            } else if (isBookStorage && hum != null && ((humMin != null && hum < humMin) || (humMax != null && hum > humMax))) {
                bottleneckReason = String.format("Humidity (%.1f %%RH) out of storage range (%.0f-%.0f %%RH)", hum, humMin, humMax);
            } else if (temp != null && (temp < tempMin || temp > tempMax)) {
                bottleneckReason = String.format("Temperature (%.1f °C) out of optimal range (%.0f-%.0f °C)", temp, tempMin, tempMax);
            } else {
                bottleneckReason = "Sub-optimal comfort index";
            }
        }

        return TelemetrySummaryResponse.RoomSummaryInfo.builder()
                .roomId(roomId)
                .roomName(resolvedRoomName)
                .comfortScore(score)
                .grade(grade)
                .temperature(temp)
                .humidity(hum)
                .noiseAvg(noise)
                .pm25(pm25)
                .bottleneckReason(bottleneckReason)
                .build();
    }
}
