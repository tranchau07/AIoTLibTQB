package com.example.AIoTLibTQB.dto.request;

import com.example.AIoTLibTQB.document.Point2D;
import com.example.AIoTLibTQB.enums.RoomType;
import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.*;
import lombok.experimental.FieldDefaults;

import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
@FieldDefaults(level = AccessLevel.PRIVATE)
public class RoomCreationRequest {

    @NotBlank(message = "ROOM_CODE_REQUIRED")
    String code;

    @NotBlank(message = "ROOM_NAME_REQUIRED")
    String name;

    @NotNull(message = "FLOOR_REQUIRED")
    @Min(value = 0, message = "INVALID_PARAMETER")
    @Max(value = 20, message = "INVALID_PARAMETER")
    Integer floor;

    @Min(value = 0, message = "INVALID_PARAMETER")
    Integer capacity;

    String description;

    @DecimalMin(value = "0.0", message = "INVALID_PARAMETER")
    @DecimalMax(value = "100.0", message = "INVALID_PARAMETER")
    Double targetComfortScore;

    @Valid
    @Size(max = 200, message = "INVALID_PARAMETER")
    List<Point2D> boundaryPolygon;

    RoomType type;

    String zoneId;

    Boolean publicVisible;

    @Valid
    @Size(max = 100, message = "INVALID_PARAMETER")
    List<Point2D> structuralColumns;

    @Valid
    RoomThresholdUpdateRequest thresholds;
}
