package com.example.AIoTLibTQB.dto.request;

import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.*;
import lombok.experimental.FieldDefaults;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
@FieldDefaults(level = AccessLevel.PRIVATE)
public class DeviceRegistrationRequest {

    @NotBlank(message = "DEVICE_NAME_REQUIRED")
    String name;

    @NotBlank(message = "HARDWARE_ID_REQUIRED")
    @Size(min = 3, max = 64, message = "INVALID_HARDWARE_ID")
    @Pattern(regexp = "^[A-Za-z0-9_.-]{3,64}$", message = "INVALID_HARDWARE_ID")
    String hardwareId;

    @NotBlank(message = "ZONE_ID_REQUIRED")
    String zoneId;

    String roomId;

    @DecimalMin(value = "0.0", message = "INVALID_PARAMETER")
    @DecimalMax(value = "1.0", message = "INVALID_PARAMETER")
    Double posX;

    @DecimalMin(value = "0.0", message = "INVALID_PARAMETER")
    @DecimalMax(value = "1.0", message = "INVALID_PARAMETER")
    Double posY;

    @NotBlank(message = "DEVICE_TYPE_REQUIRED")
    String deviceType;

    String location;

    String firmwareVersion;
}
