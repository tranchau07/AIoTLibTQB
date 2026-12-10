package com.example.AIoTLibTQB.service;

import com.example.AIoTLibTQB.document.Device;
import com.example.AIoTLibTQB.document.TelemetryDailyRecord;
import com.example.AIoTLibTQB.document.TelemetryHourlyRecord;
import com.example.AIoTLibTQB.document.TelemetryRecord;
import com.example.AIoTLibTQB.dto.response.BucketDataPoint;
import com.example.AIoTLibTQB.dto.response.TelemetryBucketResponse;
import com.example.AIoTLibTQB.dto.response.TelemetryResponse;
import com.example.AIoTLibTQB.enums.ErrorCode;
import com.example.AIoTLibTQB.exception.AppException;
import com.example.AIoTLibTQB.repository.DeviceRepository;
import com.example.AIoTLibTQB.repository.TelemetryRepository;
import com.example.AIoTLibTQB.repository.UserRepository;
import lombok.AccessLevel;
import lombok.experimental.FieldDefaults;
import lombok.extern.slf4j.Slf4j;
import org.bson.Document;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.aggregation.Aggregation;
import org.springframework.data.mongodb.core.aggregation.AggregationOperation;
import org.springframework.data.mongodb.core.aggregation.AggregationOptions;
import org.springframework.data.mongodb.core.aggregation.AggregationResults;
import org.springframework.data.mongodb.core.aggregation.MatchOperation;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.Date;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

@Slf4j
@Service
@FieldDefaults(level = AccessLevel.PRIVATE, makeFinal = true)
public class TelemetryService {

    TelemetryRepository telemetryRepository;
    DeviceRepository deviceRepository;
    UserRepository userRepository;
    MongoTemplate mongoTemplate;
    ZoneAccessService zoneAccessService;

    public TelemetryService(
            TelemetryRepository telemetryRepository,
            DeviceRepository deviceRepository,
            UserRepository userRepository,
            MongoTemplate mongoTemplate) {
        this(telemetryRepository, deviceRepository, userRepository, mongoTemplate, null);
    }

    @Autowired
    public TelemetryService(
            TelemetryRepository telemetryRepository,
            DeviceRepository deviceRepository,
            UserRepository userRepository,
            MongoTemplate mongoTemplate,
            @Autowired(required = false) ZoneAccessService zoneAccessService) {
        this.telemetryRepository = telemetryRepository;
        this.deviceRepository = deviceRepository;
        this.userRepository = userRepository;
        this.mongoTemplate = mongoTemplate;
        this.zoneAccessService = zoneAccessService;
    }

    private static final Duration MAX_HISTORY_WINDOW = Duration.ofHours(24);
    public static final int MAX_HISTORY_RECORDS = 2000;
    private static final Duration RAW_RETENTION_WINDOW = Duration.ofDays(90);
    private static final Duration AGGREGATION_MAX_TIME = Duration.ofSeconds(10);
    private static final Duration HOURLY_ROLLUP_ROUTING_THRESHOLD = Duration.ofDays(7);
    private static final Duration HOURLY_LIVE_TAIL_WINDOW = Duration.ofHours(2);
    private static final Duration DAILY_LIVE_TAIL_WINDOW = Duration.ofDays(2);

    public record HistorySlice(List<TelemetryResponse> records, boolean truncated) {}

    @PreAuthorize("hasAuthority('READ_SENSOR_DATA')")
    public TelemetryResponse getLatestByDeviceId(String deviceId) {
        Device device = deviceRepository != null ? deviceRepository.findById(deviceId).orElse(null) : null;
        resolveZoneAccess().assertDevice(device);
        return telemetryRepository.findTopByMetadataDeviceIdOrderByTimestampDesc(deviceId)
                .map(this::toResponse)
                .orElse(null);
    }

    @PreAuthorize("hasAuthority('READ_SENSOR_DATA')")
    public TelemetryResponse getLatestByRoomId(String roomId) {
        resolveZoneAccess().assertRoom(roomId);
        return telemetryRepository.findTopByMetadataRoomIdOrderByTimestampDesc(roomId)
                .map(this::toResponse)
                .orElse(null);
    }

    @PreAuthorize("hasAuthority('READ_SENSOR_DATA')")
    public Map<String, TelemetryResponse> getLatestByRoomIds(java.util.Collection<String> roomIds) {
        Map<String, TelemetryResponse> result = new LinkedHashMap<>();
        if (roomIds == null || roomIds.isEmpty()) {
            return result;
        }
        List<String> distinctIds = roomIds.stream()
                .filter(id -> id != null && !id.isBlank())
                .distinct()
                .collect(Collectors.toList());
        if (distinctIds.isEmpty()) {
            return result;
        }
        if (mongoTemplate != null) {
            Aggregation agg = Aggregation.newAggregation(
                    Aggregation.match(Criteria.where("metadata.roomId").in(distinctIds)),
                    Aggregation.sort(Sort.Direction.DESC, "timestamp"),
                    Aggregation.group("metadata.roomId").first(Aggregation.ROOT).as("latestDoc"),
                    Aggregation.replaceRoot("latestDoc")
            ).withOptions(AggregationOptions.builder()
                    .allowDiskUse(true)
                    .maxTime(AGGREGATION_MAX_TIME)
                    .build());
            AggregationResults<TelemetryRecord> aggResults = mongoTemplate.aggregate(
                    agg, "telemetry_records", TelemetryRecord.class);
            if (aggResults != null && aggResults.getMappedResults() != null) {
                for (TelemetryRecord rec : aggResults.getMappedResults()) {
                    if (rec != null && rec.getMetadata() != null && rec.getMetadata().getRoomId() != null) {
                        result.put(rec.getMetadata().getRoomId(), toResponse(rec));
                    }
                }
            }
            return result;
        }
        for (String roomId : distinctIds) {
            telemetryRepository.findTopByMetadataRoomIdOrderByTimestampDesc(roomId)
                    .map(this::toResponse)
                    .ifPresent(resp -> result.put(roomId, resp));
        }
        return result;
    }

    @PreAuthorize("permitAll()")
    public TelemetryResponse getPublicLatestByRoomId(String roomId) {
        return telemetryRepository.findTopByMetadataRoomIdOrderByTimestampDesc(roomId)
                .map(this::toResponse)
                .orElse(null);
    }

    @PreAuthorize("hasAuthority('READ_SENSOR_DETAIL')")
    public List<TelemetryResponse> getHistoryByDeviceId(String deviceId, Instant start, Instant end) {
        return getHistoryByDeviceIdWithMeta(deviceId, start, end).records();
    }

    @PreAuthorize("hasAuthority('READ_SENSOR_DETAIL')")
    public HistorySlice getHistoryByDeviceIdWithMeta(String deviceId, Instant start, Instant end) {
        Device device = deviceRepository != null ? deviceRepository.findById(deviceId).orElse(null) : null;
        resolveZoneAccess().assertDevice(device);
        if (start != null && end != null && start.isAfter(end)) {
            throw new AppException(ErrorCode.INVALID_TIME_RANGE);
        }
        Instant actualEnd = (end != null) ? end : Instant.now();
        Instant actualStart = (start != null) ? start : actualEnd.minus(1, ChronoUnit.HOURS);
        if (actualStart.isAfter(actualEnd) || Duration.between(actualStart, actualEnd).compareTo(MAX_HISTORY_WINDOW) > 0) {
            throw new AppException(ErrorCode.INVALID_TIME_RANGE);
        }

        List<TelemetryRecord> fetched = telemetryRepository.findByMetadataDeviceIdAndTimestampBetweenOrderByTimestampDesc(
                deviceId, actualStart, actualEnd, PageRequest.of(0, MAX_HISTORY_RECORDS + 1));
        boolean truncated = fetched.size() > MAX_HISTORY_RECORDS;
        List<TelemetryResponse> records = (truncated ? fetched.subList(0, MAX_HISTORY_RECORDS) : fetched)
                .stream()
                .map(this::toResponse)
                .collect(Collectors.toList());
        return new HistorySlice(records, truncated);
    }

    @PreAuthorize("hasAuthority('READ_SENSOR_DETAIL')")
    public List<TelemetryResponse> getHistoryByRoomId(String roomId, Instant start, Instant end) {
        return getHistoryByRoomIdWithMeta(roomId, start, end).records();
    }

    @PreAuthorize("hasAuthority('READ_SENSOR_DETAIL')")
    public HistorySlice getHistoryByRoomIdWithMeta(String roomId, Instant start, Instant end) {
        resolveZoneAccess().assertRoom(roomId);
        if (start != null && end != null && start.isAfter(end)) {
            throw new AppException(ErrorCode.INVALID_TIME_RANGE);
        }
        Instant actualEnd = (end != null) ? end : Instant.now();
        Instant actualStart = (start != null) ? start : actualEnd.minus(1, ChronoUnit.HOURS);
        if (actualStart.isAfter(actualEnd) || Duration.between(actualStart, actualEnd).compareTo(MAX_HISTORY_WINDOW) > 0) {
            throw new AppException(ErrorCode.INVALID_TIME_RANGE);
        }

        List<TelemetryRecord> fetched = telemetryRepository.findByMetadataRoomIdAndTimestampBetweenOrderByTimestampDesc(
                roomId, actualStart, actualEnd, PageRequest.of(0, MAX_HISTORY_RECORDS + 1));
        boolean truncated = fetched.size() > MAX_HISTORY_RECORDS;
        List<TelemetryResponse> records = (truncated ? fetched.subList(0, MAX_HISTORY_RECORDS) : fetched)
                .stream()
                .map(this::toResponse)
                .collect(Collectors.toList());
        return new HistorySlice(records, truncated);
    }

    public record IntervalConfig(String unit, int binSize, long intervalSeconds) {}

    public IntervalConfig resolveIntervalConfig(String interval) {
        if (interval == null || interval.isBlank()) {
            throw new AppException(ErrorCode.INVALID_INTERVAL);
        }
        String normalized = interval.trim().toLowerCase();
        return switch (normalized) {
            case "15m" -> new IntervalConfig("minute", 15, 900L);
            case "1h" -> new IntervalConfig("hour", 1, 3600L);
            case "1d" -> new IntervalConfig("day", 1, 86400L);
            default -> throw new AppException(ErrorCode.INVALID_INTERVAL);
        };
    }

    @PreAuthorize("hasAuthority('READ_SENSOR_DATA')")
    public TelemetryBucketResponse getBuckets(String roomId, String interval, Instant start, Instant end) {
        return getBucketsByRoomId(roomId, interval, start, end);
    }

    @PreAuthorize("hasAuthority('READ_SENSOR_DATA')")
    public TelemetryBucketResponse getBucketsByRoomId(String roomId, String interval, Instant start, Instant end) {
        if (start == null || end == null || !start.isBefore(end)) {
            throw new AppException(ErrorCode.INVALID_TIME_RANGE);
        }

        resolveZoneAccess().assertRoom(roomId);

        IntervalConfig config = resolveIntervalConfig(interval);

        long startBucketIndex = Math.floorDiv(start.getEpochSecond(), config.intervalSeconds());
        long endBucketIndex = Math.floorDiv(end.getEpochSecond(), config.intervalSeconds());
        boolean alignedEndBoundary = end.getEpochSecond() % config.intervalSeconds() == 0 && end.getNano() == 0;
        long alignedBucketCount = alignedEndBoundary
                ? Math.max(1L, endBucketIndex - startBucketIndex)
                : (endBucketIndex - startBucketIndex) + 1L;
        if (alignedBucketCount > 1000) {
            throw new AppException(ErrorCode.TOO_MANY_BUCKETS);
        }

        String normalizedInterval = interval.trim().toLowerCase();
        List<BucketDataPoint> points = queryBucketsHybrid(roomId, normalizedInterval, config, start, end);

        return TelemetryBucketResponse.builder()
                .roomId(roomId)
                .interval(normalizedInterval)
                .dataPoints(points)
                .build();
    }

    private List<BucketDataPoint> queryBucketsHybrid(
            String roomId,
            String normalizedInterval,
            IntervalConfig config,
            Instant start,
            Instant end) {
        Instant now = Instant.now();

        Instant rawRetentionCutoff = now.minus(RAW_RETENTION_WINDOW);

        if ("1d".equals(normalizedInterval)) {
            Instant alignedStart = start.truncatedTo(ChronoUnit.DAYS);
            List<BucketDataPoint> rollupPoints = queryDailyRollup(roomId, alignedStart, end);
            if (!rollupPoints.isEmpty()) {
                List<BucketDataPoint> combined = rollupPoints;
                Instant earliestRollup = rollupPoints.get(0).getBucketTime();
                if (earliestRollup != null && earliestRollup.isAfter(alignedStart)
                        && alignedStart.isAfter(rawRetentionCutoff)) {
                    List<BucketDataPoint> leadingRaw = queryRawBuckets(roomId, config, start, earliestRollup.minusMillis(1));
                    combined = mergeBucketPoints(leadingRaw, combined);
                }
                Instant latestRollup = rollupPoints.get(rollupPoints.size() - 1).getBucketTime();
                Instant tailBoundary = now.minus(DAILY_LIVE_TAIL_WINDOW).truncatedTo(ChronoUnit.DAYS);
                Instant effectiveTailStart = (latestRollup != null && latestRollup.plus(1, ChronoUnit.DAYS).isBefore(tailBoundary)
                        && latestRollup.isAfter(rawRetentionCutoff))
                        ? latestRollup.plus(1, ChronoUnit.DAYS)
                        : tailBoundary;
                if (end.isAfter(effectiveTailStart)) {
                    Instant tailStart = start.isAfter(effectiveTailStart) ? start : effectiveTailStart;
                    List<BucketDataPoint> tailPoints = queryRawBuckets(roomId, config, tailStart, end);
                    return mergeBucketPoints(combined, tailPoints);
                }
                return combined;
            }
        } else if ("1h".equals(normalizedInterval)
                && start.isBefore(now.minus(HOURLY_ROLLUP_ROUTING_THRESHOLD))) {
            Instant alignedStart = start.truncatedTo(ChronoUnit.HOURS);
            List<BucketDataPoint> rollupPoints = queryHourlyRollup(roomId, alignedStart, end);
            if (!rollupPoints.isEmpty()) {
                List<BucketDataPoint> combined = rollupPoints;
                Instant earliestRollup = rollupPoints.get(0).getBucketTime();
                if (earliestRollup != null && earliestRollup.isAfter(alignedStart)
                        && alignedStart.isAfter(rawRetentionCutoff)) {
                    List<BucketDataPoint> leadingRaw = queryRawBuckets(roomId, config, start, earliestRollup.minusMillis(1));
                    combined = mergeBucketPoints(leadingRaw, combined);
                }
                Instant latestRollup = rollupPoints.get(rollupPoints.size() - 1).getBucketTime();
                Instant tailBoundary = now.minus(HOURLY_LIVE_TAIL_WINDOW).truncatedTo(ChronoUnit.HOURS);
                Instant effectiveTailStart = (latestRollup != null && latestRollup.plus(1, ChronoUnit.HOURS).isBefore(tailBoundary)
                        && latestRollup.isAfter(rawRetentionCutoff))
                        ? latestRollup.plus(1, ChronoUnit.HOURS)
                        : tailBoundary;
                if (end.isAfter(effectiveTailStart)) {
                    Instant tailStart = start.isAfter(effectiveTailStart) ? start : effectiveTailStart;
                    List<BucketDataPoint> tailPoints = queryRawBuckets(roomId, config, tailStart, end);
                    return mergeBucketPoints(combined, tailPoints);
                }
                return combined;
            }
        }

        return queryRawBuckets(roomId, config, start, end);
    }

    private List<BucketDataPoint> queryRawBuckets(
            String roomId,
            IntervalConfig config,
            Instant start,
            Instant end) {
        Aggregation aggregation = buildBucketAggregation(roomId, config, start, end);
        AggregationResults<Document> results = mongoTemplate.aggregate(
                aggregation, TelemetryRollupService.RAW_COLLECTION, Document.class);
        if (results == null || results.getMappedResults() == null) {
            return List.of();
        }
        return results.getMappedResults().stream()
                .map(this::toBucketDataPoint)
                .collect(Collectors.toList());
    }

    private List<BucketDataPoint> queryHourlyRollup(String roomId, Instant start, Instant end) {
        Query query = Query.query(
                        Criteria.where("roomId").is(roomId)
                                .and("bucketTime").gte(start).lte(end))
                .with(Sort.by(Sort.Direction.ASC, "bucketTime"));
        List<TelemetryHourlyRecord> rows = mongoTemplate.find(query, TelemetryHourlyRecord.class);
        if (rows == null || rows.isEmpty()) {
            return List.of();
        }
        return rows.stream().map(this::fromHourlyRecord).collect(Collectors.toList());
    }

    private List<BucketDataPoint> queryDailyRollup(String roomId, Instant start, Instant end) {
        Query query = Query.query(
                        Criteria.where("roomId").is(roomId)
                                .and("bucketTime").gte(start).lte(end))
                .with(Sort.by(Sort.Direction.ASC, "bucketTime"));
        List<TelemetryDailyRecord> rows = mongoTemplate.find(query, TelemetryDailyRecord.class);
        if (rows == null || rows.isEmpty()) {
            return List.of();
        }
        return rows.stream().map(this::fromDailyRecord).collect(Collectors.toList());
    }

    private List<BucketDataPoint> mergeBucketPoints(
            List<BucketDataPoint> rollupPoints,
            List<BucketDataPoint> tailPoints) {
        Map<Instant, BucketDataPoint> merged = new LinkedHashMap<>();
        for (BucketDataPoint pt : rollupPoints) {
            if (pt != null && pt.getBucketTime() != null) {
                merged.put(pt.getBucketTime(), pt);
            }
        }
        for (BucketDataPoint pt : tailPoints) {
            if (pt != null && pt.getBucketTime() != null) {
                merged.put(pt.getBucketTime(), pt);
            }
        }
        List<BucketDataPoint> sorted = new ArrayList<>(merged.values());
        sorted.sort(Comparator.comparing(BucketDataPoint::getBucketTime));
        return sorted;
    }

    private BucketDataPoint fromHourlyRecord(TelemetryHourlyRecord rec) {
        return BucketDataPoint.builder()
                .bucketTime(rec.getBucketTime())
                .sampleCount(rec.getSampleCount() != null ? rec.getSampleCount() : 0L)
                .comfortScoreAvg(roundTo2Decimals(rec.getComfortScoreAvg()))
                .comfortScoreMin(roundTo2Decimals(rec.getComfortScoreMin()))
                .comfortScoreMax(roundTo2Decimals(rec.getComfortScoreMax()))
                .tempAvg(roundTo2Decimals(rec.getTempAvg()))
                .tempMin(roundTo2Decimals(rec.getTempMin()))
                .tempMax(roundTo2Decimals(rec.getTempMax()))
                .humidityAvg(roundTo2Decimals(rec.getHumidityAvg()))
                .humidityMin(roundTo2Decimals(rec.getHumidityMin()))
                .humidityMax(roundTo2Decimals(rec.getHumidityMax()))
                .noiseAvg(roundTo2Decimals(rec.getNoiseAvg()))
                .noiseMin(roundTo2Decimals(rec.getNoiseMin()))
                .noiseMax(roundTo2Decimals(rec.getNoiseMax()))
                .pm25Avg(roundTo2Decimals(rec.getPm25Avg()))
                .pm25Min(roundTo2Decimals(rec.getPm25Min()))
                .pm25Max(roundTo2Decimals(rec.getPm25Max()))
                .luxAvg(roundTo2Decimals(rec.getLuxAvg()))
                .luxMin(roundTo2Decimals(rec.getLuxMin()))
                .luxMax(roundTo2Decimals(rec.getLuxMax()))
                .co2Avg(roundTo2Decimals(rec.getCo2Avg()))
                .co2Min(roundTo2Decimals(rec.getCo2Min()))
                .co2Max(roundTo2Decimals(rec.getCo2Max()))
                .build();
    }

    private BucketDataPoint fromDailyRecord(TelemetryDailyRecord rec) {
        return BucketDataPoint.builder()
                .bucketTime(rec.getBucketTime())
                .sampleCount(rec.getSampleCount() != null ? rec.getSampleCount() : 0L)
                .comfortScoreAvg(roundTo2Decimals(rec.getComfortScoreAvg()))
                .comfortScoreMin(roundTo2Decimals(rec.getComfortScoreMin()))
                .comfortScoreMax(roundTo2Decimals(rec.getComfortScoreMax()))
                .tempAvg(roundTo2Decimals(rec.getTempAvg()))
                .tempMin(roundTo2Decimals(rec.getTempMin()))
                .tempMax(roundTo2Decimals(rec.getTempMax()))
                .humidityAvg(roundTo2Decimals(rec.getHumidityAvg()))
                .humidityMin(roundTo2Decimals(rec.getHumidityMin()))
                .humidityMax(roundTo2Decimals(rec.getHumidityMax()))
                .noiseAvg(roundTo2Decimals(rec.getNoiseAvg()))
                .noiseMin(roundTo2Decimals(rec.getNoiseMin()))
                .noiseMax(roundTo2Decimals(rec.getNoiseMax()))
                .pm25Avg(roundTo2Decimals(rec.getPm25Avg()))
                .pm25Min(roundTo2Decimals(rec.getPm25Min()))
                .pm25Max(roundTo2Decimals(rec.getPm25Max()))
                .luxAvg(roundTo2Decimals(rec.getLuxAvg()))
                .luxMin(roundTo2Decimals(rec.getLuxMin()))
                .luxMax(roundTo2Decimals(rec.getLuxMax()))
                .co2Avg(roundTo2Decimals(rec.getCo2Avg()))
                .co2Min(roundTo2Decimals(rec.getCo2Min()))
                .co2Max(roundTo2Decimals(rec.getCo2Max()))
                .build();
    }

    public Aggregation buildBucketAggregation(String roomId, IntervalConfig config, Instant start, Instant end) {
        MatchOperation matchStage = Aggregation.match(
                Criteria.where("metadata.roomId").is(roomId)
                        .and("timestamp").gte(start).lte(end)
        );

        Document dateTrunc = new Document("$dateTrunc",
                new Document("date", "$timestamp")
                        .append("unit", config.unit())
                        .append("binSize", config.binSize())
        );

        Document groupFields = new Document("_id", dateTrunc)
                .append("comfortScoreAvg", new Document("$avg", "$comfortScore.overall"))
                .append("comfortScoreMin", new Document("$min", "$comfortScore.overall"))
                .append("comfortScoreMax", new Document("$max", "$comfortScore.overall"))
                .append("tempAvg", new Document("$avg", "$environment.temperature"))
                .append("tempMin", new Document("$min", "$environment.temperature"))
                .append("tempMax", new Document("$max", "$environment.temperature"))
                .append("humidityAvg", new Document("$avg", "$environment.humidity"))
                .append("humidityMin", new Document("$min", "$environment.humidity"))
                .append("humidityMax", new Document("$max", "$environment.humidity"))
                .append("noiseAvg", new Document("$avg", "$acoustics.noiseAvg"))
                .append("noiseMin", new Document("$min", "$acoustics.noiseAvg"))
                .append("noiseMax", new Document("$max", "$acoustics.noiseAvg"))
                .append("pm25Avg", new Document("$avg", "$airQuality.pm2_5"))
                .append("pm25Min", new Document("$min", "$airQuality.pm2_5"))
                .append("pm25Max", new Document("$max", "$airQuality.pm2_5"))
                .append("luxAvg", new Document("$avg", "$environment.lux"))
                .append("luxMin", new Document("$min", "$environment.lux"))
                .append("luxMax", new Document("$max", "$environment.lux"))
                .append("co2Avg", new Document("$avg", "$environment.co2"))
                .append("co2Min", new Document("$min", "$environment.co2"))
                .append("co2Max", new Document("$max", "$environment.co2"))
                .append("sampleCount", new Document("$sum", 1));

        AggregationOperation groupStage = context -> new Document("$group", groupFields);
        AggregationOperation sortStage = context -> new Document("$sort", new Document("_id", 1));
        AggregationOptions options = AggregationOptions.builder()
                .allowDiskUse(true)
                .maxTime(AGGREGATION_MAX_TIME)
                .build();

        return Aggregation.newAggregation(matchStage, groupStage, sortStage).withOptions(options);
    }

    private BucketDataPoint toBucketDataPoint(Document doc) {
        return BucketDataPoint.builder()
                .bucketTime(extractInstant(doc.get("_id")))
                .sampleCount(extractLong(doc, "sampleCount"))
                .comfortScoreAvg(extractDouble(doc, "comfortScoreAvg"))
                .comfortScoreMin(extractDouble(doc, "comfortScoreMin"))
                .comfortScoreMax(extractDouble(doc, "comfortScoreMax"))
                .tempAvg(extractDouble(doc, "tempAvg"))
                .tempMin(extractDouble(doc, "tempMin"))
                .tempMax(extractDouble(doc, "tempMax"))
                .humidityAvg(extractDouble(doc, "humidityAvg"))
                .humidityMin(extractDouble(doc, "humidityMin"))
                .humidityMax(extractDouble(doc, "humidityMax"))
                .noiseAvg(extractDouble(doc, "noiseAvg"))
                .noiseMin(extractDouble(doc, "noiseMin"))
                .noiseMax(extractDouble(doc, "noiseMax"))
                .pm25Avg(extractDouble(doc, "pm25Avg"))
                .pm25Min(extractDouble(doc, "pm25Min"))
                .pm25Max(extractDouble(doc, "pm25Max"))
                .luxAvg(extractDouble(doc, "luxAvg"))
                .luxMin(extractDouble(doc, "luxMin"))
                .luxMax(extractDouble(doc, "luxMax"))
                .co2Avg(extractDouble(doc, "co2Avg"))
                .co2Min(extractDouble(doc, "co2Min"))
                .co2Max(extractDouble(doc, "co2Max"))
                .build();
    }

    private Instant extractInstant(Object obj) {
        if (obj instanceof Instant instant) {
            return instant;
        } else if (obj instanceof Date date) {
            return date.toInstant();
        } else if (obj instanceof String str) {
            return Instant.parse(str);
        }
        return null;
    }

    private Double extractDouble(Document doc, String field) {
        Number num = doc.get(field, Number.class);
        if (num == null) {
            return null;
        }
        return roundTo2Decimals(num.doubleValue());
    }

    private Long extractLong(Document doc, String field) {
        Number num = doc.get(field, Number.class);
        return num != null ? num.longValue() : 0L;
    }

    public Double roundTo2Decimals(Double value) {
        if (value == null || Double.isNaN(value) || Double.isInfinite(value)) {
            return null;
        }
        return BigDecimal.valueOf(value).setScale(2, RoundingMode.HALF_UP).doubleValue();
    }


    private ZoneAccessService resolveZoneAccess() {
        return zoneAccessService != null
                ? zoneAccessService
                : new ZoneAccessService(userRepository, deviceRepository);
    }

    private TelemetryResponse toResponse(TelemetryRecord record) {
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
}
