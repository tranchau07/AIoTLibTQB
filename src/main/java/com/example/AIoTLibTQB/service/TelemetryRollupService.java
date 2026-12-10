package com.example.AIoTLibTQB.service;

import lombok.AccessLevel;
import lombok.experimental.FieldDefaults;
import lombok.extern.slf4j.Slf4j;
import org.bson.Document;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.aggregation.Aggregation;
import org.springframework.data.mongodb.core.aggregation.AggregationOperation;
import org.springframework.data.mongodb.core.aggregation.AggregationOptions;
import org.springframework.data.mongodb.core.aggregation.MatchOperation;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;

@Slf4j
@Service
@FieldDefaults(level = AccessLevel.PRIVATE, makeFinal = true)
public class TelemetryRollupService {

    public static final String RAW_COLLECTION = "telemetry_records";
    public static final String HOURLY_COLLECTION = "telemetry_hourly";
    public static final String DAILY_COLLECTION = "telemetry_daily";

    MongoTemplate mongoTemplate;
    Clock clock;

    @Autowired
    public TelemetryRollupService(
            MongoTemplate mongoTemplate,
            @Autowired(required = false) Clock clock) {
        this.mongoTemplate = mongoTemplate;
        this.clock = clock != null ? clock : Clock.systemUTC();
    }

    public TelemetryRollupService(MongoTemplate mongoTemplate) {
        this(mongoTemplate, Clock.systemUTC());
    }

    @EventListener(ApplicationReadyEvent.class)
    public void catchUpOnStartup() {
        Thread.startVirtualThread(() -> {
            Instant now = clock.instant();
            executeRollup(now.minus(24, ChronoUnit.HOURS).truncatedTo(ChronoUnit.HOURS), now, "hour", HOURLY_COLLECTION);
            executeRollup(now.minus(7, ChronoUnit.DAYS).truncatedTo(ChronoUnit.DAYS), now, "day", DAILY_COLLECTION);
        });
    }

    @Scheduled(cron = "0 5 * * * *")
    public void rollupHourly() {
        Instant now = clock.instant();
        Instant windowStart = now.minus(2, ChronoUnit.HOURS).truncatedTo(ChronoUnit.HOURS);
        executeRollup(windowStart, now, "hour", HOURLY_COLLECTION);
    }

    @Scheduled(cron = "0 15 0 * * *")
    public void rollupDaily() {
        Instant now = clock.instant();
        Instant windowStart = now.minus(2, ChronoUnit.DAYS).truncatedTo(ChronoUnit.DAYS);
        executeRollup(windowStart, now, "day", DAILY_COLLECTION);
    }

    public void executeRollup(Instant start, Instant end, String unit, String targetCollection) {
        if (mongoTemplate == null || start == null || end == null || !start.isBefore(end)) {
            return;
        }
        int maxAttempts = 2;
        for (int attempt = 1; attempt <= maxAttempts; attempt++) {
            try {
                Aggregation aggregation = buildRollupAggregation(start, end, unit, targetCollection);
                mongoTemplate.aggregate(aggregation, RAW_COLLECTION, Document.class);
                log.info("Completed telemetry {} rollup into {} for window [{} .. {}]",
                        unit, targetCollection, start, end);
                return;
            } catch (Exception e) {
                log.warn("Failed telemetry {} rollup into {} (attempt {}/{}): {}",
                        unit, targetCollection, attempt, maxAttempts, e.getMessage());
            }
        }
    }

    public Aggregation buildRollupAggregation(Instant start, Instant end, String unit, String targetCollection) {
        MatchOperation matchStage = Aggregation.match(
                Criteria.where("timestamp").gte(start).lt(end)
                        .and("metadata.roomId").ne(null)
        );

        Document dateTrunc = new Document("$dateTrunc",
                new Document("date", "$timestamp")
                        .append("unit", unit)
                        .append("binSize", 1)
        );

        Document groupId = new Document("roomId", "$metadata.roomId")
                .append("bucketTime", dateTrunc);

        Document groupFields = new Document("_id", groupId)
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

        Document projectFields = new Document("_id", 0)
                .append("roomId", "$_id.roomId")
                .append("bucketTime", "$_id.bucketTime")
                .append("sampleCount", 1)
                .append("comfortScoreAvg", 1)
                .append("comfortScoreMin", 1)
                .append("comfortScoreMax", 1)
                .append("tempAvg", 1)
                .append("tempMin", 1)
                .append("tempMax", 1)
                .append("humidityAvg", 1)
                .append("humidityMin", 1)
                .append("humidityMax", 1)
                .append("noiseAvg", 1)
                .append("noiseMin", 1)
                .append("noiseMax", 1)
                .append("pm25Avg", 1)
                .append("pm25Min", 1)
                .append("pm25Max", 1)
                .append("luxAvg", 1)
                .append("luxMin", 1)
                .append("luxMax", 1)
                .append("co2Avg", 1)
                .append("co2Min", 1)
                .append("co2Max", 1);

        Document mergeDoc = new Document("into", targetCollection)
                .append("on", List.of("roomId", "bucketTime"))
                .append("whenMatched", "replace")
                .append("whenNotMatched", "insert");

        AggregationOperation groupStage = context -> new Document("$group", groupFields);
        AggregationOperation projectStage = context -> new Document("$project", projectFields);
        AggregationOperation mergeStage = context -> new Document("$merge", mergeDoc);

        AggregationOptions options = AggregationOptions.builder()
                .allowDiskUse(true)
                .maxTime(Duration.ofSeconds(30))
                .build();

        return Aggregation.newAggregation(matchStage, groupStage, projectStage, mergeStage)
                .withOptions(options);
    }
}
