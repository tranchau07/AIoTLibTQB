package com.example.AIoTLibTQB.document;

import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.*;
import lombok.experimental.FieldDefaults;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
@FieldDefaults(level = AccessLevel.PRIVATE)
public class FurnitureItemDoc {

    @NotBlank(message = "INVALID_REQUEST_PAYLOAD")
    @Size(max = 80, message = "INVALID_REQUEST_PAYLOAD")
    String id;

    @NotBlank(message = "INVALID_REQUEST_PAYLOAD")
    @Size(max = 60, message = "INVALID_REQUEST_PAYLOAD")
    String typeId;

    @Size(max = 120, message = "INVALID_REQUEST_PAYLOAD")
    String label;

    @NotNull(message = "INVALID_REQUEST_PAYLOAD")
    @DecimalMin(value = "0.0", message = "INVALID_REQUEST_PAYLOAD")
    @DecimalMax(value = "1.0", message = "INVALID_REQUEST_PAYLOAD")
    Double x;

    @NotNull(message = "INVALID_REQUEST_PAYLOAD")
    @DecimalMin(value = "0.0", message = "INVALID_REQUEST_PAYLOAD")
    @DecimalMax(value = "1.0", message = "INVALID_REQUEST_PAYLOAD")
    Double y;

    @NotNull(message = "INVALID_REQUEST_PAYLOAD")
    @DecimalMin(value = "0.1", message = "INVALID_REQUEST_PAYLOAD")
    @DecimalMax(value = "25.0", message = "INVALID_REQUEST_PAYLOAD")
    Double widthM;

    @NotNull(message = "INVALID_REQUEST_PAYLOAD")
    @DecimalMin(value = "0.1", message = "INVALID_REQUEST_PAYLOAD")
    @DecimalMax(value = "25.0", message = "INVALID_REQUEST_PAYLOAD")
    Double depthM;

    @Builder.Default
    Double rotationDeg = 0.0;

    @Builder.Default
    Boolean locked = false;
}
