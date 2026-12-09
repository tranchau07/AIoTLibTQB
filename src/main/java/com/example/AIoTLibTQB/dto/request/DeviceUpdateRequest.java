package com.example.AIoTLibTQB.dto.request;

import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import lombok.*;
import lombok.experimental.FieldDefaults;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
@FieldDefaults(level = AccessLevel.PRIVATE)
public class DeviceUpdateRequest {

    String name;

    String zoneId;

    String roomId;

    @DecimalMin(value = "0.0", message = "INVALID_PARAMETER")
    @DecimalMax(value = "1.0", message = "INVALID_PARAMETER")
    Double posX;

    @DecimalMin(value = "0.0", message = "INVALID_PARAMETER")
    @DecimalMax(value = "1.0", message = "INVALID_PARAMETER")
    Double posY;

    String deviceType;

    String location;

    String firmwareVersion;
}
