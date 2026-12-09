package com.example.AIoTLibTQB.dto.request;

import jakarta.validation.constraints.NotNull;
import lombok.*;
import lombok.experimental.FieldDefaults;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
@FieldDefaults(level = AccessLevel.PRIVATE)
public class UserStatusRequest {

    @NotNull(message = "INVALID_REQUEST_PAYLOAD")
    Boolean active;
}
