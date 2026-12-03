package com.example.AIoTLibTQB.configuration;

import lombok.AccessLevel;
import lombok.Data;
import lombok.experimental.FieldDefaults;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.context.annotation.Configuration;

import java.util.ArrayList;
import java.util.List;

@Data
@Configuration
@ConfigurationProperties(prefix = "app.zone")
@FieldDefaults(level = AccessLevel.PRIVATE)
public class ZoneProperties {

    List<ZoneDefinition> definitions = new ArrayList<>();

    public boolean isKnown(String zoneId) {
        if (zoneId == null || zoneId.isBlank()) {
            return false;
        }
        String trimmed = zoneId.trim();
        return definitions != null && definitions.stream()
                .anyMatch(def -> trimmed.equals(def.getId()));
    }

    @Data
    @FieldDefaults(level = AccessLevel.PRIVATE)
    public static class ZoneDefinition {
        String id;
        String name;
    }
}
