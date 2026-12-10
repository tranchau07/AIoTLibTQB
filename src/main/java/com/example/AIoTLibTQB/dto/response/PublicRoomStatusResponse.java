package com.example.AIoTLibTQB.dto.response;

import com.example.AIoTLibTQB.document.AcousticMetrics;
import com.example.AIoTLibTQB.document.AirQualityMetrics;
import com.example.AIoTLibTQB.document.ComfortScoreRecord;
import com.example.AIoTLibTQB.document.EnvironmentMetrics;
import com.example.AIoTLibTQB.document.Point2D;
import com.example.AIoTLibTQB.enums.RoomType;
import lombok.*;
import lombok.experimental.FieldDefaults;

import java.time.Instant;
import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
@FieldDefaults(level = AccessLevel.PRIVATE)
public class PublicRoomStatusResponse {

    String id;
    String code;
    String name;
    Integer floor;
    Integer capacity;
    RoomType type;
    List<Point2D> boundaryPolygon;
    List<Point2D> structuralColumns;

    Instant timestamp;
    AcousticMetrics acoustics;
    AirQualityMetrics airQuality;
    EnvironmentMetrics environment;
    ComfortScoreRecord comfortScore;
    Boolean stale;
}
