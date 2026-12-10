package com.example.AIoTLibTQB.dto.request;

import jakarta.validation.constraints.NotBlank;
import lombok.*;
import lombok.experimental.FieldDefaults;

import java.util.Set;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
@FieldDefaults(level = AccessLevel.PRIVATE)
public class RoleRequest {
    public interface Create {}

    @NotBlank(groups = Create.class, message = "ROLE_NAME_REQUIRED")
    String name;
    String description;
    Set<String> permissions;
}
