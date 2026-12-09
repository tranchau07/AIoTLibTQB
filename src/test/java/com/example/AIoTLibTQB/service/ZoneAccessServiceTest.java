package com.example.AIoTLibTQB.service;

import com.example.AIoTLibTQB.configuration.ZoneProperties;
import com.example.AIoTLibTQB.document.Device;
import com.example.AIoTLibTQB.document.User;
import com.example.AIoTLibTQB.enums.ErrorCode;
import com.example.AIoTLibTQB.exception.AppException;
import com.example.AIoTLibTQB.repository.DeviceRepository;
import com.example.AIoTLibTQB.repository.UserRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.authentication.TestingAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;

import java.util.List;
import java.util.Optional;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class ZoneAccessServiceTest {

    @Mock
    UserRepository userRepository;

    @Mock
    DeviceRepository deviceRepository;

    ZoneProperties zoneProperties;
    ZoneAccessService zoneAccessService;

    @BeforeEach
    void setUp() {
        zoneProperties = new ZoneProperties();
        ZoneProperties.ZoneDefinition zoneA = new ZoneProperties.ZoneDefinition();
        zoneA.setId("ZONE_A");
        zoneA.setName("Phòng đọc & Cánh Tây");
        ZoneProperties.ZoneDefinition zoneB = new ZoneProperties.ZoneDefinition();
        zoneB.setId("ZONE_B");
        zoneB.setName("Thảo luận nhóm & Cánh Đông");
        ZoneProperties.ZoneDefinition zoneC = new ZoneProperties.ZoneDefinition();
        zoneC.setId("ZONE_C");
        zoneC.setName("Kho lưu trữ & Phòng truyền thống");
        ZoneProperties.ZoneDefinition zoneHall = new ZoneProperties.ZoneDefinition();
        zoneHall.setId("ZONE_HALL");
        zoneHall.setName("Sảnh trung tâm");
        zoneProperties.setDefinitions(List.of(zoneA, zoneB, zoneC, zoneHall));

        zoneAccessService = new ZoneAccessService(userRepository, deviceRepository, zoneProperties);
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
    }

    @Test
    @DisplayName("scopeFor: VIEW_ALL_ZONES cấp toàn quyền bất kể role và không truy vấn DB")
    void scopeFor_viewAllZonesPermission_grantsFullAccessWithoutDbQuery() {
        var auth = new TestingAuthenticationToken("librarian", "n/a", "LIBRARIAN", "VIEW_ALL_ZONES");

        ZoneAccessService.ZoneScope scope = zoneAccessService.scopeFor(auth);

        assertThat(scope.fullAccess()).isTrue();
        assertThat(scope.allows("ZONE_A")).isTrue();
        assertThat(scope.allows("ZONE_C")).isTrue();
        verifyNoInteractions(userRepository);
    }

    @Test
    @DisplayName("scopeFor: Role ADMIN thiếu VIEW_ALL_ZONES vẫn bị giới hạn theo assignedZones")
    void scopeFor_bareAdminWithoutViewAllZones_doesNotBypass() {
        User bareAdmin = User.builder().username("bare_admin").assignedZones(Set.of("ZONE_A")).build();
        when(userRepository.findByUsername("bare_admin")).thenReturn(Optional.of(bareAdmin));
        var auth = new TestingAuthenticationToken("bare_admin", "n/a", "ADMIN");

        ZoneAccessService.ZoneScope scope = zoneAccessService.scopeFor(auth);

        assertThat(scope.fullAccess()).isFalse();
        assertThat(scope.allows("ZONE_A")).isTrue();
        assertThat(scope.allows("ZONE_B")).isFalse();
    }

    @Test
    @DisplayName("assertRoom & assertDevice: Kiểm tra phạm vi theo thiết bị thuộc phòng")
    void assertRoomAndDevice_enforcesAssignedZones() {
        User tech = User.builder().username("tech").assignedZones(Set.of("ZONE_A")).build();
        when(userRepository.findByUsername("tech")).thenReturn(Optional.of(tech));
        SecurityContextHolder.getContext().setAuthentication(
                new TestingAuthenticationToken("tech", "n/a", "VIEW_DEVICE_STATUS")
        );

        Device devA = Device.builder().id("d-a").zoneId("ZONE_A").build();
        Device devB = Device.builder().id("d-b").zoneId("ZONE_B").build();
        when(deviceRepository.findByRoomId("room-1")).thenReturn(List.of(devA));
        when(deviceRepository.findByRoomId("room-2")).thenReturn(List.of(devB));

        zoneAccessService.assertDevice(devA);
        zoneAccessService.assertRoom("room-1");

        assertThatThrownBy(() -> zoneAccessService.assertDevice(devB))
                .isInstanceOf(AppException.class)
                .extracting(e -> ((AppException) e).getErrorCode())
                .isEqualTo(ErrorCode.ZONE_ACCESS_DENIED);

        assertThatThrownBy(() -> zoneAccessService.assertRoom("room-2"))
                .isInstanceOf(AppException.class)
                .extracting(e -> ((AppException) e).getErrorCode())
                .isEqualTo(ErrorCode.ZONE_ACCESS_DENIED);
    }

    @Test
    @DisplayName("assertKnownZone & listDefinitions: Từ chối ZONE_FLOOR_1 bằng ErrorCode 3009 và liệt kê đúng 4 zone chuẩn")
    void assertKnownZone_rejectsLegacyZoneFloor_andAcceptsCanonicalZones() {
        zoneAccessService.assertKnownZone("ZONE_A");
        zoneAccessService.assertKnownZone("ZONE_B");
        zoneAccessService.assertKnownZone("ZONE_C");
        zoneAccessService.assertKnownZone("ZONE_HALL");

        assertThat(zoneAccessService.listDefinitions())
                .extracting("id")
                .containsExactly("ZONE_A", "ZONE_B", "ZONE_C", "ZONE_HALL");

        assertThatThrownBy(() -> zoneAccessService.assertKnownZone("ZONE_FLOOR_1"))
                .isInstanceOf(AppException.class)
                .extracting(e -> ((AppException) e).getErrorCode())
                .satisfies(ec -> {
                    assertThat(ec).isEqualTo(ErrorCode.ZONE_ID_INVALID);
                    assertThat(ec.getCode()).isEqualTo(3009);
                });

        assertThatThrownBy(() -> zoneAccessService.assertKnownZone("   "))
                .isInstanceOf(AppException.class)
                .extracting(e -> ((AppException) e).getErrorCode())
                .isEqualTo(ErrorCode.ZONE_ID_REQUIRED);
    }

    @Test
    @DisplayName("scopeFor(null) áp dụng fail-closed (fullAccess=false, zones rỗng)")
    void scopeFor_nullAuth_failsClosed() {
        ZoneAccessService.ZoneScope scope = zoneAccessService.scopeFor(null);
        assertThat(scope.fullAccess()).isFalse();
        assertThat(scope.zones()).isEmpty();
        assertThat(scope.allows("ZONE_A")).isFalse();
    }
}
