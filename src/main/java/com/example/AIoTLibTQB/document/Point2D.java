package com.example.AIoTLibTQB.document;

import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotNull;
import lombok.*;
import lombok.experimental.FieldDefaults;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
@FieldDefaults(level = AccessLevel.PRIVATE)
public class Point2D {
    @NotNull(message = "INVALID_PARAMETER")
    @DecimalMin(value = "0.0", message = "INVALID_PARAMETER")
    @DecimalMax(value = "1.0", message = "INVALID_PARAMETER")
    Double x;

    @NotNull(message = "INVALID_PARAMETER")
    @DecimalMin(value = "0.0", message = "INVALID_PARAMETER")
    @DecimalMax(value = "1.0", message = "INVALID_PARAMETER")
    Double y;
}
