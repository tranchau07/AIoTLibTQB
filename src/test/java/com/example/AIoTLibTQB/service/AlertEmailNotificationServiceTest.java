package com.example.AIoTLibTQB.service;

import com.example.AIoTLibTQB.document.Alert;
import com.example.AIoTLibTQB.document.Permission;
import com.example.AIoTLibTQB.document.Role;
import com.example.AIoTLibTQB.document.Room;
import com.example.AIoTLibTQB.document.User;
import com.example.AIoTLibTQB.enums.AlertSeverity;
import com.example.AIoTLibTQB.enums.AlertStatus;
import com.example.AIoTLibTQB.enums.AlertType;
import com.example.AIoTLibTQB.repository.AlertRepository;
import com.example.AIoTLibTQB.repository.RoomRepository;
import com.example.AIoTLibTQB.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.mail.MailSendException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class AlertEmailNotificationServiceTest {

    @Mock
    JavaMailSender mailSender;

    @Mock
    UserRepository userRepository;

    @Mock
    AlertRepository alertRepository;

    @Mock
    RoomRepository roomRepository;

    MutableClock clock;
    AlertEmailNotificationService service;

    static class MutableClock extends Clock {
        private Instant instant;

        MutableClock(Instant initial) {
            this.instant = initial;
        }

        void advance(Duration d) {
            this.instant = this.instant.plus(d);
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

    private User adminUser;
    private User librarianZoneA;
    private User librarianZoneB;
    private User inactiveZoneA;
    private User blankEmailZoneA;
    private User deviceZoneA;

    @BeforeEach
    void setUp() {
        clock = new MutableClock(Instant.parse("2026-10-22T10:00:00Z"));
        service = new AlertEmailNotificationService(
                mailSender,
                userRepository,
                alertRepository,
                clock,
                roomRepository,
                true,
                "noreply@aiotlibtqb.edu.vn",
                30,
                10
        );

        Permission viewAllZones = Permission.builder().name("VIEW_ALL_ZONES").build();
        Permission viewAlerts = Permission.builder().name("VIEW_ALERTS").build();
        Role adminRole = Role.builder().name("ADMIN").permissions(Set.of(viewAllZones, viewAlerts)).build();
        Role libRole = Role.builder().name("LIBRARIAN").permissions(Set.of(viewAlerts)).build();
        Role deviceRole = Role.builder().name("DEVICE").build();

        adminUser = User.builder()
                .id("u-admin")
                .username("admin")
                .email("admin@lib.edu.vn")
                .isActive(true)
                .roles(Set.of(adminRole))
                .build();
        librarianZoneA = User.builder()
                .id("u-lib-a")
                .username("lib_a")
                .email("lib-a@lib.edu.vn")
                .isActive(true)
                .roles(Set.of(libRole))
                .assignedZones(Set.of("ZONE_A"))
                .build();
        librarianZoneB = User.builder()
                .id("u-lib-b")
                .username("lib_b")
                .email("lib-b@lib.edu.vn")
                .isActive(true)
                .roles(Set.of(libRole))
                .assignedZones(Set.of("ZONE_B"))
                .build();
        inactiveZoneA = User.builder()
                .id("u-inactive")
                .username("old_staff")
                .email("inactive@lib.edu.vn")
                .isActive(false)
                .roles(Set.of(libRole))
                .assignedZones(Set.of("ZONE_A"))
                .build();
        blankEmailZoneA = User.builder()
                .id("u-no-email")
                .username("noemail_a")
                .email("   ")
                .isActive(true)
                .roles(Set.of(libRole))
                .assignedZones(Set.of("ZONE_A"))
                .build();
        deviceZoneA = User.builder()
                .id("u-device")
                .username("esp32_a")
                .email("device-a@lib.edu.vn")
                .isActive(true)
                .roles(Set.of(deviceRole))
                .assignedZones(Set.of("ZONE_A"))
                .build();
    }

    @Test
    @DisplayName("LOW và MEDIUM tuyệt đối không bao giờ gửi email, kể cả qua scheduler 30+ phút")
    void lowAndMediumSeverity_neverSendEmail() {
        Alert mediumTemp = Alert.builder()
                .id("alert-med-1")
                .roomId("room-1")
                .zoneId("ZONE_A")
                .deviceId("dev-1")
                .hardwareId("HW-1")
                .type(AlertType.AIR_UNHEALTHY)
                .metricType("TEMPERATURE")
                .severity(AlertSeverity.MEDIUM)
                .status(AlertStatus.FIRING)
                .currentValue(34.0)
                .threshold(32.0)
                .startedAt(clock.instant())
                .build();
        Alert lowAlert = Alert.builder()
                .id("alert-low-1")
                .roomId("room-1")
                .zoneId("ZONE_A")
                .type(AlertType.AIR_UNHEALTHY)
                .metricType("TEMPERATURE")
                .severity(AlertSeverity.LOW)
                .status(AlertStatus.FIRING)
                .startedAt(clock.instant())
                .build();

        service.onAlertFiredOrEscalated(mediumTemp);
        service.onAlertFiredOrEscalated(lowAlert);

        when(alertRepository.findByStatus(AlertStatus.FIRING)).thenReturn(List.of(mediumTemp, lowAlert));
        clock.advance(Duration.ofMinutes(35));
        service.scanUnacknowledgedHighAlerts();

        mediumTemp.setStatus(AlertStatus.RESOLVED);
        mediumTemp.setResolvedAt(clock.instant());
        mediumTemp.setResolvedBy("SYSTEM");
        service.onAlertResolved(mediumTemp);

        verify(mailSender, never()).send(any(SimpleMailMessage.class));
        assertThat(service.getEmailedAlertIds()).isEmpty();
    }

    @Test
    @DisplayName("CRITICAL gửi ngay cho ADMIN & staff đúng Zone; khóa 30p/phòng chặn spam cùng phòng nhưng cho phép phòng khác hoặc sau 30p")
    void criticalAlert_sendsImmediatelyToEligibleRecipients_andEnforces30MinRoomCooldown() {
        when(userRepository.findAll()).thenReturn(List.of(
                adminUser, librarianZoneA, librarianZoneB, inactiveZoneA, blankEmailZoneA, deviceZoneA));
        when(roomRepository.findById("room-1")).thenReturn(Optional.of(Room.builder()
                .id("room-1").code("P201").name("Phòng đọc yên tĩnh 201").build()));

        Alert firstCritical = Alert.builder()
                .id("alert-crit-1")
                .roomId("room-1")
                .zoneId("ZONE_A")
                .deviceId("dev-1")
                .hardwareId("HW-1")
                .type(AlertType.NOISE_EXCEEDED)
                .metricType("NOISE_PEAK")
                .severity(AlertSeverity.CRITICAL)
                .status(AlertStatus.FIRING)
                .currentValue(88.0)
                .threshold(85.0)
                .message("Peak noise exceeded 85 dBA: 88.0 dBA")
                .startedAt(clock.instant())
                .build();

        service.onAlertFiredOrEscalated(firstCritical);

        ArgumentCaptor<SimpleMailMessage> mailCaptor = ArgumentCaptor.forClass(SimpleMailMessage.class);
        verify(mailSender, times(1)).send(mailCaptor.capture());

        SimpleMailMessage sent1 = mailCaptor.getValue();
        assertThat(sent1.getTo()).containsExactly("noreply@aiotlibtqb.edu.vn");
        assertThat(sent1.getBcc()).containsExactlyInAnyOrder("admin@lib.edu.vn", "lib-a@lib.edu.vn");
        assertThat(sent1.getBcc()).doesNotContain("lib-b@lib.edu.vn", "inactive@lib.edu.vn", "device-a@lib.edu.vn");
        assertThat(sent1.getFrom()).isEqualTo("noreply@aiotlibtqb.edu.vn");
        assertThat(sent1.getSubject()).contains("CRITICAL").contains("P201 - Phòng đọc yên tĩnh 201");
        assertThat(sent1.getText()).contains("88.0 dBA").contains("85.0 dBA").doesNotContain("SOP");

        clock.advance(Duration.ofMinutes(5));
        Alert secondCriticalSameRoom = Alert.builder()
                .id("alert-crit-2")
                .roomId("room-1")
                .zoneId("ZONE_A")
                .deviceId("dev-2")
                .hardwareId("HW-2")
                .type(AlertType.NOISE_EXCEEDED)
                .metricType("NOISE_PEAK")
                .severity(AlertSeverity.CRITICAL)
                .status(AlertStatus.FIRING)
                .currentValue(91.0)
                .threshold(85.0)
                .startedAt(clock.instant())
                .build();
        service.onAlertFiredOrEscalated(secondCriticalSameRoom);
        verify(mailSender, times(1)).send(any(SimpleMailMessage.class));
        assertThat(service.getEmailedAlertIds()).containsExactly("alert-crit-1");

        Alert criticalOtherRoom = Alert.builder()
                .id("alert-crit-r2")
                .roomId("room-2")
                .zoneId("ZONE_B")
                .deviceId("dev-3")
                .hardwareId("HW-3")
                .type(AlertType.NOISE_EXCEEDED)
                .metricType("NOISE_PEAK")
                .severity(AlertSeverity.CRITICAL)
                .status(AlertStatus.FIRING)
                .currentValue(87.0)
                .threshold(85.0)
                .startedAt(clock.instant())
                .build();
        service.onAlertFiredOrEscalated(criticalOtherRoom);
        ArgumentCaptor<SimpleMailMessage> secondCaptor = ArgumentCaptor.forClass(SimpleMailMessage.class);
        verify(mailSender, times(2)).send(secondCaptor.capture());
        assertThat(secondCaptor.getValue().getTo()).containsExactly("noreply@aiotlibtqb.edu.vn");
        assertThat(secondCaptor.getValue().getBcc())
                .containsExactlyInAnyOrder("admin@lib.edu.vn", "lib-b@lib.edu.vn");

        clock.advance(Duration.ofMinutes(26));
        Alert thirdCriticalSameRoom = Alert.builder()
                .id("alert-crit-3")
                .roomId("room-1")
                .zoneId("ZONE_A")
                .deviceId("dev-1")
                .type(AlertType.NOISE_EXCEEDED)
                .metricType("NOISE_PEAK")
                .severity(AlertSeverity.CRITICAL)
                .status(AlertStatus.FIRING)
                .currentValue(90.0)
                .threshold(85.0)
                .startedAt(clock.instant())
                .build();
        service.onAlertFiredOrEscalated(thirdCriticalSameRoom);
        verify(mailSender, times(3)).send(any(SimpleMailMessage.class));
    }

    @Test
    @DisplayName("HIGH chưa ACK > 10 phút gửi mail leo thang; đã ACK hoặc chưa đủ 10 phút không gửi; RESOLVED luôn gửi mail khắc phục bất chấp cooldown")
    void highUnackedEscalation_andResolvedBypassCooldown() {
        when(userRepository.findAll()).thenReturn(List.of(adminUser, librarianZoneA, librarianZoneB));

        Instant startTime = clock.instant();
        Alert highHumidity = Alert.builder()
                .id("alert-high-1")
                .roomId("room-kho-1")
                .zoneId("ZONE_A")
                .deviceId("dev-kho")
                .hardwareId("HW-KHO")
                .type(AlertType.AIR_UNHEALTHY)
                .metricType("HUMIDITY_HIGH")
                .severity(AlertSeverity.HIGH)
                .status(AlertStatus.FIRING)
                .currentValue(78.0)
                .threshold(70.0)
                .message("Humidity exceeded max threshold: 78.0 %RH > 70.0 %RH")
                .startedAt(startTime)
                .build();

        service.onAlertFiredOrEscalated(highHumidity);
        verify(mailSender, never()).send(any(SimpleMailMessage.class));

        clock.advance(Duration.ofMinutes(9));
        when(alertRepository.findByStatus(AlertStatus.FIRING)).thenReturn(List.of(highHumidity));
        service.scanUnacknowledgedHighAlerts();
        verify(mailSender, never()).send(any(SimpleMailMessage.class));

        Alert ackedCopy = Alert.builder()
                .id("alert-high-acked")
                .roomId("room-kho-2")
                .zoneId("ZONE_A")
                .severity(AlertSeverity.HIGH)
                .status(AlertStatus.ACKNOWLEDGED)
                .startedAt(startTime)
                .build();

        clock.advance(Duration.ofMinutes(2));
        when(alertRepository.findByStatus(AlertStatus.FIRING)).thenReturn(List.of(highHumidity, ackedCopy));
        service.scanUnacknowledgedHighAlerts();

        ArgumentCaptor<SimpleMailMessage> mailCaptor = ArgumentCaptor.forClass(SimpleMailMessage.class);
        verify(mailSender, times(1)).send(mailCaptor.capture());
        assertThat(mailCaptor.getValue().getSubject()).contains("LEO THANG - HIGH");
        assertThat(mailCaptor.getValue().getText()).contains("78.0 %RH").contains("10 phút");
        assertThat(service.getEmailedAlertIds()).contains("alert-high-1");

        clock.advance(Duration.ofMinutes(1));
        service.scanUnacknowledgedHighAlerts();
        verify(mailSender, times(1)).send(any(SimpleMailMessage.class));

        clock.advance(Duration.ofMinutes(1));
        highHumidity.setStatus(AlertStatus.RESOLVED);
        highHumidity.setResolvedAt(clock.instant());
        highHumidity.setResolvedBy("SYSTEM");
        service.onAlertResolved(highHumidity);

        ArgumentCaptor<SimpleMailMessage> resolvedCaptor = ArgumentCaptor.forClass(SimpleMailMessage.class);
        verify(mailSender, times(2)).send(resolvedCaptor.capture());
        SimpleMailMessage resolvedMail = resolvedCaptor.getValue();
        assertThat(resolvedMail.getSubject()).contains("ĐÃ KHẮC PHỤC - RESOLVED");
        assertThat(resolvedMail.getText()).contains("SYSTEM");
        assertThat(service.getEmailedAlertIds()).doesNotContain("alert-high-1");

        service.onAlertResolved(highHumidity);
        verify(mailSender, times(2)).send(any(SimpleMailMessage.class));
    }

    @Test
    @DisplayName("Lỗi SMTP rollback trạng thái để không khóa nhầm phòng; enabled=false hoặc mailSender=null an toàn tuyệt đối")
    void smtpFailureRollsBackClaim_andDisabledOrNullMailSenderIsSafe() {
        when(userRepository.findAll()).thenReturn(List.of(adminUser));
        doThrow(new MailSendException("SMTP timeout"))
                .doNothing()
                .when(mailSender).send(any(SimpleMailMessage.class));

        Alert critical = Alert.builder()
                .id("alert-crit-err")
                .roomId("room-err")
                .zoneId("ZONE_A")
                .type(AlertType.NOISE_EXCEEDED)
                .metricType("NOISE_PEAK")
                .severity(AlertSeverity.CRITICAL)
                .status(AlertStatus.FIRING)
                .currentValue(90.0)
                .threshold(85.0)
                .startedAt(clock.instant())
                .build();

        service.onAlertFiredOrEscalated(critical);
        assertThat(service.getEmailedAlertIds()).isEmpty();
        assertThat(service.getRoomCooldownCache().getIfPresent("room:room-err")).isNull();

        service.onAlertFiredOrEscalated(critical);
        assertThat(service.getEmailedAlertIds()).containsExactly("alert-crit-err");

        AlertEmailNotificationService disabledService = new AlertEmailNotificationService(
                mailSender, userRepository, alertRepository, clock, roomRepository,
                false, "noreply@aiotlibtqb.edu.vn", 30, 10);
        disabledService.onAlertFiredOrEscalated(critical);
        disabledService.scanUnacknowledgedHighAlerts();
        disabledService.onAlertResolved(critical);
        verify(mailSender, times(2)).send(any(SimpleMailMessage.class));

        AlertEmailNotificationService nullMailService = new AlertEmailNotificationService(
                null, userRepository, alertRepository, clock);
        nullMailService.onAlertFiredOrEscalated(critical);
        nullMailService.scanUnacknowledgedHighAlerts();
        nullMailService.onAlertResolved(critical);
    }

    @Test
    @DisplayName("LIBRARIAN có quyền VIEW_ALL_ZONES nhận được email cảnh báo ngay cả khi assignedZones rỗng")
    void criticalAlert_librarianWithViewAllZones_receivesEmailWithoutAssignedZones() {
        Permission viewAllZones = Permission.builder().name("VIEW_ALL_ZONES").build();
        Role libGlobalRole = Role.builder().name("LIBRARIAN").permissions(Set.of(viewAllZones)).build();
        User globalLibrarian = User.builder()
                .id("u-lib-global")
                .username("lib_global")
                .email("lib-global@lib.edu.vn")
                .isActive(true)
                .roles(Set.of(libGlobalRole))
                .assignedZones(Set.of())
                .build();

        when(userRepository.findAll()).thenReturn(List.of(globalLibrarian, librarianZoneB));

        Alert alertZoneA = Alert.builder()
                .id("alert-lib-global-1")
                .roomId("room-a1")
                .zoneId("ZONE_A")
                .type(AlertType.NOISE_EXCEEDED)
                .metricType("NOISE_PEAK")
                .severity(AlertSeverity.CRITICAL)
                .status(AlertStatus.FIRING)
                .currentValue(87.5)
                .threshold(85.0)
                .startedAt(clock.instant())
                .build();

        service.onAlertFiredOrEscalated(alertZoneA);

        ArgumentCaptor<SimpleMailMessage> mailCaptor = ArgumentCaptor.forClass(SimpleMailMessage.class);
        verify(mailSender, times(1)).send(mailCaptor.capture());
        assertThat(mailCaptor.getValue().getTo()).containsExactly("noreply@aiotlibtqb.edu.vn");
        assertThat(mailCaptor.getValue().getBcc()).containsExactly("lib-global@lib.edu.vn");
    }

    @Test
    @DisplayName("Lỗi ghi DB (@Version OptimisticLockingFailureException) sau khi SMTP đã gửi KHÔNG rollback emailedAlertIds hay gửi đúp email")
    void dbOptimisticLockFailureAfterSmtpSend_doesNotRollbackClaimOrDuplicateEmail() {
        when(userRepository.findAll()).thenReturn(List.of(adminUser));
        Alert stored = Alert.builder()
                .id("alert-db-conflict")
                .roomId("room-db")
                .zoneId("ZONE_A")
                .type(AlertType.NOISE_EXCEEDED)
                .metricType("NOISE_PEAK")
                .severity(AlertSeverity.CRITICAL)
                .status(AlertStatus.FIRING)
                .currentValue(89.0)
                .threshold(85.0)
                .startedAt(clock.instant())
                .build();
        when(alertRepository.findById("alert-db-conflict")).thenAnswer(inv -> Optional.of(Alert.builder()
                .id("alert-db-conflict")
                .roomId("room-db")
                .zoneId("ZONE_A")
                .type(AlertType.NOISE_EXCEEDED)
                .metricType("NOISE_PEAK")
                .severity(AlertSeverity.CRITICAL)
                .status(AlertStatus.FIRING)
                .build()));
        when(alertRepository.save(any(Alert.class)))
                .thenThrow(new org.springframework.dao.OptimisticLockingFailureException("version mismatch"));

        service.onAlertFiredOrEscalated(stored);

        verify(mailSender, times(1)).send(any(SimpleMailMessage.class));
        verify(alertRepository, times(3)).save(any(Alert.class));
        assertThat(service.getEmailedAlertIds()).contains("alert-db-conflict");
        assertThat(service.getRoomCooldownCache().getIfPresent("room:room-db")).isNotNull();
    }

    @Test
    @DisplayName("scanUnacknowledgedHighAlerts offloads blocking SMTP sends onto mailExecutor without blocking scheduler thread")
    void scanUnacknowledgedHighAlerts_offloadsSmtpToAsyncExecutor() throws Exception {
        ExecutorService executor = Executors.newSingleThreadExecutor();
        CountDownLatch sendStarted = new CountDownLatch(1);
        CountDownLatch releaseSend = new CountDownLatch(1);
        try {
            AlertEmailNotificationService asyncService = new AlertEmailNotificationService(
                    mailSender,
                    userRepository,
                    alertRepository,
                    clock,
                    roomRepository,
                    true,
                    "noreply@aiotlibtqb.edu.vn",
                    30,
                    10,
                    executor
            );

            when(userRepository.findAll()).thenReturn(List.of(adminUser));
            doAnswer(inv -> {
                sendStarted.countDown();
                releaseSend.await(5, TimeUnit.SECONDS);
                return null;
            }).when(mailSender).send(any(SimpleMailMessage.class));

            Alert overdueHigh = Alert.builder()
                    .id("alert-high-async")
                    .roomId("room-async")
                    .zoneId("ZONE_A")
                    .severity(AlertSeverity.HIGH)
                    .status(AlertStatus.FIRING)
                    .startedAt(clock.instant().minus(Duration.ofMinutes(15)))
                    .build();
            when(alertRepository.findByStatus(AlertStatus.FIRING)).thenReturn(List.of(overdueHigh));

            long startNanos = System.nanoTime();
            asyncService.scanUnacknowledgedHighAlerts();
            long elapsedMs = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - startNanos);

            assertThat(elapsedMs).isLessThan(1000L);
            assertThat(sendStarted.await(3, TimeUnit.SECONDS)).isTrue();
            releaseSend.countDown();
        } finally {
            releaseSend.countDown();
            executor.shutdownNow();
        }
    }
}
