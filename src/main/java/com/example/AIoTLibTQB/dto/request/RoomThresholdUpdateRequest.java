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
public class RoomThresholdUpdateRequest {

    @DecimalMin(value = "30.0", message = "INVALID_PARAMETER")
    @DecimalMax(value = "120.0", message = "INVALID_PARAMETER")
    Double noiseAvgMax;

    @DecimalMin(value = "30.0", message = "INVALID_PARAMETER")
    @DecimalMax(value = "130.0", message = "INVALID_PARAMETER")
    Double noisePeakMax;

    @DecimalMin(value = "40.0", message = "INVALID_PARAMETER")
    @DecimalMax(value = "140.0", message = "INVALID_PARAMETER")
    Double noisePeakImmediate;

    @DecimalMin(value = "-10.0", message = "INVALID_PARAMETER")
    @DecimalMax(value = "50.0", message = "INVALID_PARAMETER")
    Double tempMin;

    @DecimalMin(value = "-10.0", message = "INVALID_PARAMETER")
    @DecimalMax(value = "60.0", message = "INVALID_PARAMETER")
    Double tempMax;

    @DecimalMin(value = "0.0", message = "INVALID_PARAMETER")
    @DecimalMax(value = "100.0", message = "INVALID_PARAMETER")
    Double humidityMin;

    @DecimalMin(value = "0.0", message = "INVALID_PARAMETER")
    @DecimalMax(value = "100.0", message = "INVALID_PARAMETER")
    Double humidityMax;

    @DecimalMin(value = "1.0", message = "INVALID_PARAMETER")
    @DecimalMax(value = "500.0", message = "INVALID_PARAMETER")
    Double pm25Max;
}
