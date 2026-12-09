package com.example.AIoTLibTQB.service;

import org.bson.Document;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.aggregation.Aggregation;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;

@ExtendWith(MockitoExtension.class)
class TelemetryRollupServiceTest {

    @Mock
    MongoTemplate mongoTemplate;

    @Test
    @DisplayName("buildRollupAggregation tạo pipeline $dateTrunc + $merge an toàn với allowDiskUse=true")
    void buildRollupAggregation_containsDateTruncMergeAndOptions() {
        Clock fixedClock = Clock.fixed(Instant.parse("2026-12-09T10:05:00Z"), ZoneOffset.UTC);
        TelemetryRollupService service = new TelemetryRollupService(mongoTemplate, fixedClock);

        Aggregation hourlyAgg = service.buildRollupAggregation(
                Instant.parse("2026-12-09T08:00:00Z"),
                Instant.parse("2026-12-09T10:05:00Z"),
                "hour",
                TelemetryRollupService.HOURLY_COLLECTION
        );
        Document doc = hourlyAgg.toDocument(TelemetryRollupService.RAW_COLLECTION, Aggregation.DEFAULT_CONTEXT);
        String rendered = doc.toString();

        assertThat(rendered).contains("$dateTrunc");
        assertThat(rendered).contains("hour");
        assertThat(rendered).contains("$merge");
        assertThat(rendered).contains("telemetry_hourly");
        assertThat(hourlyAgg.getOptions().isAllowDiskUse()).isTrue();
    }

    @Test
    @DisplayName("rollupHourly & rollupDaily thực thi aggregation lên telemetry_records")
    void rollupHourlyAndDaily_invokeMongoAggregate() {
        Clock fixedClock = Clock.fixed(Instant.parse("2026-12-09T10:05:00Z"), ZoneOffset.UTC);
        TelemetryRollupService service = new TelemetryRollupService(mongoTemplate, fixedClock);

        service.rollupHourly();
        service.rollupDaily();

        verify(mongoTemplate, org.mockito.Mockito.times(2))
                .aggregate(any(Aggregation.class), eq(TelemetryRollupService.RAW_COLLECTION), eq(Document.class));
    }
}
