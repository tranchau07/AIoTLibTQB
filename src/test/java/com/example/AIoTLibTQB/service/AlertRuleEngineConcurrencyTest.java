package com.example.AIoTLibTQB.service;

import com.example.AIoTLibTQB.document.Alert;
import com.example.AIoTLibTQB.dto.mqtt.TelemetryPayload;
import com.example.AIoTLibTQB.enums.AlertStatus;
import com.example.AIoTLibTQB.enums.AlertWorkflowStatus;
import com.example.AIoTLibTQB.repository.AlertRepository;
import com.example.AIoTLibTQB.repository.RoomRepository;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class AlertRuleEngineConcurrencyTest {

    @Mock
    AlertRepository alertRepository;

    @Mock
    RealtimePublisher realtimePublisher;

    @Mock
    RoomRepository roomRepository;

    @Mock
    AlertEmailNotificationService alertEmailNotificationService;

    static final class MutableClock extends Clock {
        private Instant current;

        MutableClock(Instant initial) {
            this.current = initial;
        }

        void advance(Duration delta) {
            this.current = this.current.plus(delta);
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
            return current;
        }
    }

    @Test
    @DisplayName("2 trạm trong cùng phòng đồng thời phát 86 dBA -> tạo đúng 1 Alert duy nhất và chỉ gửi 1 email mở sự cố")
    void concurrentTwoNodesCriticalNoise_createsSingleAlertAndSingleEmail() throws Exception {
        MutableClock clock = new MutableClock(Instant.parse("2026-12-09T10:00:00Z"));
        AlertRuleEngine engine = new AlertRuleEngine(
                alertRepository, realtimePublisher, clock, roomRepository, null, alertEmailNotificationService, null);

        Map<String, Alert> store = new ConcurrentHashMap<>();
        AtomicInteger insertCount = new AtomicInteger(0);

        when(alertRepository.save(any(Alert.class))).thenAnswer(inv -> {
            Alert a = inv.getArgument(0);
            if (a.getId() == null) {
                int idNum = insertCount.incrementAndGet();
                a.setId("alert-" + idNum);
            }
            store.put(a.getId(), a);
            return a;
        });
        lenient().when(alertRepository.findById(anyString())).thenAnswer(inv -> Optional.ofNullable(store.get(inv.getArgument(0))));

        TelemetryPayload.TelemetryData spike = TelemetryPayload.TelemetryData.builder()
                .acoustics(TelemetryPayload.AcousticsData.builder().noisePeak(88.0).build())
                .build();

        ExecutorService pool = Executors.newFixedThreadPool(2);
        CountDownLatch ready = new CountDownLatch(2);
        CountDownLatch go = new CountDownLatch(1);
        try {
            Future<?> f1 = pool.submit(() -> {
                ready.countDown();
                try {
                    go.await();
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
                engine.evaluateTelemetry("dev-1", "HW-1", "room-201", "ZONE_A", spike);
            });
            Future<?> f2 = pool.submit(() -> {
                ready.countDown();
                try {
                    go.await();
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
                engine.evaluateTelemetry("dev-2", "HW-2", "room-201", "ZONE_A", spike);
            });

            ready.await();
            go.countDown();
            f1.get();
            f2.get();
        } finally {
            pool.shutdownNow();
        }

        assertThat(insertCount.get()).isEqualTo(1);
        assertThat(store).hasSize(1);
        verify(alertEmailNotificationService, times(1)).onAlertFiredOrEscalated(any(Alert.class));
    }

    @Test
    @DisplayName("15 phút Grace Merge: tái vi phạm khi sensorRecovered=true gộp lại đúng alertId cũ thay vì tạo mới")
    void sensorRecoveredGraceWindow_rebreachMergesIntoExistingAlert() {
        MutableClock clock = new MutableClock(Instant.parse("2026-12-09T10:00:00Z"));
        AlertRuleEngine engine = new AlertRuleEngine(alertRepository, realtimePublisher, clock, roomRepository);

        Map<String, Alert> store = new ConcurrentHashMap<>();
        AtomicInteger insertCount = new AtomicInteger(0);

        when(alertRepository.save(any(Alert.class))).thenAnswer(inv -> {
            Alert a = inv.getArgument(0);
            if (a.getId() == null) {
                a.setId("alert-grace-" + insertCount.incrementAndGet());
            }
            store.put(a.getId(), a);
            return a;
        });
        when(alertRepository.findById(anyString())).thenAnswer(inv -> Optional.ofNullable(store.get(inv.getArgument(0))));

        TelemetryPayload.TelemetryData spike = TelemetryPayload.TelemetryData.builder()
                .acoustics(TelemetryPayload.AcousticsData.builder().noisePeak(89.0).build())
                .build();
        TelemetryPayload.TelemetryData calm = TelemetryPayload.TelemetryData.builder()
                .acoustics(TelemetryPayload.AcousticsData.builder().noisePeak(42.0).build())
                .build();

        engine.evaluateTelemetry("dev-1", "HW-1", "room-301", "ZONE_A", spike);
        assertThat(insertCount.get()).isEqualTo(1);
        Alert created = store.get("alert-grace-1");
        created.setStatus(AlertStatus.ACKNOWLEDGED);
        created.setWorkflowStatus(AlertWorkflowStatus.IN_PROGRESS);
        created.setAssignedTo("librarian_a");

        engine.evaluateTelemetry("dev-1", "HW-1", "room-301", "ZONE_A", calm);
        clock.advance(Duration.ofSeconds(65));
        engine.evaluateTelemetry("dev-1", "HW-1", "room-301", "ZONE_A", calm);

        assertThat(created.getSensorRecovered()).isTrue();
        assertThat(engine.getRoomIncidentAlertIds()).containsEntry("room:room-301:NOISE", "alert-grace-1");

        clock.advance(Duration.ofMinutes(5));
        engine.evaluateTelemetry("dev-1", "HW-1", "room-301", "ZONE_A", spike);

        assertThat(insertCount.get()).isEqualTo(1);
        assertThat(created.getSensorRecovered()).isFalse();
    }

    @Test
    @DisplayName("Multi-node snooze không bị xóa sớm khi trạm khác trong phòng báo yên tĩnh; sweepStaleFsmMetrics giải phóng kênh im lặng > 2p")
    void multiNodeSnoozePreservedForQuietSibling_andStaleFsmSweptAfter2Minutes() {
        MutableClock clock = new MutableClock(Instant.parse("2026-12-09T10:00:00Z"));
        AlertRuleEngine engine = new AlertRuleEngine(alertRepository, realtimePublisher, clock, roomRepository);

        Map<String, Alert> store = new ConcurrentHashMap<>();
        when(alertRepository.save(any(Alert.class))).thenAnswer(inv -> {
            Alert a = inv.getArgument(0);
            if (a.getId() == null) {
                a.setId("alert-snz-1");
            }
            store.put(a.getId(), a);
            return a;
        });
        lenient().when(alertRepository.findById(anyString())).thenAnswer(inv -> Optional.ofNullable(store.get(inv.getArgument(0))));

        TelemetryPayload.TelemetryData hot = TelemetryPayload.TelemetryData.builder()
                .environment(TelemetryPayload.EnvironmentData.builder().temperature(35.0).build())
                .build();
        TelemetryPayload.TelemetryData cool = TelemetryPayload.TelemetryData.builder()
                .environment(TelemetryPayload.EnvironmentData.builder().temperature(24.0).build())
                .build();

        engine.evaluateTelemetry("dev-1", "HW-1", "room-401", "ZONE_A", hot);
        clock.advance(Duration.ofSeconds(35));
        engine.evaluateTelemetry("dev-1", "HW-1", "room-401", "ZONE_A", hot);

        Alert fired = store.get("alert-snz-1");
        engine.onResolve(fired, Duration.ofMinutes(15));
        assertThat(engine.getSnoozeUntilMap()).containsKey("room:room-401:TEMPERATURE");

        clock.advance(Duration.ofMinutes(1));
        engine.evaluateTelemetry("dev-2", "HW-2", "room-401", "ZONE_A", cool);
        assertThat(engine.getSnoozeUntilMap()).containsKey("room:room-401:TEMPERATURE");

        engine.reset();
        engine.evaluateTelemetry("dev-silent", "HW-S", "room-402", "ZONE_A", hot);
        assertThat(engine.getFsmMap()).containsKey("dev-silent:TEMPERATURE");

        clock.advance(Duration.ofMinutes(3));
        int swept = engine.sweepStaleFsmMetrics();
        assertThat(swept).isEqualTo(1);
        assertThat(engine.getFsmMap()).doesNotContainKey("dev-silent:TEMPERATURE");
    }
}
