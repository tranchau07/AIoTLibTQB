package com.example.AIoTLibTQB.configuration;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.List;

@Data
@Component
@ConfigurationProperties(prefix = "security.rate-limit")
public class RateLimitProperties {

    private List<String> trustedProxies = new ArrayList<>();
}
