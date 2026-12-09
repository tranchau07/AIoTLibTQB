package com.example.AIoTLibTQB.document;

import lombok.*;
import lombok.experimental.FieldDefaults;
import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.index.CompoundIndex;
import org.springframework.data.mongodb.core.index.CompoundIndexes;
import org.springframework.data.mongodb.core.index.Indexed;
import org.springframework.data.mongodb.core.mapping.Document;

import java.time.Instant;

@Document(collection = "telemetry_hourly")
@CompoundIndexes({
        @CompoundIndex(name = "idx_hourly_room_bucket_unique", def = "{'roomId': 1, 'bucketTime': 1}", unique = true)
})
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
@FieldDefaults(level = AccessLevel.PRIVATE)
public class TelemetryHourlyRecord {

    @Id
    String id;

    String roomId;

    @Indexed(name = "idx_hourly_bucket_ttl", expireAfter = "31536000s")
    Instant bucketTime;

    Long sampleCount;

    Double comfortScoreAvg;
    Double comfortScoreMin;
    Double comfortScoreMax;

    Double tempAvg;
    Double tempMin;
    Double tempMax;

    Double humidityAvg;
    Double humidityMin;
    Double humidityMax;

    Double noiseAvg;
    Double noiseMin;
    Double noiseMax;

    Double pm25Avg;
    Double pm25Min;
    Double pm25Max;

    Double luxAvg;
    Double luxMin;
    Double luxMax;

    Double co2Avg;
    Double co2Min;
    Double co2Max;
}
