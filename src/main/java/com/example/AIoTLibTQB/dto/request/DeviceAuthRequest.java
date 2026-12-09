package com.example.AIoTLibTQB.dto.request;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.*;
import lombok.experimental.FieldDefaults;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
@FieldDefaults(level = AccessLevel.PRIVATE)
public class DeviceAuthRequest {

    @NotBlank(message = "HARDWARE_ID_REQUIRED")
    String hardwareId;

    @NotBlank(message = "API_KEY_REQUIRED")
    @Size(max = 72, message = "INVALID_API_KEY")
    String apiKey;
}
