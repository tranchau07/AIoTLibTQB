package com.example.AIoTLibTQB.service;

import com.example.AIoTLibTQB.document.AcousticMetrics;
import com.example.AIoTLibTQB.document.AirQualityMetrics;
import com.example.AIoTLibTQB.document.ComfortScoreRecord;
import com.example.AIoTLibTQB.document.Device;
import com.example.AIoTLibTQB.document.EnvironmentMetrics;
import com.example.AIoTLibTQB.document.Room;
import com.example.AIoTLibTQB.document.TelemetryRecord;
import com.example.AIoTLibTQB.dto.response.TelemetryResponse;
import com.example.AIoTLibTQB.repository.DeviceRepository;
import com.example.AIoTLibTQB.repository.RoomRepository;
import com.example.AIoTLibTQB.repository.TelemetryRepository;
import jakarta.annotation.PostConstruct;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.Sort;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.aggregation.Aggregation;
import org.springframework.data.mongodb.core.aggregation.AggregationOptions;
import org.springframework.data.mongodb.core.aggregation.AggregationResults;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.locks.ReentrantLock;

@Slf4j
@Component
public class LatestTelemetryCacheImpl implements LatestTelemetryCache {

    private static final Duration ACTIVE_NODE_WINDOW = Duration.ofMinutes(5);

    private final TelemetryRepository telemetryRepository;
    private final RoomRepository roomRepository;
    private final DeviceRepository deviceRepository;
    private final ComfortScoreService comfortScoreService;
    private MongoTemplate mongoTemplate;
    private final Map<String, TelemetryResponse> cache = new ConcurrentHashMap<>();
    private final Map<String, Map<String, TelemetryResponse>> roomDeviceCache = new ConcurrentHashMap<>();
    private final Map<String, ReentrantLock> roomLocks = new ConcurrentHashMap<>();

    @Autowired(required = false)
    public void setMongoTemplate(MongoTemplate mongoTemplate) {
        this.mongoTemplate = mongoTemplate;
    }

    public LatestTelemetryCacheImpl() {
        this(null, null, null, null);
    }

    @Autowired
    public LatestTelemetryCacheImpl(
            @Autowired(required = false) TelemetryRepository telemetryRepository,
            @Autowired(required = false) RoomRepository roomRepository,
            @Autowired(required = false) DeviceRepository deviceRepository,
            @Autowired(required = false) ComfortScoreService comfortScoreService) {
        this.telemetryRepository = telemetryRepository;
        this.roomRepository = roomRepository;
        this.deviceRepository = deviceRepository;
        this.comfortScoreService = comfortScoreService;
    }

    @PostConstruct
    public void warmUpFromDatabase() {
        if (mongoTemplate != null && deviceRepository != null) {
            try {
                List<Device> allDevices = deviceRepository.findAll();
                Map<String, String> activeDeviceToRoom = new HashMap<>();
                if (allDevices != null) {
                    for (Device device : allDevices) {
                        if (device != null && device.isActive()
                                && !"OFFLINE".equalsIgnoreCase(device.getConnectionState())
                                && device.getId() != null
                                && device.getRoomId() != null && !device.getRoomId().isBlank()) {
                            activeDeviceToRoom.put(device.getId(), device.getRoomId());
                        }
                    }
                }
                if (!activeDeviceToRoom.isEmpty()) {
                    Instant since = Instant.now().minus(Duration.ofHours(24));
                    Aggregation aggregation = Aggregation.newAggregation(
                            Aggregation.match(Criteria.where("timestamp").gte(since)
                                    .and("metadata.deviceId").in(activeDeviceToRoom.keySet())),
                            Aggregation.sort(Sort.Direction.DESC, "timestamp"),
                            Aggregation.group("metadata.deviceId").first(Aggregation.ROOT).as("latest"),
                            Aggregation.replaceRoot("latest")
                    ).withOptions(AggregationOptions.builder()
                            .allowDiskUse(true)
                            .maxTime(Duration.ofSeconds(10))
                            .build());
                    AggregationResults<TelemetryRecord> results =
                            mongoTemplate.aggregate(aggregation, TelemetryRollupService.RAW_COLLECTION, TelemetryRecord.class);
                    if (results != null && results.getMappedResults() != null) {
                        for (TelemetryRecord rec : results.getMappedResults()) {
                            if (rec == null || rec.getMetadata() == null) {
                                continue;
                            }
                            String roomId = activeDeviceToRoom.getOrDefault(
                                    rec.getMetadata().getDeviceId(),
                                    rec.getMetadata().getRoomId());
                            if (roomId != null && !roomId.isBlank()) {
                                putRoomTelemetry(roomId, toResponse(rec));
                            }
                        }
                    }
                    if (!cache.isEmpty()) {
                        log.info("Warmed up LatestTelemetryCache with {} room(s) from MongoDB via batch aggregation", cache.size());
                    }
                }
                return;
            } catch (Exception e) {
                log.warn("Batch warm-up failed, falling back to legacy warm-up: {}", e.getMessage());
            }
        }
        if (telemetryRepository == null || roomRepository == null) {
            return;
        }
        try {
            List<Room> rooms = roomRepository.findAll();
            int warmed = 0;
            for (Room room : rooms) {
                if (room == null || room.getId() == null) {
                    continue;
                }
                boolean loadedFromDevices = false;
                if (deviceRepository != null) {
                    List<Device> devices = deviceRepository.findByRoomId(room.getId());
                    if (devices != null) {
                        for (Device device : devices) {
                            if (device != null && device.isActive()
                                    && !"OFFLINE".equalsIgnoreCase(device.getConnectionState())
                                    && device.getId() != null) {
                                Optional<TelemetryRecord> recOpt = telemetryRepository
                                        .findTopByMetadataDeviceIdOrderByTimestampDesc(device.getId());
                                if (recOpt != null && recOpt.isPresent()) {
                                    putRoomTelemetry(room.getId(), toResponse(recOpt.get()));
                                    loadedFromDevices = true;
                                }
                            }
                        }
                    }
                }
                if (!loadedFromDevices) {
                    Optional<TelemetryRecord> latestOpt = telemetryRepository
                            .findTopByMetadataRoomIdOrderByTimestampDesc(room.getId());
                    if (latestOpt != null && latestOpt.isPresent()) {
                        putRoomTelemetry(room.getId(), toResponse(latestOpt.get()));
                        loadedFromDevices = true;
                    }
                }
                if (loadedFromDevices) {
                    warmed++;
                }
            }
            if (warmed > 0) {
                log.info("Warmed up LatestTelemetryCache with {} room(s) from MongoDB", warmed);
            }
        } catch (Exception e) {
            log.error("Failed LatestTelemetryCache warm-up on startup: {}", e.getMessage(), e);
        }
    }

    @Override
    public void putRoomTelemetry(String roomId, TelemetryResponse telemetry) {
        if (roomId == null || roomId.isBlank() || telemetry == null) {
            return;
        }
        String deviceKey = (telemetry.getMetadata() != null
                && telemetry.getMetadata().getDeviceId() != null
                && !telemetry.getMetadata().getDeviceId().isBlank())
                ? telemetry.getMetadata().getDeviceId().trim()
                : "_default";

        Map<String, TelemetryResponse> perDevice = roomDeviceCache.computeIfAbsent(roomId, k -> new ConcurrentHashMap<>());
        ReentrantLock lock = roomLocks.computeIfAbsent(roomId, k -> new ReentrantLock());
        lock.lock();
        try {
            TelemetryResponse existingDev = perDevice.get(deviceKey);
            if (existingDev != null && existingDev.getTimestamp() != null && telemetry.getTimestamp() != null
                    && telemetry.getTimestamp().isBefore(existingDev.getTimestamp())) {
                return;
            }
            perDevice.put(deviceKey, telemetry);

            Instant maxTs = perDevice.values().stream()
                    .map(TelemetryResponse::getTimestamp)
                    .filter(ts -> ts != null)
                    .max(Comparator.naturalOrder())
                    .orElse(null);

            if (maxTs != null) {
                Instant cutoff = maxTs.minus(ACTIVE_NODE_WINDOW);
                perDevice.entrySet().removeIf(entry ->
                        entry.getValue().getTimestamp() != null && entry.getValue().getTimestamp().isBefore(cutoff));
            }

            List<TelemetryResponse> activeReadings = new ArrayList<>(perDevice.values());
            if (activeReadings.isEmpty()) {
                cache.put(roomId, telemetry);
                return;
            }
            if (activeReadings.size() == 1) {
                TelemetryResponse single = activeReadings.get(0);
                cache.compute(roomId, (k, existing) -> {
                    if (existing != null && existing.getTimestamp() != null && single.getTimestamp() != null
                            && single.getTimestamp().isBefore(existing.getTimestamp())) {
                        return existing;
                    }
                    return single;
                });
            } else {
                TelemetryResponse aggregated = aggregateReadings(roomId, activeReadings);
                cache.put(roomId, aggregated);
            }
        } finally {
            lock.unlock();
        }
        log.trace("Updated latest telemetry for roomId={}", roomId);
    }

    private TelemetryResponse aggregateReadings(String roomId, List<TelemetryResponse> readings) {
        TelemetryResponse newest = readings.stream()
                .max(Comparator.comparing(
                        TelemetryResponse::getTimestamp,
                        Comparator.nullsFirst(Comparator.naturalOrder())))
                .orElse(readings.get(0));

        List<Double> noiseAvgs = new ArrayList<>();
        List<Double> noisePeaks = new ArrayList<>();
        List<Double> temps = new ArrayList<>();
        List<Double> humidities = new ArrayList<>();
        List<Double> luxes = new ArrayList<>();
        List<Double> co2s = new ArrayList<>();
        List<Double> pm1s = new ArrayList<>();
        List<Double> pm25s = new ArrayList<>();
        List<Double> pm4s = new ArrayList<>();
        List<Double> pm10s = new ArrayList<>();
        List<Double> scores = new ArrayList<>();

        for (TelemetryResponse r : readings) {
            if (r.getAcoustics() != null) {
                if (r.getAcoustics().getNoiseAvg() != null) noiseAvgs.add(r.getAcoustics().getNoiseAvg());
                if (r.getAcoustics().getNoisePeak() != null) noisePeaks.add(r.getAcoustics().getNoisePeak());
            }
            if (r.getEnvironment() != null) {
                if (r.getEnvironment().getTemperature() != null) temps.add(r.getEnvironment().getTemperature());
                if (r.getEnvironment().getHumidity() != null) humidities.add(r.getEnvironment().getHumidity());
                if (r.getEnvironment().getLux() != null) luxes.add(r.getEnvironment().getLux());
                if (r.getEnvironment().getCo2() != null) co2s.add(r.getEnvironment().getCo2());
            }
            if (r.getAirQuality() != null) {
                if (r.getAirQuality().getPm1_0() != null) pm1s.add(r.getAirQuality().getPm1_0());
                if (r.getAirQuality().getPm2_5() != null) pm25s.add(r.getAirQuality().getPm2_5());
                if (r.getAirQuality().getPm4_0() != null) pm4s.add(r.getAirQuality().getPm4_0());
                if (r.getAirQuality().getPm10() != null) pm10s.add(r.getAirQuality().getPm10());
            }
            if (r.getComfortScore() != null && r.getComfortScore().getOverall() != null) {
                scores.add(r.getComfortScore().getOverall());
            }
        }

        AcousticMetrics acoustics = (noiseAvgs.isEmpty() && noisePeaks.isEmpty())
                ? null
                : AcousticMetrics.builder()
                        .noiseAvg(avg(noiseAvgs))
                        .noisePeak(max(noisePeaks))
                        .build();
        EnvironmentMetrics environment = (temps.isEmpty() && humidities.isEmpty() && luxes.isEmpty() && co2s.isEmpty())
                ? null
                : EnvironmentMetrics.builder()
                        .temperature(avg(temps))
                        .humidity(avg(humidities))
                        .lux(avg(luxes))
                        .co2(avg(co2s))
                        .build();
        AirQualityMetrics airQuality = (pm1s.isEmpty() && pm25s.isEmpty() && pm4s.isEmpty() && pm10s.isEmpty())
                ? null
                : AirQualityMetrics.builder()
                        .pm1_0(avg(pm1s))
                        .pm2_5(avg(pm25s))
                        .pm4_0(avg(pm4s))
                        .pm10(avg(pm10s))
                        .build();

        ComfortScoreRecord comfortScore = newest.getComfortScore();
        if (comfortScoreService != null) {
            TelemetrySanitizerService.SanitizedMetrics syntheticMetrics =
                    new TelemetrySanitizerService.SanitizedMetrics(acoustics, airQuality, environment);
            comfortScore = comfortScoreService.calculateForRoom(syntheticMetrics, roomId);
        } else if (!scores.isEmpty()) {
            double overall = avg(scores);
            comfortScore = ComfortScoreRecord.builder()
                    .overall(overall)
                    .grade(gradeForScore(overall))
                    .build();
        }

        return TelemetryResponse.builder()
                .id(newest.getId())
                .timestamp(newest.getTimestamp())
                .metadata(newest.getMetadata())
                .acoustics(acoustics)
                .airQuality(airQuality)
                .environment(environment)
                .comfortScore(comfortScore)
                .wifiRssi(newest.getWifiRssi())
                .build();
    }

    private static Double avg(List<Double> values) {
        if (values == null || values.isEmpty()) {
            return null;
        }
        double sum = 0.0;
        for (Double v : values) {
            sum += v;
        }
        return BigDecimal.valueOf(sum / values.size()).setScale(2, RoundingMode.HALF_UP).doubleValue();
    }

    private static Double max(List<Double> values) {
        if (values == null || values.isEmpty()) {
            return null;
        }
        double m = Double.NEGATIVE_INFINITY;
        for (Double v : values) {
            if (v > m) {
                m = v;
            }
        }
        return m;
    }

    private static String gradeForScore(double score) {
        if (score >= 90.0) return "Platinum";
        if (score >= 75.0) return "Gold";
        if (score >= 60.0) return "Silver";
        if (score >= 45.0) return "Bronze";
        return "Poor";
    }

    private static TelemetryResponse toResponse(TelemetryRecord record) {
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

    @Override
    public Optional<TelemetryResponse> getRoomTelemetry(String roomId) {
        if (roomId == null || roomId.isBlank()) {
            return Optional.empty();
        }
        return Optional.ofNullable(cache.get(roomId));
    }

    @Override
    public Map<String, TelemetryResponse> getAllRoomLatest() {
        return Collections.unmodifiableMap(new ConcurrentHashMap<>(cache));
    }

    @Override
    public void removeRoomTelemetry(String roomId) {
        if (roomId != null) {
            ReentrantLock lock = roomLocks.computeIfAbsent(roomId, k -> new ReentrantLock());
            lock.lock();
            try {
                cache.remove(roomId);
                roomDeviceCache.remove(roomId);
            } finally {
                lock.unlock();
            }
            log.trace("Removed latest telemetry for roomId={}", roomId);
        }
    }

    @Override
    public void removeDeviceTelemetry(String roomId, String deviceId) {
        if (roomId == null || roomId.isBlank() || deviceId == null || deviceId.isBlank()) {
            return;
        }
        ReentrantLock lock = roomLocks.computeIfAbsent(roomId, k -> new ReentrantLock());
        lock.lock();
        try {
            Map<String, TelemetryResponse> perDevice = roomDeviceCache.get(roomId);
            if (perDevice == null || perDevice.remove(deviceId.trim()) == null) {
                return;
            }
            if (perDevice.isEmpty()) {
                roomDeviceCache.remove(roomId);
                cache.remove(roomId);
                return;
            }
            List<TelemetryResponse> remaining = new ArrayList<>(perDevice.values());
            if (remaining.size() == 1) {
                cache.put(roomId, remaining.get(0));
            } else {
                cache.put(roomId, aggregateReadings(roomId, remaining));
            }
        } finally {
            lock.unlock();
        }
    }

    public void clear() {
        cache.clear();
        roomDeviceCache.clear();
        roomLocks.clear();
    }
}
