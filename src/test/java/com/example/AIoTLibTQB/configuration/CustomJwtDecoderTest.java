package com.example.AIoTLibTQB.configuration;

import com.example.AIoTLibTQB.document.Device;
import com.example.AIoTLibTQB.repository.DeviceRepository;
import com.example.AIoTLibTQB.repository.InvalidatedTokenRepository;
import com.example.AIoTLibTQB.repository.UserRepository;
import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.JWSHeader;
import com.nimbusds.jose.crypto.MACSigner;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.SignedJWT;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtException;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Date;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class CustomJwtDecoderTest {

    private static final String SECRET_KEY =
            "Nfs1Gek09tLDLYg2bvUp7xgze89R1HILTVfe6beqFvEkSk9C68mtqE0xkFxrPrCi";

    @Mock
    InvalidatedTokenRepository invalidatedTokenRepository;

    CustomJwtDecoder customJwtDecoder;

    @BeforeEach
    void setUp() {
        customJwtDecoder = new CustomJwtDecoder(SECRET_KEY, invalidatedTokenRepository);
    }

    private String buildToken(Date exp, String jti, String secret) throws Exception {
        if (jti == null) jti = UUID.randomUUID().toString();
        JWSHeader header = new JWSHeader(JWSAlgorithm.HS512);
        JWTClaimsSet claims = new JWTClaimsSet.Builder()
                .subject("alice")
                .issueTime(new Date())
                .expirationTime(exp)
                .jwtID(jti)
                .claim("userId", "user-123")
                .build();
        SignedJWT jwt = new SignedJWT(header, claims);
        jwt.sign(new MACSigner(secret.getBytes()));
        return jwt.serialize();
    }

    @Test
    @DisplayName("Token hợp lệ và không nằm trong blacklist → decode thành công")
    void decode_validToken_success() throws Exception {
        Date exp = Date.from(Instant.now().plus(1, ChronoUnit.HOURS));
        String jti = UUID.randomUUID().toString();
        String token = buildToken(exp, jti, SECRET_KEY);

        when(invalidatedTokenRepository.existsById(jti)).thenReturn(false);

        Jwt jwt = customJwtDecoder.decode(token);

        assertThat(jwt).isNotNull();
        assertThat(jwt.getSubject()).isEqualTo("alice");
        assertThat(jwt.getId()).isEqualTo(jti);
        assertThat(jwt.getClaimAsString("userId")).isEqualTo("user-123");
    }

    @Test
    @DisplayName("Token nằm trong blacklist → ném JwtException")
    void decode_blacklistedToken_throwsJwtException() throws Exception {
        Date exp = Date.from(Instant.now().plus(1, ChronoUnit.HOURS));
        String jti = UUID.randomUUID().toString();
        String token = buildToken(exp, jti, SECRET_KEY);

        when(invalidatedTokenRepository.existsById(jti)).thenReturn(true);

        assertThatThrownBy(() -> customJwtDecoder.decode(token))
                .isInstanceOf(JwtException.class)
                .hasMessageContaining("Token has been invalidated");
    }

    @Test
    @DisplayName("Token sai chữ ký → ném JwtException")
    void decode_invalidSignature_throwsJwtException() throws Exception {
        Date exp = Date.from(Instant.now().plus(1, ChronoUnit.HOURS));
        String jti = UUID.randomUUID().toString();
        String wrongSecret = "WrongSecretKey1111111111111111111111111111111111111111111111111111111";
        String token = buildToken(exp, jti, wrongSecret);

        assertThatThrownBy(() -> customJwtDecoder.decode(token))
                .isInstanceOf(JwtException.class);
    }

    @Test
    @DisplayName("Token đã hết hạn → ném JwtException")
    void decode_expiredToken_throwsJwtException() throws Exception {
        Date exp = Date.from(Instant.now().minus(1, ChronoUnit.HOURS));
        String jti = UUID.randomUUID().toString();
        String token = buildToken(exp, jti, SECRET_KEY);

        assertThatThrownBy(() -> customJwtDecoder.decode(token))
                .isInstanceOf(JwtException.class);
    }

    @Test
    @DisplayName("AUTH-01: Token có tokenType=REFRESH khi gọi API tài nguyên → ném JwtException")
    void decode_refreshTokenUsedAsAccessToken_throwsJwtException() throws Exception {
        Date exp = Date.from(Instant.now().plus(1, ChronoUnit.HOURS));
        String jti = UUID.randomUUID().toString();

        JWSHeader header = new JWSHeader(JWSAlgorithm.HS512);
        JWTClaimsSet claims = new JWTClaimsSet.Builder()
                .subject("alice")
                .issueTime(new Date())
                .expirationTime(exp)
                .jwtID(jti)
                .claim("userId", "user-123")
                .claim("tokenType", "REFRESH")
                .build();
        SignedJWT jwt = new SignedJWT(header, claims);
        jwt.sign(new MACSigner(SECRET_KEY.getBytes()));
        String refreshToken = jwt.serialize();

        when(invalidatedTokenRepository.existsById(jti)).thenReturn(false);

        assertThatThrownBy(() -> customJwtDecoder.decode(refreshToken))
                .isInstanceOf(JwtException.class)
                .hasMessageContaining("Refresh token cannot be used as an access token");
    }

    @Test
    @DisplayName("Fail-closed khi User đã bị xóa khỏi DB hoặc Device bị thu hồi/deactivate")
    void decode_missingUserOrRevokedDevice_throwsJwtException() throws Exception {
        UserRepository mockUserRepo = mock(UserRepository.class);
        DeviceRepository mockDeviceRepo = mock(DeviceRepository.class);
        CustomJwtDecoder strictDecoder = new CustomJwtDecoder(
                SECRET_KEY, invalidatedTokenRepository, mockUserRepo, mockDeviceRepo);

        String jti1 = UUID.randomUUID().toString();
        String userToken = buildToken(Date.from(Instant.now().plus(1, ChronoUnit.HOURS)), jti1, SECRET_KEY);
        when(invalidatedTokenRepository.existsById(jti1)).thenReturn(false);
        when(mockUserRepo.findByUsername("alice")).thenReturn(Optional.empty());

        assertThatThrownBy(() -> strictDecoder.decode(userToken))
                .isInstanceOf(JwtException.class)
                .hasMessageContaining("no longer exists");

        String jti2 = UUID.randomUUID().toString();
        JWTClaimsSet devClaims = new JWTClaimsSet.Builder()
                .subject("ESP32_101")
                .issueTime(new Date())
                .expirationTime(Date.from(Instant.now().plus(1, ChronoUnit.HOURS)))
                .jwtID(jti2)
                .claim("deviceId", "dev-101")
                .claim("tokenType", "DEVICE")
                .build();
        SignedJWT devJwt = new SignedJWT(new JWSHeader(JWSAlgorithm.HS512), devClaims);
        devJwt.sign(new MACSigner(SECRET_KEY.getBytes(java.nio.charset.StandardCharsets.UTF_8)));

        when(invalidatedTokenRepository.existsById(jti2)).thenReturn(false);
        when(mockDeviceRepo.findById("dev-101")).thenReturn(Optional.of(
                Device.builder().id("dev-101").isActive(false).build()));

        assertThatThrownBy(() -> strictDecoder.decode(devJwt.serialize()))
                .isInstanceOf(JwtException.class)
                .hasMessageContaining("disabled");
    }
}
