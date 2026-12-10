package com.example.AIoTLibTQB.service;

import com.example.AIoTLibTQB.document.Device;
import com.example.AIoTLibTQB.document.User;
import com.example.AIoTLibTQB.dto.request.IntrospectRequest;
import com.example.AIoTLibTQB.dto.response.IntrospectResponse;
import com.example.AIoTLibTQB.repository.DeviceRepository;
import com.example.AIoTLibTQB.repository.InvalidatedTokenRepository;
import com.example.AIoTLibTQB.repository.UserRepository;
import com.nimbusds.jose.JOSEException;
import com.nimbusds.jose.crypto.MACVerifier;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.SignedJWT;
import lombok.AccessLevel;
import lombok.RequiredArgsConstructor;
import lombok.experimental.FieldDefaults;
import lombok.experimental.NonFinal;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.text.ParseException;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Date;

@Slf4j
@Service
@RequiredArgsConstructor
@FieldDefaults(level = AccessLevel.PRIVATE, makeFinal = true)
public class IntrospectService {

    InvalidatedTokenRepository invalidatedTokenRepository;

    @NonFinal
    @Autowired(required = false)
    UserRepository userRepository;

    @NonFinal
    @Autowired(required = false)
    DeviceRepository deviceRepository;

    @NonFinal
    @Value("${jwt.secret-key}")
    String secretKey;

    public IntrospectResponse introspect(IntrospectRequest request) throws ParseException, JOSEException {
        boolean isValid = true;
        try {
            verifyToken(request.getToken());
        } catch (Exception e) {
            isValid = false;
        }
        return IntrospectResponse.builder().valid(isValid).build();
    }

    public SignedJWT verifyToken(String token) throws JOSEException, ParseException {
        SignedJWT signedJWT = SignedJWT.parse(token);

        if (secretKey != null && secretKey.toUpperCase().contains("CHANGE_ME")) {
            throw new IllegalStateException("JWT secret key must not contain placeholder value CHANGE_ME");
        }
        byte[] keyBytes = secretKey != null ? secretKey.getBytes(StandardCharsets.UTF_8) : new byte[0];
        boolean verified = keyBytes.length >= 64 && signedJWT.verify(new MACVerifier(keyBytes));
        if (!verified) {
            throw new RuntimeException("Invalid token signature");
        }

        JWTClaimsSet claims = signedJWT.getJWTClaimsSet();
        Date expiryTime = claims.getExpirationTime();
        if (expiryTime == null || expiryTime.before(new Date())) {
            throw new RuntimeException("Token expired or missing expiration");
        }

        String jwtId = claims.getJWTID();
        if (jwtId == null || jwtId.isBlank() || invalidatedTokenRepository.existsById(jwtId)) {
            throw new RuntimeException("Token missing ID or has been invalidated");
        }

        String tokenType = claims.getStringClaim("tokenType");
        if ("REFRESH".equalsIgnoreCase(tokenType)) {
            throw new RuntimeException("Refresh token cannot be used as access token");
        }
        if (tokenType != null && !"ACCESS".equalsIgnoreCase(tokenType) && !"DEVICE".equalsIgnoreCase(tokenType)) {
            throw new RuntimeException("Unsupported token type");
        }

        Date issueTime = claims.getIssueTime();
        if ("DEVICE".equalsIgnoreCase(tokenType)) {
            if (deviceRepository != null) {
                String deviceId = claims.getStringClaim("deviceId");
                String hwId = claims.getSubject();
                Device device = (deviceId != null && !deviceId.isBlank())
                        ? deviceRepository.findById(deviceId).orElse(null)
                        : (hwId != null && !hwId.isBlank() ? deviceRepository.findByHardwareId(hwId).orElse(null) : null);
                if (device == null || !device.isActive()) {
                    throw new RuntimeException("Device is missing or inactive");
                }
                if (device.getCredentialsUpdatedAt() != null) {
                    Instant updatedAtSeconds = device.getCredentialsUpdatedAt().truncatedTo(ChronoUnit.SECONDS);
                    if (issueTime == null || issueTime.toInstant().isBefore(updatedAtSeconds)) {
                        throw new RuntimeException("Device token revoked");
                    }
                }
            }
        } else if (userRepository != null) {
            String username = claims.getSubject();
            if (username == null || username.isBlank()) {
                throw new RuntimeException("Missing token subject");
            }
            User user = userRepository.findByUsername(username).orElse(null);
            if (user == null || !user.isActive()) {
                throw new RuntimeException("User is missing or inactive");
            }
            if (user.getCredentialsUpdatedAt() != null) {
                Instant updatedAtSeconds = user.getCredentialsUpdatedAt().truncatedTo(ChronoUnit.SECONDS);
                if (issueTime == null || issueTime.toInstant().isBefore(updatedAtSeconds)) {
                    throw new RuntimeException("Token revoked due to credentials update");
                }
            }
        }

        return signedJWT;
    }
}
