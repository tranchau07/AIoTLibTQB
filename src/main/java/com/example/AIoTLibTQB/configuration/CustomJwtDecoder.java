package com.example.AIoTLibTQB.configuration;

import com.example.AIoTLibTQB.document.Device;
import com.example.AIoTLibTQB.document.User;
import com.example.AIoTLibTQB.repository.DeviceRepository;
import com.example.AIoTLibTQB.repository.InvalidatedTokenRepository;
import com.example.AIoTLibTQB.repository.UserRepository;
import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.oauth2.core.OAuth2Error;
import org.springframework.security.oauth2.core.OAuth2TokenValidator;
import org.springframework.security.oauth2.core.OAuth2TokenValidatorResult;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.*;
import org.springframework.stereotype.Component;

import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Optional;

@Component
public class CustomJwtDecoder implements JwtDecoder {

    private final NimbusJwtDecoder nimbusJwtDecoder;
    private final Cache<String, Optional<User>> userCache = Caffeine.newBuilder()
            .expireAfterWrite(Duration.ofSeconds(5))
            .maximumSize(2000)
            .build();
    private final Cache<String, Optional<Device>> deviceCache = Caffeine.newBuilder()
            .expireAfterWrite(Duration.ofSeconds(5))
            .maximumSize(2000)
            .build();

    public CustomJwtDecoder(
            @Value("${jwt.secret-key}") String secretKey,
            InvalidatedTokenRepository invalidatedTokenRepository) {
        this(secretKey, invalidatedTokenRepository, null, null);
    }

    public CustomJwtDecoder(
            @Value("${jwt.secret-key}") String secretKey,
            InvalidatedTokenRepository invalidatedTokenRepository,
            UserRepository userRepository) {
        this(secretKey, invalidatedTokenRepository, userRepository, null);
    }

    @Autowired
    public CustomJwtDecoder(
            @Value("${jwt.secret-key}") String secretKey,
            InvalidatedTokenRepository invalidatedTokenRepository,
            @Autowired(required = false) UserRepository userRepository,
            @Autowired(required = false) DeviceRepository deviceRepository) {

        if (secretKey != null && secretKey.toUpperCase().contains("CHANGE_ME")) {
            throw new IllegalStateException("JWT secret key must not contain placeholder value CHANGE_ME");
        }
        byte[] keyBytes = secretKey != null ? secretKey.getBytes(StandardCharsets.UTF_8) : new byte[0];
        if (keyBytes.length < 64) {
            throw new IllegalStateException("JWT secret key must be at least 64 bytes (512 bits) for HS512");
        }

        SecretKeySpec secretKeySpec = new SecretKeySpec(keyBytes, "HS512");
        NimbusJwtDecoder decoder = NimbusJwtDecoder.withSecretKey(secretKeySpec)
                .macAlgorithm(MacAlgorithm.HS512)
                .build();

        OAuth2TokenValidator<Jwt> blacklistValidator = jwt -> {
            String jwtId = jwt.getId();
            if (jwtId == null || invalidatedTokenRepository.existsById(jwtId)) {
                return OAuth2TokenValidatorResult.failure(
                        new OAuth2Error("invalid_token", "Token has been invalidated or missing ID", null)
                );
            }
            return OAuth2TokenValidatorResult.success();
        };

        OAuth2TokenValidator<Jwt> tokenTypeValidator = jwt -> {
            String tokenType = jwt.getClaimAsString("tokenType");
            if ("REFRESH".equalsIgnoreCase(tokenType)) {
                return OAuth2TokenValidatorResult.failure(
                        new OAuth2Error("invalid_token", "Refresh token cannot be used as an access token", null)
                );
            }
            if (tokenType != null && !"ACCESS".equalsIgnoreCase(tokenType) && !"DEVICE".equalsIgnoreCase(tokenType)) {
                return OAuth2TokenValidatorResult.failure(
                        new OAuth2Error("invalid_token", "Invalid token type: " + tokenType, null)
                );
            }
            return OAuth2TokenValidatorResult.success();
        };

        OAuth2TokenValidator<Jwt> userRevocationValidator = jwt -> {
            String tokenType = jwt.getClaimAsString("tokenType");
            if ("DEVICE".equalsIgnoreCase(tokenType)) {
                if (deviceRepository == null) {
                    return OAuth2TokenValidatorResult.success();
                }
                String deviceId = jwt.getClaimAsString("deviceId");
                String hardwareId = jwt.getSubject();
                String lookupKey = (deviceId != null && !deviceId.isBlank()) ? "id:" + deviceId : "hw:" + hardwareId;
                Optional<Device> deviceOpt = deviceCache.get(lookupKey, k -> {
                    if (deviceId != null && !deviceId.isBlank()) {
                        return deviceRepository.findById(deviceId);
                    }
                    return hardwareId != null && !hardwareId.isBlank()
                            ? deviceRepository.findByHardwareId(hardwareId)
                            : Optional.empty();
                });
                if (deviceOpt.isEmpty()) {
                    return OAuth2TokenValidatorResult.failure(
                            new OAuth2Error("invalid_token", "Device account no longer exists", null)
                    );
                }
                Device device = deviceOpt.get();
                if (!device.isActive()) {
                    return OAuth2TokenValidatorResult.failure(
                            new OAuth2Error("invalid_token", "Device account is disabled", null)
                    );
                }
                if (device.getCredentialsUpdatedAt() != null) {
                    Instant updatedAtSeconds = device.getCredentialsUpdatedAt().truncatedTo(ChronoUnit.SECONDS);
                    if (jwt.getIssuedAt() == null || jwt.getIssuedAt().isBefore(updatedAtSeconds)) {
                        return OAuth2TokenValidatorResult.failure(
                                new OAuth2Error("invalid_token", "Device token revoked due to credentials update", null)
                        );
                    }
                }
                return OAuth2TokenValidatorResult.success();
            }

            if (userRepository == null) {
                return OAuth2TokenValidatorResult.success();
            }
            if (tokenType == null || "ACCESS".equalsIgnoreCase(tokenType)) {
                String username = jwt.getSubject();
                if (username == null || username.isBlank()) {
                    return OAuth2TokenValidatorResult.failure(
                            new OAuth2Error("invalid_token", "Missing token subject", null)
                    );
                }
                Optional<User> userOpt = userCache.get(username, userRepository::findByUsername);
                if (userOpt.isEmpty()) {
                    return OAuth2TokenValidatorResult.failure(
                            new OAuth2Error("invalid_token", "User account no longer exists", null)
                    );
                }
                User user = userOpt.get();
                if (!user.isActive()) {
                    return OAuth2TokenValidatorResult.failure(
                            new OAuth2Error("invalid_token", "User account is disabled", null)
                    );
                }
                if (user.getCredentialsUpdatedAt() != null) {
                    Instant updatedAtSeconds = user.getCredentialsUpdatedAt().truncatedTo(ChronoUnit.SECONDS);
                    if (jwt.getIssuedAt() == null || jwt.getIssuedAt().isBefore(updatedAtSeconds)) {
                        return OAuth2TokenValidatorResult.failure(
                                new OAuth2Error("invalid_token", "Token revoked due to credentials update", null)
                        );
                    }
                }
            }
            return OAuth2TokenValidatorResult.success();
        };

        decoder.setJwtValidator(JwtValidators.createDefaultWithValidators(
                blacklistValidator, tokenTypeValidator, userRevocationValidator));
        this.nimbusJwtDecoder = decoder;
    }

    public void evictUser(String username) {
        if (username != null && !username.isBlank()) {
            userCache.invalidate(username);
        }
    }

    public void evictAllUsers() {
        userCache.invalidateAll();
    }

    public void evictDevice(String deviceId, String hardwareId) {
        if (deviceId != null && !deviceId.isBlank()) {
            deviceCache.invalidate("id:" + deviceId);
        }
        if (hardwareId != null && !hardwareId.isBlank()) {
            deviceCache.invalidate("hw:" + hardwareId);
        }
    }

    @Override
    public Jwt decode(String token) throws JwtException {
        return nimbusJwtDecoder.decode(token);
    }
}
