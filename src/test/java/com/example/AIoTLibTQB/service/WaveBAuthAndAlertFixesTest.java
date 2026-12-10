package com.example.AIoTLibTQB.service;

import com.example.AIoTLibTQB.configuration.CustomJwtDecoder;
import com.example.AIoTLibTQB.configuration.RateLimitFilter;
import com.example.AIoTLibTQB.document.Alert;
import com.example.AIoTLibTQB.document.Device;
import com.example.AIoTLibTQB.document.Permission;
import com.example.AIoTLibTQB.document.Role;
import com.example.AIoTLibTQB.document.User;
import com.example.AIoTLibTQB.dto.mqtt.TelemetryPayload;
import com.example.AIoTLibTQB.dto.request.AlertWorkflowUpdateRequest;
import com.example.AIoTLibTQB.dto.request.RoleRequest;
import com.example.AIoTLibTQB.dto.request.UserCreationRequest;
import com.example.AIoTLibTQB.dto.request.UserStatusRequest;
import com.example.AIoTLibTQB.dto.request.UserUpdateRequest;
import com.example.AIoTLibTQB.dto.response.AlertResponse;
import com.example.AIoTLibTQB.dto.response.PageResponse;
import com.example.AIoTLibTQB.enums.AlertSeverity;
import com.example.AIoTLibTQB.enums.AlertStatus;
import com.example.AIoTLibTQB.enums.AlertType;
import com.example.AIoTLibTQB.enums.AlertWorkflowStatus;
import com.example.AIoTLibTQB.enums.ErrorCode;
import com.example.AIoTLibTQB.exception.AppException;
import com.example.AIoTLibTQB.mapper.RoleMapper;
import com.example.AIoTLibTQB.mapper.UserMapper;
import com.example.AIoTLibTQB.repository.AlertRepository;
import com.example.AIoTLibTQB.repository.DeviceRepository;
import com.example.AIoTLibTQB.repository.InvalidatedTokenRepository;
import com.example.AIoTLibTQB.repository.PermissionRepository;
import com.example.AIoTLibTQB.repository.RoleRepository;
import com.example.AIoTLibTQB.repository.RoomRepository;
import com.example.AIoTLibTQB.repository.UserRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.JWSHeader;
import com.nimbusds.jose.crypto.MACSigner;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.SignedJWT;
import jakarta.servlet.FilterChain;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtException;

import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.Date;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class WaveBAuthAndAlertFixesTest {

    private static final String SECRET =
            "Nfs1Gek09tLDLYg2bvUp7xgze89R1HILTVfe6beqFvEkSk9C68mtqE0xkFxrPrCi";

    private static final class MutableClock extends Clock {
        private Instant instant;

        MutableClock(Instant initial) {
            this.instant = initial;
        }

        void advance(Duration duration) {
            this.instant = this.instant.plus(duration);
        }

        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return instant;
        }
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
    }

    private String signUserAccessToken(String username, Instant issuedAt) throws Exception {
        JWSHeader header = new JWSHeader(JWSAlgorithm.HS512);
        JWTClaimsSet claims = new JWTClaimsSet.Builder()
                .subject(username)
                .issuer("AIoTLibTQB.com")
                .issueTime(Date.from(issuedAt))
                .expirationTime(Date.from(issuedAt.plusSeconds(3600)))
                .jwtID(UUID.randomUUID().toString())
                .claim("scope", "USER")
                .claim("tokenType", "ACCESS")
                .build();
        SignedJWT jwt = new SignedJWT(header, claims);
        jwt.sign(new MACSigner(SECRET.getBytes(StandardCharsets.UTF_8)));
        return jwt.serialize();
    }

    @Test
    void customJwtDecoder_sameSecondAfterCredentialsUpdate_isAcceptedAndEvictInvalidatesImmediately() throws Exception {
        InvalidatedTokenRepository tokenRepo = mock(InvalidatedTokenRepository.class);
        UserRepository userRepo = mock(UserRepository.class);
        when(tokenRepo.existsById(any())).thenReturn(false);

        Instant nowWholeSec = Instant.now().truncatedTo(java.time.temporal.ChronoUnit.SECONDS);
        User activeUser = User.builder()
                .id("u-1")
                .username("alice")
                .isActive(true)
                .credentialsUpdatedAt(nowWholeSec.plusMillis(450))
                .build();
        User disabledUser = User.builder()
                .id("u-1")
                .username("alice")
                .isActive(false)
                .credentialsUpdatedAt(nowWholeSec.plusSeconds(1))
                .build();

        when(userRepo.findByUsername("alice"))
                .thenReturn(Optional.of(activeUser))
                .thenReturn(Optional.of(disabledUser));

        CustomJwtDecoder decoder = new CustomJwtDecoder(SECRET, tokenRepo, userRepo, null);
        String token = signUserAccessToken("alice", nowWholeSec.plusMillis(700));

        Jwt decoded = decoder.decode(token);
        assertThat(decoded.getSubject()).isEqualTo("alice");

        decoder.evictUser("alice");
        assertThatThrownBy(() -> decoder.decode(token)).isInstanceOf(JwtException.class);
    }

    @Test
    void userService_rejectsUnknownRolesAndMultibyteLongPasswordAndLastActiveAdmin() {
        UserRepository userRepo = mock(UserRepository.class);
        UserMapper userMapper = mock(UserMapper.class);
        PasswordEncoder encoder = mock(PasswordEncoder.class);
        RoleRepository roleRepo = mock(RoleRepository.class);
        UserService userService = new UserService(userRepo, userMapper, encoder, roleRepo);

        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(
                        "admin",
                        "n/a",
                        List.of(new SimpleGrantedAuthority("ADMIN"), new SimpleGrantedAuthority("MANAGE_USERS"))
                )
        );

        String longVietnamesePwd = "MậtKhẩuThưViệnTạQuangBửuSiêuDàiVượtQuáGiớiHạnBảyMươiHaiByte";
        when(userRepo.existsByUsername("newstaff")).thenReturn(false);
        assertThatThrownBy(() -> userService.create(UserCreationRequest.builder()
                .username("newstaff")
                .password(longVietnamesePwd)
                .build()))
                .isInstanceOf(AppException.class)
                .extracting(e -> ((AppException) e).getErrorCode())
                .isEqualTo(ErrorCode.PASSWORD_TOO_LONG);

        User target = User.builder().id("u-2").username("staff1").isActive(true).build();
        when(userRepo.findById("u-2")).thenReturn(Optional.of(target));
        when(roleRepo.findAllById(List.of("NON_EXISTENT"))).thenReturn(List.of());
        assertThatThrownBy(() -> userService.update(
                UserUpdateRequest.builder().roles(List.of("NON_EXISTENT")).build(),
                "u-2"
        ))
                .isInstanceOf(AppException.class)
                .extracting(e -> ((AppException) e).getErrorCode())
                .isEqualTo(ErrorCode.ROLE_NOT_EXISTED);

        Role adminRole = Role.builder().name("ADMIN").build();
        User soleAdmin = User.builder().id("u-admin").username("other_admin").isActive(true).roles(Set.of(adminRole)).build();
        when(userRepo.findById("u-admin")).thenReturn(Optional.of(soleAdmin));
        when(userRepo.findByRolesName("ADMIN")).thenReturn(List.of(soleAdmin));
        assertThatThrownBy(() -> userService.toggleStatus("u-admin", new UserStatusRequest(false)))
                .isInstanceOf(AppException.class)
                .extracting(e -> ((AppException) e).getErrorCode())
                .isEqualTo(ErrorCode.LAST_ACTIVE_ADMIN);
    }

    @Test
    void roleService_rejectsUnknownPermissions() {
        RoleRepository roleRepo = mock(RoleRepository.class);
        PermissionRepository permRepo = mock(PermissionRepository.class);
        UserRepository userRepo = mock(UserRepository.class);
        RoleMapper roleMapper = mock(RoleMapper.class);
        MongoTemplate mongoTemplate = mock(MongoTemplate.class);
        RoleService roleService = new RoleService(roleRepo, permRepo, userRepo, roleMapper, mongoTemplate);

        Role existing = Role.builder().name("CUSTOM").build();
        when(roleRepo.findById("CUSTOM")).thenReturn(Optional.of(existing));
        when(permRepo.findAllById(Set.of("FAKE_PERM"))).thenReturn(List.of());

        assertThatThrownBy(() -> roleService.update("custom", RoleRequest.builder()
                .permissions(Set.of("FAKE_PERM"))
                .build()))
                .isInstanceOf(AppException.class)
                .extracting(e -> ((AppException) e).getErrorCode())
                .isEqualTo(ErrorCode.PERMISSION_NOT_EXISTED);
    }

    @Test
    void alertService_emptyPageHasZeroTotalPages_andBackwardWorkflowThrowsConflict() {
        AlertRepository alertRepo = mock(AlertRepository.class);
        RealtimePublisher publisher = mock(RealtimePublisher.class);
        AlertRuleEngine engine = mock(AlertRuleEngine.class);
        MongoTemplate mongoTemplate = mock(MongoTemplate.class);
        Clock fixedClock = Clock.fixed(Instant.parse("2026-12-10T04:00:00Z"), ZoneOffset.UTC);

        AlertServiceImpl service = new AlertServiceImpl(alertRepo, publisher, engine, mongoTemplate, fixedClock);
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(
                        "admin", "n/a", List.of(new SimpleGrantedAuthority("VIEW_ALL_ZONES"))
                )
        );

        when(mongoTemplate.count(any(Query.class), eq(Alert.class))).thenReturn(0L);
        when(mongoTemplate.find(any(Query.class), eq(Alert.class))).thenReturn(List.of());

        PageResponse<AlertResponse> emptyPage = service.getAlerts(null, null, null, PageRequest.of(0, 10));
        assertThat(emptyPage.getTotalElements()).isZero();
        assertThat(emptyPage.getTotalPages()).isZero();
        assertThat(emptyPage.isLast()).isTrue();

        Alert inProgress = Alert.builder()
                .id("a-inprog")
                .status(AlertStatus.ACKNOWLEDGED)
                .workflowStatus(AlertWorkflowStatus.IN_PROGRESS)
                .build();
        when(alertRepo.findById("a-inprog")).thenReturn(Optional.of(inProgress));

        assertThatThrownBy(() -> service.updateAlertWorkflow(
                "a-inprog",
                AlertWorkflowUpdateRequest.builder().workflowStatus(AlertWorkflowStatus.NEW).build(),
                "staff"
        ))
                .isInstanceOf(AppException.class)
                .extracting(e -> ((AppException) e).getErrorCode())
                .isEqualTo(ErrorCode.RESOURCE_CONFLICT);
    }

    @Test
    void alertRuleEngine_prolongedDeadbandHoverCancelsPending() {
        AlertRepository alertRepo = mock(AlertRepository.class);
        RealtimePublisher publisher = mock(RealtimePublisher.class);
        MutableClock clock = new MutableClock(Instant.parse("2026-12-10T04:00:00Z"));
        AlertRuleEngine engine = new AlertRuleEngine(alertRepo, publisher, clock);

        TelemetryPayload.TelemetryData breach = TelemetryPayload.TelemetryData.builder()
                .environment(TelemetryPayload.EnvironmentData.builder().temperature(33.0).build())
                .build();
        TelemetryPayload.TelemetryData inDeadband = TelemetryPayload.TelemetryData.builder()
                .environment(TelemetryPayload.EnvironmentData.builder().temperature(31.6).build())
                .build();

        engine.evaluateTelemetry("dev-1", "HW-1", "room-1", "ZONE_A", breach);
        assertThat(engine.getFsmMap().get("dev-1:TEMPERATURE")).isNotNull();
        assertThat(engine.getFsmMap().get("dev-1:TEMPERATURE").getStatus()).isEqualTo(AlertStatus.PENDING);

        clock.advance(Duration.ofSeconds(10));
        engine.evaluateTelemetry("dev-1", "HW-1", "room-1", "ZONE_A", inDeadband);
        assertThat(engine.getFsmMap().get("dev-1:TEMPERATURE")).isNotNull();

        clock.advance(Duration.ofSeconds(35));
        engine.evaluateTelemetry("dev-1", "HW-1", "room-1", "ZONE_A", inDeadband);
        assertThat(engine.getFsmMap().get("dev-1:TEMPERATURE")).isNull();
        verify(alertRepo, never()).save(any());
    }

    @Test
    void alertEmailService_criticalOverridesHighCooldown_andExcludesRegularUsers_andRechecksStatus() {
        JavaMailSender mailSender = mock(JavaMailSender.class);
        UserRepository userRepo = mock(UserRepository.class);
        AlertRepository alertRepo = mock(AlertRepository.class);
        RoomRepository roomRepo = mock(RoomRepository.class);
        MutableClock clock = new MutableClock(Instant.parse("2026-12-10T05:00:00Z"));

        AlertEmailNotificationService emailService = new AlertEmailNotificationService(
                mailSender, userRepo, alertRepo, clock, roomRepo,
                true, "noreply@aiotlibtqb.edu.vn", 30, 10
        );

        Permission viewAlerts = Permission.builder().name("VIEW_ALERTS").build();
        Role staffRole = Role.builder().name("ZONE_MANAGER").permissions(Set.of(viewAlerts)).build();
        Role studentRole = Role.builder().name("USER").permissions(Set.of()).build();

        User manager = User.builder()
                .id("u-mgr").username("mgr_a").email("mgr-a@lib.edu.vn")
                .isActive(true).roles(Set.of(staffRole)).assignedZones(Set.of("ZONE_A")).build();
        User student = User.builder()
                .id("u-stu").username("student_a").email("student@lib.edu.vn")
                .isActive(true).roles(Set.of(studentRole)).assignedZones(Set.of("ZONE_A")).build();
        when(userRepo.findAll()).thenReturn(List.of(manager, student));

        List<String> recipients = emailService.resolveRecipients("ZONE_A");
        assertThat(recipients).containsExactly("mgr-a@lib.edu.vn");

        Alert highAlert = Alert.builder()
                .id("a-high").roomId("room-301").zoneId("ZONE_A")
                .type(AlertType.DEVICE_OFFLINE).severity(AlertSeverity.HIGH)
                .status(AlertStatus.FIRING).startedAt(clock.instant().minus(Duration.ofMinutes(15))).build();
        when(alertRepo.findByStatus(AlertStatus.FIRING)).thenReturn(List.of(highAlert));
        when(alertRepo.findById("a-high")).thenReturn(Optional.of(highAlert));

        emailService.scanUnacknowledgedHighAlerts();
        verify(mailSender, times(1)).send(any(SimpleMailMessage.class));

        clock.advance(Duration.ofMinutes(5));
        Alert criticalAlert = Alert.builder()
                .id("a-crit").roomId("room-301").zoneId("ZONE_A")
                .type(AlertType.NOISE_EXCEEDED).metricType("NOISE_PEAK").severity(AlertSeverity.CRITICAL)
                .status(AlertStatus.FIRING).currentValue(88.0).threshold(85.0).startedAt(clock.instant()).build();
        emailService.onAlertFiredOrEscalated(criticalAlert);
        verify(mailSender, times(2)).send(any(SimpleMailMessage.class));

        Alert alreadyAcked = Alert.builder()
                .id("a-acked").roomId("room-302").zoneId("ZONE_A")
                .type(AlertType.DEVICE_OFFLINE).severity(AlertSeverity.HIGH)
                .status(AlertStatus.FIRING).startedAt(clock.instant().minus(Duration.ofMinutes(15))).build();
        Alert dbAckedSnapshot = Alert.builder()
                .id("a-acked").roomId("room-302").zoneId("ZONE_A")
                .status(AlertStatus.ACKNOWLEDGED).build();
        when(alertRepo.findByStatus(AlertStatus.FIRING)).thenReturn(List.of(alreadyAcked));
        when(alertRepo.findById("a-acked")).thenReturn(Optional.of(dbAckedSnapshot));

        emailService.scanUnacknowledgedHighAlerts();
        verify(mailSender, times(2)).send(any(SimpleMailMessage.class));
    }

    @Test
    void rateLimitFilter_separatesWsHandshakeBucketFromPublicApiBucket() throws Exception {
        RateLimitFilter filter = new RateLimitFilter(new ObjectMapper());
        FilterChain chain = mock(FilterChain.class);

        for (int i = 0; i < 60; i++) {
            MockHttpServletRequest req = new MockHttpServletRequest("GET", "/api/v1/public/rooms");
            req.setServletPath("/api/v1/public/rooms");
            req.setRemoteAddr("198.51.100.77");
            MockHttpServletResponse res = new MockHttpServletResponse();
            filter.doFilter(req, res, chain);
            assertThat(res.getStatus()).isEqualTo(200);
        }

        MockHttpServletRequest wsReq = new MockHttpServletRequest("GET", "/ws-aiot/info");
        wsReq.setServletPath("/ws-aiot/info");
        wsReq.setRemoteAddr("198.51.100.77");
        MockHttpServletResponse wsRes = new MockHttpServletResponse();
        filter.doFilter(wsReq, wsRes, chain);
        assertThat(wsRes.getStatus()).isEqualTo(200);
    }

    @Test
    void deviceWatchdog_evictsLatestTelemetryCacheWhenDeviceGoesOffline() {
        DeviceRepository deviceRepo = mock(DeviceRepository.class);
        MongoTemplate mongoTemplate = mock(MongoTemplate.class);
        AlertService alertService = mock(AlertService.class);
        DeviceMetadataCache metadataCache = mock(DeviceMetadataCache.class);
        LatestTelemetryCache latestCache = mock(LatestTelemetryCache.class);
        Clock fixedClock = Clock.fixed(Instant.parse("2026-12-10T06:00:00Z"), ZoneOffset.UTC);

        DeviceWatchdogService watchdog = new DeviceWatchdogService(
                deviceRepo, mongoTemplate, alertService, metadataCache, fixedClock
        );
        watchdog.setLatestTelemetryCache(latestCache);

        Device staleDevice = Device.builder()
                .id("dev-offline-1")
                .hardwareId("ESP32_OFF_1")
                .roomId("room-301")
                .zoneId("ZONE_A")
                .isActive(true)
                .connectionState("ONLINE")
                .lastSeenAt(fixedClock.instant().minus(Duration.ofMinutes(5)))
                .build();
        when(deviceRepo.findByIsActiveTrueAndLastSeenAtBefore(any())).thenReturn(List.of(staleDevice));
        when(deviceRepo.findByIsActiveTrueAndLastSeenAtIsNull()).thenReturn(List.of());

        watchdog.scanOfflineDevices();

        verify(latestCache).removeDeviceTelemetry("room-301", "dev-offline-1");
        verify(alertService).triggerDeviceOfflineAlert("dev-offline-1", "ESP32_OFF_1", "room-301", "ZONE_A");
    }
}
