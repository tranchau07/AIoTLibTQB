package com.example.AIoTLibTQB.service;

import com.example.AIoTLibTQB.document.Device;
import com.example.AIoTLibTQB.document.User;
import com.example.AIoTLibTQB.dto.request.DeviceAuthRequest;
import com.example.AIoTLibTQB.dto.request.DeviceRegistrationRequest;
import com.example.AIoTLibTQB.dto.request.DeviceUpdateRequest;
import com.example.AIoTLibTQB.dto.response.AuthenticationResponse;
import com.example.AIoTLibTQB.dto.response.DeviceRegistrationResponse;
import com.example.AIoTLibTQB.dto.response.DeviceResponse;
import com.example.AIoTLibTQB.enums.ErrorCode;
import com.example.AIoTLibTQB.exception.AppException;
import com.example.AIoTLibTQB.repository.DeviceRepository;
import com.example.AIoTLibTQB.repository.UserRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.MockedStatic;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.authentication.TestingAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.Set;

import com.example.AIoTLibTQB.dto.response.PageResponse;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class DeviceServiceTest {

    @Mock DeviceRepository deviceRepository;
    @Mock PasswordEncoder passwordEncoder;
    @Mock AuthenticationService authenticationService;
    @Mock UserRepository userRepository;
    @Mock DiscoveredDeviceService discoveredDeviceService;
    @Mock DeviceMetadataCache deviceMetadataCache;
    @Mock AlertService alertService;

    @InjectMocks DeviceService deviceService;

    @BeforeEach
    void setUpDefaultAuth() {
        SecurityContextHolder.getContext().setAuthentication(
                new TestingAuthenticationToken("admin_test", "n/a", "ADMIN", "VIEW_ALL_ZONES")
        );
    }

    @AfterEach
    void tearDownDefaultAuth() {
        SecurityContextHolder.clearContext();
    }

    private Device buildDevice(String id, String hardwareId, String zoneId) {
        return Device.builder()
                .id(id)
                .name("Node Test")
                .hardwareId(hardwareId)
                .zoneId(zoneId)
                .deviceType("SENSOR_NODE")
                .apiKeyHash("hashed-key")
                .isActive(true)
                .lastSeenAt(Instant.now())
                .build();
    }

    @Nested
    @DisplayName("register()")
    class RegisterTests {

        @Test
        @DisplayName("Đăng ký mới thành công → trả về rawApiKey")
        void register_newDevice_returnsRawKey() {
            DeviceRegistrationRequest request = DeviceRegistrationRequest.builder()
                    .name("Node P411")
                    .hardwareId("ESP32_TQB_P411_01")
                    .zoneId("P411")
                    .deviceType("SENSOR_NODE")
                    .build();

            when(deviceRepository.findByHardwareId("ESP32_TQB_P411_01")).thenReturn(Optional.empty());
            when(passwordEncoder.encode(anyString())).thenReturn("hashed-key");
            when(deviceRepository.save(any(Device.class))).thenAnswer(inv -> {
                Device d = inv.getArgument(0);
                d.setId("dev-001");
                return d;
            });

            DeviceRegistrationResponse res = deviceService.register(request);

            assertThat(res.getId()).isEqualTo("dev-001");
            assertThat(res.getHardwareId()).isEqualTo("ESP32_TQB_P411_01");
            assertThat(res.getRawApiKey()).isNotBlank();
            assertThat(res.isAlreadyExisted()).isFalse();
            verify(deviceRepository).save(any(Device.class));
        }

        @Test
        @DisplayName("Thiết bị đã tồn tại → trả về device cũ, rawApiKey null")
        void register_existingDevice_returnsNullKey() {
            Device existing = buildDevice("dev-001", "ESP32_TQB_P411_01", "P411");
            DeviceRegistrationRequest request = DeviceRegistrationRequest.builder()
                    .hardwareId("ESP32_TQB_P411_01")
                    .build();

            when(deviceRepository.findByHardwareId("ESP32_TQB_P411_01")).thenReturn(Optional.of(existing));

            DeviceRegistrationResponse res = deviceService.register(request);

            assertThat(res.getId()).isEqualTo("dev-001");
            assertThat(res.getRawApiKey()).isNull();
            assertThat(res.isAlreadyExisted()).isTrue();
            verify(deviceRepository, never()).save(any());
        }

        @Test
        @DisplayName("DeviceRegistrationRequest từ chối hardwareId chứa dấu hai chấm (:) hoặc ký tự không hợp lệ")
        void hardwareIdValidation_rejectsColonAndAcceptsValidPattern() {
            var validator = jakarta.validation.Validation.buildDefaultValidatorFactory().getValidator();

            DeviceRegistrationRequest invalidReq = DeviceRegistrationRequest.builder()
                    .name("Node Bad")
                    .hardwareId("EC:DA:3B:11:22:33")
                    .zoneId("ZONE_A")
                    .deviceType("ESP32_S3")
                    .build();
            var invalidViolations = validator.validate(invalidReq);
            assertThat(invalidViolations).anyMatch(v -> "INVALID_HARDWARE_ID".equals(v.getMessage()));

            DeviceRegistrationRequest validReq = DeviceRegistrationRequest.builder()
                    .name("Node Good")
                    .hardwareId("ESP32_TQB_P411-01.a")
                    .zoneId("ZONE_A")
                    .deviceType("ESP32_S3")
                    .build();
            assertThat(validator.validate(validReq)).isEmpty();
        }
    }

    @Nested
    @DisplayName("update()")
    class UpdateTests {

        @Test
        @DisplayName("Cập nhật thông tin thiết bị (tên, zoneId) thành công")
        void update_success() {
            Device existing = buildDevice("dev-001", "ESP32_TQB_P411_01", "P411");
            DeviceUpdateRequest request = DeviceUpdateRequest.builder()
                    .name("Node Cửa sổ P124")
                    .zoneId("P124")
                    .location("Cửa sổ hướng Đông")
                    .deviceType("NOISE_MONITOR")
                    .build();

            when(deviceRepository.findById("dev-001")).thenReturn(Optional.of(existing));
            when(deviceRepository.save(any(Device.class))).thenAnswer(inv -> inv.getArgument(0));

            DeviceResponse res = deviceService.update("dev-001", request);

            assertThat(res.getName()).isEqualTo("Node Cửa sổ P124");
            assertThat(res.getZoneId()).isEqualTo("P124");
            assertThat(res.getLocation()).isEqualTo("Cửa sổ hướng Đông");
            assertThat(res.getDeviceType()).isEqualTo("NOISE_MONITOR");
            verify(deviceRepository).save(existing);
        }
    }

    @Nested
    @DisplayName("getByZone() — Zone Scoping")
    class GetByZoneTests {

        @Test
        @DisplayName("Tài khoản có VIEW_ALL_ZONES được xem bất kỳ zone nào")
        void getByZone_admin_success() {
            Device d = buildDevice("dev-001", "EC:DA:3B:11:22:33", "P411");
            when(deviceRepository.findByZoneId("P411")).thenReturn(List.of(d));

            Authentication auth = mock(Authentication.class);
            SecurityContext ctx = mock(SecurityContext.class);
            doReturn(List.of(new SimpleGrantedAuthority("VIEW_ALL_ZONES"))).when(auth).getAuthorities();
            when(ctx.getAuthentication()).thenReturn(auth);

            try (MockedStatic<SecurityContextHolder> holder = mockStatic(SecurityContextHolder.class)) {
                holder.when(SecurityContextHolder::getContext).thenReturn(ctx);

                List<DeviceResponse> list = deviceService.getByZone("P411");
                assertThat(list).hasSize(1);
                assertThat(list.get(0).getZoneId()).isEqualTo("P411");
                verify(userRepository, never()).findByUsername(any());
            }
        }

        @Test
        @DisplayName("ZONE_MANAGER có assignedZones chứa zoneId → được xem")
        void getByZone_zoneManagerAllowed_success() {
            Device d = buildDevice("dev-001", "EC:DA:3B:11:22:33", "P411");
            User manager = User.builder()
                    .username("zm_user")
                    .assignedZones(Set.of("P411", "P111"))
                    .build();

            when(deviceRepository.findByZoneId("P411")).thenReturn(List.of(d));

            Authentication auth = mock(Authentication.class);
            SecurityContext ctx = mock(SecurityContext.class);
            doReturn(List.of(new SimpleGrantedAuthority("ZONE_MANAGER"))).when(auth).getAuthorities();
            when(auth.getName()).thenReturn("zm_user");
            when(ctx.getAuthentication()).thenReturn(auth);

            try (MockedStatic<SecurityContextHolder> holder = mockStatic(SecurityContextHolder.class)) {
                holder.when(SecurityContextHolder::getContext).thenReturn(ctx);
                when(userRepository.findByUsername("zm_user")).thenReturn(Optional.of(manager));

                List<DeviceResponse> list = deviceService.getByZone("P411");
                assertThat(list).hasSize(1);
            }
        }

        @Test
        @DisplayName("ZONE_MANAGER không được phân công zoneId → ZONE_ACCESS_DENIED")
        void getByZone_zoneManagerDenied_throwsException() {
            User manager = User.builder()
                    .username("zm_user")
                    .assignedZones(Set.of("P111"))
                    .build();

            Authentication auth = mock(Authentication.class);
            SecurityContext ctx = mock(SecurityContext.class);
            doReturn(List.of(new SimpleGrantedAuthority("ZONE_MANAGER"))).when(auth).getAuthorities();
            when(auth.getName()).thenReturn("zm_user");
            when(ctx.getAuthentication()).thenReturn(auth);

            try (MockedStatic<SecurityContextHolder> holder = mockStatic(SecurityContextHolder.class)) {
                holder.when(SecurityContextHolder::getContext).thenReturn(ctx);
                when(userRepository.findByUsername("zm_user")).thenReturn(Optional.of(manager));

                assertThatThrownBy(() -> deviceService.getByZone("P411"))
                        .isInstanceOf(AppException.class)
                        .extracting(e -> ((AppException) e).getErrorCode())
                        .isEqualTo(ErrorCode.ZONE_ACCESS_DENIED);
            }
        }
    }

    @Nested
    @DisplayName("updateLastSeen()")
    class HeartbeatTests {

        @Test
        @DisplayName("Cập nhật lastSeenAt, chuyển ONLINE, gỡ watchdog/offline alert và invalidate cache")
        void updateLastSeen_updatesTimestamp() {
            Device d = buildDevice("dev-001", "ESP32_TQB_P411_01", "P411");
            d.setConnectionState("OFFLINE");
            when(deviceRepository.findById("dev-001")).thenReturn(Optional.of(d));
            DeviceWatchdogService mockWatchdog = mock(DeviceWatchdogService.class);
            deviceService.setDeviceWatchdogService(mockWatchdog);

            deviceService.updateLastSeen("dev-001");

            verify(deviceRepository).save(d);
            assertThat(d.getLastSeenAt()).isNotNull();
            assertThat(d.getConnectionState()).isEqualTo("ONLINE");
            verify(mockWatchdog).removeOfflineDevice("ESP32_TQB_P411_01");
            verify(alertService).resolveDeviceOfflineAlert("ESP32_TQB_P411_01");
            verify(deviceMetadataCache).invalidate("ESP32_TQB_P411_01");
        }

        @Test
        @DisplayName("getById() - Thiết bị có connectionState=OFFLINE thì online luôn là false (H1)")
        void getById_offlineDevice_returnsOnlineFalse() {
            Device d = buildDevice("dev-offline", "EC:DA:3B:11:22:33", "P411");
            d.setConnectionState("OFFLINE");
            d.setLastSeenAt(Instant.now());
            when(deviceRepository.findById("dev-offline")).thenReturn(Optional.of(d));

            DeviceResponse response = deviceService.getById("dev-offline");
            assertThat(response.isOnline()).isFalse();
            assertThat(response.getConnectionState()).isEqualTo("OFFLINE");
        }

        @Test
        @DisplayName("getById() - Ánh xạ đúng lastWifiRssi từ Device sang DeviceResponse")
        void getById_mapsLastWifiRssi() {
            Device d = buildDevice("dev-rssi", "EC:DA:3B:11:22:44", "P411");
            d.setLastWifiRssi(-79);
            when(deviceRepository.findById("dev-rssi")).thenReturn(Optional.of(d));

            DeviceResponse response = deviceService.getById("dev-rssi");
            assertThat(response.getLastWifiRssi()).isEqualTo(-79);
        }
    }

    @Nested
    @DisplayName("Cache Invalidation & Pagination")
    class OperationAndCacheTests {

        @Test
        @DisplayName("update() - Thành công và gọi deviceMetadataCache.invalidate")
        void update_success_invalidatesCache() {
            Device d = buildDevice("dev-001", "HW-001", "Z1");
            when(deviceRepository.findById("dev-001")).thenReturn(Optional.of(d));
            when(deviceRepository.save(any(Device.class))).thenAnswer(inv -> inv.getArgument(0));

            DeviceUpdateRequest req = DeviceUpdateRequest.builder()
                    .name("New Name")
                    .roomId("room-123")
                    .build();

            DeviceResponse res = deviceService.update("dev-001", req);

            assertThat(res.getName()).isEqualTo("New Name");
            assertThat(res.getRoomId()).isEqualTo("room-123");
            verify(deviceMetadataCache).invalidate("HW-001");
        }

        @Test
        @DisplayName("toggleStatus() - Thành công và gọi deviceMetadataCache.invalidate")
        void toggleStatus_success_invalidatesCache() {
            Device d = buildDevice("dev-001", "HW-001", "Z1");
            when(deviceRepository.findById("dev-001")).thenReturn(Optional.of(d));
            when(deviceRepository.save(any(Device.class))).thenAnswer(inv -> inv.getArgument(0));

            DeviceResponse res = deviceService.toggleStatus("dev-001", false);

            assertThat(res.isActive()).isFalse();
            verify(deviceMetadataCache).invalidate("HW-001");
        }

        @Test
        @DisplayName("delete() - Thành công và gọi deviceMetadataCache.invalidate")
        void delete_success_invalidatesCache() {
            Device d = buildDevice("dev-001", "HW-001", "Z1");
            when(deviceRepository.findById("dev-001")).thenReturn(Optional.of(d));

            deviceService.delete("dev-001");

            verify(deviceRepository).deleteById("dev-001");
            verify(deviceMetadataCache).invalidate("HW-001");
            verify(alertService).resolveActiveAlertsForDevice("dev-001", "HW-001");
        }

        @Test
        @DisplayName("toggleStatus() - Chỉ đóng cảnh báo khi deactivate (active=false), không đóng khi kích hoạt lại (active=true)")
        void toggleStatus_resolvesAlertsOnlyWhenDeactivating() {
            Device d = buildDevice("dev-001", "HW-001", "Z1");
            when(deviceRepository.findById("dev-001")).thenReturn(Optional.of(d));
            when(deviceRepository.save(any(Device.class))).thenAnswer(inv -> inv.getArgument(0));

            deviceService.toggleStatus("dev-001", true);
            verify(alertService, never()).resolveActiveAlertsForDevice(any(), any());

            deviceService.toggleStatus("dev-001", false);
            verify(alertService, times(1)).resolveActiveAlertsForDevice("dev-001", "HW-001");
        }

        @Test
        @DisplayName("getAll() - Phân trang PageResponse chuẩn")
        void getAll_paginated_success() {
            Device d1 = buildDevice("dev-1", "HW-1", "Z1");
            Device d2 = buildDevice("dev-2", "HW-2", "Z1");
            Pageable pageable = PageRequest.of(0, 10);
            Page<Device> page = new PageImpl<>(List.of(d1, d2), pageable, 2);

            when(deviceRepository.findAll(pageable)).thenReturn(page);

            PageResponse<DeviceResponse> res = deviceService.getAll(pageable, null, null);

            assertThat(res.getContent()).hasSize(2);
            assertThat(res.getTotalElements()).isEqualTo(2);
            assertThat(res.getPage()).isEqualTo(0);
            assertThat(res.getSize()).isEqualTo(10);
        }
    }

    @Nested
    @DisplayName("Canonical Zone Validation (QA-02 / ErrorCode 3009) & Scoped Read")
    class CanonicalZoneValidationTests {

        private ZoneAccessService buildStrictZoneAccessService() {
            var props = new com.example.AIoTLibTQB.configuration.ZoneProperties();
            var zA = new com.example.AIoTLibTQB.configuration.ZoneProperties.ZoneDefinition();
            zA.setId("ZONE_A");
            zA.setName("Phòng đọc & Cánh Tây");
            props.setDefinitions(List.of(zA));
            return new ZoneAccessService(userRepository, deviceRepository, props);
        }

        @Test
        @DisplayName("register() với ZONE_FLOOR_1 bị từ chối bằng ErrorCode 3009 (ZONE_ID_INVALID)")
        void register_legacyZoneFloor_throws3009() {
            DeviceService strictService = new DeviceService(
                    deviceRepository, passwordEncoder, authenticationService,
                    userRepository, discoveredDeviceService, deviceMetadataCache,
                    alertService, buildStrictZoneAccessService()
            );

            DeviceRegistrationRequest request = DeviceRegistrationRequest.builder()
                    .name("Node Legacy")
                    .hardwareId("ESP32_TQB_LEGACY_01")
                    .zoneId("ZONE_FLOOR_1")
                    .deviceType("ESP32_MULTI_SENSOR")
                    .build();

            assertThatThrownBy(() -> strictService.register(request))
                    .isInstanceOf(AppException.class)
                    .extracting(e -> ((AppException) e).getErrorCode())
                    .satisfies(ec -> {
                        assertThat(ec).isEqualTo(ErrorCode.ZONE_ID_INVALID);
                        assertThat(ec.getCode()).isEqualTo(3009);
                    });
            verify(deviceRepository, never()).save(any());
        }

        @Test
        @DisplayName("update() với ZONE_FLOOR_2 bị từ chối bằng ErrorCode 3009 (ZONE_ID_INVALID)")
        void update_legacyZoneFloor_throws3009() {
            DeviceService strictService = new DeviceService(
                    deviceRepository, passwordEncoder, authenticationService,
                    userRepository, discoveredDeviceService, deviceMetadataCache,
                    alertService, buildStrictZoneAccessService()
            );
            Device existing = buildDevice("dev-1", "HW-1", "ZONE_A");
            when(deviceRepository.findById("dev-1")).thenReturn(Optional.of(existing));

            DeviceUpdateRequest request = DeviceUpdateRequest.builder()
                    .zoneId("ZONE_FLOOR_2")
                    .build();

            assertThatThrownBy(() -> strictService.update("dev-1", request))
                    .isInstanceOf(AppException.class)
                    .extracting(e -> ((AppException) e).getErrorCode())
                    .satisfies(ec -> {
                        assertThat(ec).isEqualTo(ErrorCode.ZONE_ID_INVALID);
                        assertThat(ec.getCode()).isEqualTo(3009);
                    });
            verify(deviceRepository, never()).save(any());
        }

        @Test
        @DisplayName("MAINTENANCE thiếu VIEW_ALL_ZONES bị chặn khi đọc getByZone ngoài assignedZones")
        void getByZone_maintenanceDeniedOutsideAssignedZones() {
            User maintainer = User.builder().username("ktv").assignedZones(Set.of("ZONE_A")).build();
            Authentication auth = mock(Authentication.class);
            SecurityContext ctx = mock(SecurityContext.class);
            doReturn(List.of(new SimpleGrantedAuthority("VIEW_DEVICE_STATUS"))).when(auth).getAuthorities();
            when(auth.getName()).thenReturn("ktv");
            when(ctx.getAuthentication()).thenReturn(auth);

            try (MockedStatic<SecurityContextHolder> holder = mockStatic(SecurityContextHolder.class)) {
                holder.when(SecurityContextHolder::getContext).thenReturn(ctx);
                when(userRepository.findByUsername("ktv")).thenReturn(Optional.of(maintainer));

                assertThatThrownBy(() -> deviceService.getByZone("ZONE_B"))
                        .isInstanceOf(AppException.class)
                        .extracting(e -> ((AppException) e).getErrorCode())
                        .isEqualTo(ErrorCode.ZONE_ACCESS_DENIED);
            }
        }

        @Test
        @DisplayName("Write Zone ABAC: user thiếu VIEW_ALL_ZONES bị chặn khi register/update/toggleStatus/delete ngoài assignedZones")
        void writeOperations_enforceZoneAccessControl() {
            User scoped = User.builder().username("zone_ops").assignedZones(Set.of("ZONE_A")).build();
            when(userRepository.findByUsername("zone_ops")).thenReturn(Optional.of(scoped));
            SecurityContextHolder.getContext().setAuthentication(
                    new TestingAuthenticationToken("zone_ops", "n/a", "MANAGE_DEVICES")
            );

            Device zoneBDevice = buildDevice("dev-b", "ESP32_TQB_B1", "ZONE_B");
            when(deviceRepository.findById("dev-b")).thenReturn(Optional.of(zoneBDevice));

            DeviceRegistrationRequest reqZoneB = DeviceRegistrationRequest.builder()
                    .name("Node B")
                    .hardwareId("ESP32_TQB_B2")
                    .zoneId("ZONE_B")
                    .deviceType("ESP32_S3")
                    .build();
            when(deviceRepository.findByHardwareId("ESP32_TQB_B2")).thenReturn(Optional.empty());

            assertThatThrownBy(() -> deviceService.register(reqZoneB))
                    .isInstanceOf(AppException.class)
                    .extracting(e -> ((AppException) e).getErrorCode())
                    .isEqualTo(ErrorCode.ZONE_ACCESS_DENIED);

            assertThatThrownBy(() -> deviceService.update("dev-b", DeviceUpdateRequest.builder().name("Hacked").build()))
                    .isInstanceOf(AppException.class)
                    .extracting(e -> ((AppException) e).getErrorCode())
                    .isEqualTo(ErrorCode.ZONE_ACCESS_DENIED);

            assertThatThrownBy(() -> deviceService.toggleStatus("dev-b", false))
                    .isInstanceOf(AppException.class)
                    .extracting(e -> ((AppException) e).getErrorCode())
                    .isEqualTo(ErrorCode.ZONE_ACCESS_DENIED);

            assertThatThrownBy(() -> deviceService.delete("dev-b"))
                    .isInstanceOf(AppException.class)
                    .extracting(e -> ((AppException) e).getErrorCode())
                    .isEqualTo(ErrorCode.ZONE_ACCESS_DENIED);
        }

        @Test
        @DisplayName("getAll() hỗ trợ lọc theo search và status (online/offline/weak-wifi)")
        void getAll_withSearchAndStatusFilters() {
            Device onlineStrong = buildDevice("d1", "ESP32_P411_01", "ZONE_A");
            onlineStrong.setName("Trạm đọc 411");
            onlineStrong.setLastWifiRssi(-55);

            Device weakWifi = buildDevice("d2", "ESP32_P411_02", "ZONE_A");
            weakWifi.setName("Trạm cửa sổ");
            weakWifi.setLastWifiRssi(-82);

            Device offlineDev = buildDevice("d3", "ESP32_P124_01", "ZONE_A");
            offlineDev.setName("Trạm hành lang");
            offlineDev.setConnectionState("OFFLINE");

            when(deviceRepository.findAll()).thenReturn(List.of(onlineStrong, weakWifi, offlineDev));

            PageResponse<DeviceResponse> weakOnly = deviceService.getAll(PageRequest.of(0, 10), null, null, null, "weak-wifi");
            assertThat(weakOnly.getContent()).extracting(DeviceResponse::getId).containsExactly("d2");

            PageResponse<DeviceResponse> searchMatch = deviceService.getAll(PageRequest.of(0, 10), null, null, "P411_01", null);
            assertThat(searchMatch.getContent()).extracting(DeviceResponse::getId).containsExactly("d1");
        }
    }
}
