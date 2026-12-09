package com.example.AIoTLibTQB.service;

import com.example.AIoTLibTQB.configuration.RateLimitFilter;
import com.example.AIoTLibTQB.configuration.RateLimitProperties;
import com.example.AIoTLibTQB.controller.TelemetryController;
import com.example.AIoTLibTQB.controller.ZoneController;
import com.example.AIoTLibTQB.document.Alert;
import com.example.AIoTLibTQB.document.Device;
import com.example.AIoTLibTQB.document.Point2D;
import com.example.AIoTLibTQB.document.Room;
import com.example.AIoTLibTQB.dto.request.RoomThresholdUpdateRequest;
import com.example.AIoTLibTQB.dto.request.RoomUpdateRequest;
import com.example.AIoTLibTQB.dto.request.UserCreationRequest;
import com.example.AIoTLibTQB.dto.response.ApiResponse;
import com.example.AIoTLibTQB.dto.response.RoomResponse;
import com.example.AIoTLibTQB.dto.response.TelemetryResponse;
import com.example.AIoTLibTQB.dto.response.ZoneResponse;
import com.example.AIoTLibTQB.enums.AlertSeverity;
import com.example.AIoTLibTQB.enums.AlertStatus;
import com.example.AIoTLibTQB.enums.AlertType;
import com.example.AIoTLibTQB.enums.ErrorCode;
import com.example.AIoTLibTQB.enums.RoomType;
import com.example.AIoTLibTQB.exception.AppException;
import com.example.AIoTLibTQB.mapper.UserMapper;
import com.example.AIoTLibTQB.repository.AlertRepository;
import com.example.AIoTLibTQB.repository.DeviceRepository;
import com.example.AIoTLibTQB.repository.RoleRepository;
import com.example.AIoTLibTQB.repository.RoomRepository;
import com.example.AIoTLibTQB.repository.UserRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

class Phase3BackendFixesTest {

    @AfterEach
    void clearSecurityContext() {
        SecurityContextHolder.clearContext();
    }

    @Test
    void getLatestByRooms_combinesCacheAndDbFallbackAndRespectsZoneScope() {
        TelemetryService telemetryService = mock(TelemetryService.class);
        LatestTelemetryCache cache = mock(LatestTelemetryCache.class);
        RoomRepository roomRepo = mock(RoomRepository.class);
        ZoneAccessService zoneAccess = mock(ZoneAccessService.class);

        TelemetryController controller = new TelemetryController(telemetryService);
        controller.setLatestTelemetryCache(cache);
        controller.setRoomRepository(roomRepo);
        controller.setZoneAccessService(zoneAccess);

        Room roomA = Room.builder().id("r-a").zoneId("ZONE_A").build();
        Room roomB = Room.builder().id("r-b").zoneId("ZONE_B").build();
        Room roomA2 = Room.builder().id("r-a2").zoneId("ZONE_A").build();

        TelemetryResponse cachedA = TelemetryResponse.builder().id("t-a").build();
        TelemetryResponse dbA2 = TelemetryResponse.builder().id("t-a2").build();

        when(cache.getAllRoomLatest()).thenReturn(Map.of("r-a", cachedA));
        when(roomRepo.findAllById(any())).thenReturn(List.of(roomA, roomB, roomA2));
        ZoneAccessService.ZoneScope scope = new ZoneAccessService.ZoneScope(false, Set.of("ZONE_A"));
        when(zoneAccess.currentScope()).thenReturn(scope);
        when(zoneAccess.canAccessRoom(roomA)).thenReturn(true);
        when(zoneAccess.canAccessRoom(roomB)).thenReturn(false);
        when(zoneAccess.canAccessRoom(roomA2)).thenReturn(true);
        when(telemetryService.getLatestByRoomIds(List.of("r-a2"))).thenReturn(Map.of("r-a2", dbA2));

        ApiResponse<Map<String, TelemetryResponse>> resp = controller.getLatestByRooms(List.of("r-a", "r-b", "r-a2"));

        assertNotNull(resp.getResult());
        assertEquals(2, resp.getResult().size());
        assertSame(cachedA, resp.getResult().get("r-a"));
        assertSame(dbA2, resp.getResult().get("r-a2"));
        assertFalse(resp.getResult().containsKey("r-b"));
    }

    @Test
    void deviceWatchdog_respectsTwoMinuteGraceForNewlyCreatedDevices() {
        DeviceRepository deviceRepo = mock(DeviceRepository.class);
        MongoTemplate mongoTemplate = mock(MongoTemplate.class);
        AlertService alertService = mock(AlertService.class);
        DeviceMetadataCache metaCache = mock(DeviceMetadataCache.class);
        Instant now = Instant.parse("2026-12-09T10:00:00Z");
        Clock clock = Clock.fixed(now, ZoneOffset.UTC);

        Device newlyCreated = Device.builder()
                .id("d-new")
                .hardwareId("ESP32_NEW_01")
                .roomId("r-1")
                .zoneId("ZONE_A")
                .isActive(true)
                .createdAt(now.minusSeconds(45))
                .build();
        Device oldUnseen = Device.builder()
                .id("d-old")
                .hardwareId("ESP32_OLD_01")
                .roomId("r-1")
                .zoneId("ZONE_A")
                .isActive(true)
                .createdAt(now.minusSeconds(300))
                .build();

        when(deviceRepo.findByIsActiveTrueAndLastSeenAtBefore(any())).thenReturn(List.of());
        when(deviceRepo.findByIsActiveTrueAndLastSeenAtIsNull()).thenReturn(List.of(newlyCreated, oldUnseen));

        DeviceWatchdogService watchdog = new DeviceWatchdogService(deviceRepo, mongoTemplate, alertService, metaCache, clock);
        List<String> offline = watchdog.scanOfflineDevices(now.minusSeconds(120));

        assertEquals(List.of("ESP32_OLD_01"), offline);
        verify(alertService, times(1)).triggerDeviceOfflineAlert("d-old", "ESP32_OLD_01", "r-1", "ZONE_A");
        verify(alertService, never()).triggerDeviceOfflineAlert(eq("d-new"), any(), any(), any());
    }

    @Test
    void roomService_doesNotBackfillHumidityOnStudyRoomAndValidatesStructuralColumns() {
        RoomRepository roomRepo = mock(RoomRepository.class);
        DeviceRepository deviceRepo = mock(DeviceRepository.class);
        RoomService roomService = new RoomService(roomRepo, deviceRepo);

        Room studyRoom = Room.builder()
                .id("r-301")
                .code("TQB_301")
                .name("Room 301")
                .floor(3)
                .type(RoomType.STUDY_ROOM)
                .build();
        when(roomRepo.findById("r-301")).thenReturn(Optional.of(studyRoom));
        when(roomRepo.save(any(Room.class))).thenAnswer(inv -> inv.getArgument(0));

        RoomResponse updated = roomService.updateThresholds("r-301", RoomThresholdUpdateRequest.builder()
                .noiseAvgMax(58.0)
                .noisePeakMax(72.0)
                .build());

        assertNotNull(updated.getThresholds());
        assertEquals(58.0, updated.getThresholds().getNoiseAvgMax());
        assertNotNull(studyRoom.getThresholds());
        assertNull(studyRoom.getThresholds().getHumidityMin());
        assertNull(studyRoom.getThresholds().getHumidityMax());

        AppException colEx = assertThrows(AppException.class, () -> roomService.update("r-301", RoomUpdateRequest.builder()
                .structuralColumns(List.of(Point2D.builder().x(1.5).y(0.5).build()))
                .build()));
        assertEquals(ErrorCode.INVALID_PARAMETER, colEx.getErrorCode());

        AppException boundEx = assertThrows(AppException.class, () -> roomService.updateThresholds("r-301", RoomThresholdUpdateRequest.builder()
                .tempMax(99.0)
                .build()));
        assertEquals(ErrorCode.INVALID_PARAMETER, boundEx.getErrorCode());
    }

    @Test
    void alertRuleEngine_preservesCriticalBlinkOnClaimAndResyncsLedOnReconnect() {
        AlertRepository alertRepo = mock(AlertRepository.class);
        RealtimePublisher realtime = mock(RealtimePublisher.class);
        DeviceCommandPublisher cmdPub = mock(DeviceCommandPublisher.class);
        RoomRepository roomRepo = mock(RoomRepository.class);
        when(roomRepo.findById("r-1")).thenReturn(Optional.of(Room.builder().id("r-1").type(RoomType.STUDY_ROOM).build()));

        AlertRuleEngine engine = new AlertRuleEngine(alertRepo, realtime, Clock.systemUTC(), roomRepo, null, null, cmdPub);

        Alert criticalNoise = Alert.builder()
                .id("a-crit")
                .roomId("r-1")
                .hardwareId("ESP32_TQB_301")
                .type(AlertType.NOISE_EXCEEDED)
                .severity(AlertSeverity.CRITICAL)
                .status(AlertStatus.FIRING)
                .build();
        engine.onClaimInProgress(criticalNoise);
        verify(cmdPub, never()).publishLedState(eq("ESP32_TQB_301"), eq(DeviceCommandPublisher.LED_STAFF_DISPATCHED), any(), any(), any());

        when(alertRepo.findByHardwareIdAndTypeAndStatusIn(eq("ESP32_TQB_301"), eq(AlertType.DEVICE_OFFLINE), any()))
                .thenReturn(List.of());
        engine.resolveDeviceOfflineAlert("ESP32_TQB_301");
        verify(cmdPub).clearDeviceState("ESP32_TQB_301");
        verify(cmdPub).publishLedState(eq("ESP32_TQB_301"), eq(DeviceCommandPublisher.LED_NORMAL), any(), any(), any());
    }

    @Test
    void rateLimitFilter_limitsChangePasswordAndTelemetryBuckets() throws Exception {
        RateLimitFilter filter = new RateLimitFilter(new ObjectMapper(), new RateLimitProperties());

        int changePwdStatus = 200;
        for (int i = 0; i < 11; i++) {
            MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/v1/users/change-password");
            req.setServletPath("/api/v1/users/change-password");
            req.setRemoteAddr("10.10.0.5");
            MockHttpServletResponse res = new MockHttpServletResponse();
            filter.doFilter(req, res, new MockFilterChain());
            changePwdStatus = res.getStatus();
        }
        assertEquals(429, changePwdStatus);

        int bucketStatus = 200;
        for (int i = 0; i < 61; i++) {
            MockHttpServletRequest req = new MockHttpServletRequest("GET", "/api/v1/telemetry/room/r-1/buckets");
            req.setServletPath("/api/v1/telemetry/room/r-1/buckets");
            req.setRemoteAddr("10.10.0.6");
            MockHttpServletResponse res = new MockHttpServletResponse();
            filter.doFilter(req, res, new MockFilterChain());
            bucketStatus = res.getStatus();
        }
        assertEquals(429, bucketStatus);
    }

    @Test
    void zoneController_filtersZonesByCurrentScope() {
        ZoneAccessService zoneAccess = mock(ZoneAccessService.class);
        when(zoneAccess.currentScope()).thenReturn(new ZoneAccessService.ZoneScope(false, Set.of("ZONE_A")));
        when(zoneAccess.listDefinitions()).thenReturn(List.of(
                ZoneResponse.builder().id("ZONE_A").name("Zone A").build(),
                ZoneResponse.builder().id("ZONE_B").name("Zone B").build()
        ));
        ZoneController controller = new ZoneController(zoneAccess);
        List<ZoneResponse> result = controller.getAll().getResult();
        assertEquals(1, result.size());
        assertEquals("ZONE_A", result.get(0).getId());
    }

    @Test
    void userService_blocksNonAdminFromAssigningAdminRole() {
        UserRepository userRepo = mock(UserRepository.class);
        UserMapper userMapper = mock(UserMapper.class);
        PasswordEncoder encoder = mock(PasswordEncoder.class);
        RoleRepository roleRepo = mock(RoleRepository.class);

        when(userRepo.existsByUsername("new_mgr")).thenReturn(false);
        when(userMapper.toUser(any())).thenReturn(new com.example.AIoTLibTQB.document.User());
        when(encoder.encode(any())).thenReturn("hashed");
        when(roleRepo.findById("USER")).thenReturn(Optional.of(com.example.AIoTLibTQB.document.Role.builder().name("USER").build()));

        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(
                        "hr_manager",
                        "n/a",
                        List.of(new SimpleGrantedAuthority("MANAGE_USERS"))
                )
        );

        UserService service = new UserService(userRepo, userMapper, encoder, roleRepo, null);
        UserCreationRequest req = UserCreationRequest.builder()
                .username("new_mgr")
                .password("StrongPass123!")
                .roles(List.of("ADMIN"))
                .build();

        AppException ex = assertThrows(AppException.class, () -> service.create(req));
        assertEquals(ErrorCode.UNAUTHORIZED, ex.getErrorCode());
    }
}
