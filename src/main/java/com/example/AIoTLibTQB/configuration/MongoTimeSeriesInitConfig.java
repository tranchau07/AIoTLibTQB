package com.example.AIoTLibTQB.configuration;

import com.example.AIoTLibTQB.document.TelemetryRecord;
import jakarta.annotation.PostConstruct;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.mongodb.core.MongoTemplate;

@Slf4j
@Configuration
@RequiredArgsConstructor
@ConditionalOnProperty(name = "spring.data.mongodb.auto-index-creation", havingValue = "true")
public class MongoTimeSeriesInitConfig {

    private final MongoTemplate mongoTemplate;

    @PostConstruct
    public void ensureTelemetryTimeSeriesCollection() {
        try {
            if (!mongoTemplate.collectionExists(TelemetryRecord.class)) {
                mongoTemplate.createCollection(TelemetryRecord.class);
                log.info("Created MongoDB TimeSeries collection for telemetry_records (TTL={}s)",
                        TelemetryRecord.RETENTION_SECONDS);
            }
        } catch (Exception e) {
            log.warn("Unable to initialize telemetry_records TimeSeries collection: {}", e.getMessage());
        }
    }
}
