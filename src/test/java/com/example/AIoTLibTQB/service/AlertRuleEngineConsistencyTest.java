package com.example.AIoTLibTQB.service;

import com.example.AIoTLibTQB.document.Alert;
import com.example.AIoTLibTQB.dto.mqtt.TelemetryPayload;
import com.example.AIoTLibTQB.enums.AlertSeverity;
import com.example.AIoTLibTQB.enums.AlertStatus;
import com.example.AIoTLibTQB.repository.AlertRepository;
import com.example.AIoTLibTQB.repository.RoomRepository;
import org.junit.jupiter.api.BeforeEach;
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
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class AlertRuleEngineConsistencyTest {

    @Mock
    AlertRepository alertRepository;

    @Mock
    RealtimePublisher realtimePublisher;

    @Mock
    RoomRepository roomRepository;

    private static class MutableClock extends Clock {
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

    private MutableClock clock;
    private AlertRuleEngine engine;

    @BeforeEach
    void setUp() {
        clock = new MutableClock(Instant.parse("2026-12-01T10:00:00Z"));
        engine = new AlertRuleEngine(alertRepository, realtimePublisher, clock, roomRepository);
        when(roomRepository.findById(any())).thenReturn(Optional.empty());
        when(alertRepository.save(any(Alert.class))).thenAnswer(inv -> {
            Alert a = inv.getArgument(0);
            if (a.getId() == null) a.setId("alert-1");
            return a;
        });
    }

    private TelemetryPayload.TelemetryData noisePeak(double peak) {
        return TelemetryPayload.TelemetryData.builder()
                .acoustics(TelemetryPayload.AcousticsData.builder()
                        .noiseAvg(48.0)
                        .noisePeak(peak)
                        .build())
                .build();
    }

    @Test
    @DisplayName("NOISE_PEAK CRITICAL (86.2 / 85.0) không bị ghi đè message bằng 84.6/80.0 hay lastValue bằng 80.0 trong deadband")
    void noisePeak_criticalFiring_keepsAtomicValueThresholdAndMessage() {

        engine.evaluateTelemetry("dev-1", "HW-1", "room-1", "ZONE_A", noisePeak(86.2));

        AlertRuleEngine.FsmState state = engine.getFsmMap().get("dev-1:NOISE_PEAK");
        assertThat(state).isNotNull();
        assertThat(state.getStatus()).isEqualTo(AlertStatus.FIRING);
        assertThat(state.getSeverity()).isEqualTo(AlertSeverity.CRITICAL);
        assertThat(state.getLastValue()).isEqualTo(86.2);
        assertThat(state.getThreshold()).isEqualTo(85.0);
        assertThat(state.getMessage()).contains("86.2 dBA").contains("85.0 dBA");

        clock.advance(Duration.ofSeconds(5));
        engine.evaluateTelemetry("dev-1", "HW-1", "room-1", "ZONE_A", noisePeak(84.6));

        assertThat(state.getSeverity()).isEqualTo(AlertSeverity.CRITICAL);
        assertThat(state.getLastValue()).isEqualTo(86.2);
        assertThat(state.getThreshold()).isEqualTo(85.0);
        assertThat(state.getMessage()).contains("86.2 dBA").contains("85.0 dBA");
        assertThat(state.getMessage()).doesNotContain("84.6 dBA");

        clock.advance(Duration.ofSeconds(5));
        engine.evaluateTelemetry("dev-1", "HW-1", "room-1", "ZONE_A", noisePeak(74.0));

        assertThat(state.getLastValue()).isEqualTo(86.2);
        assertThat(state.getThreshold()).isEqualTo(85.0);
        assertThat(state.getMessage()).contains("86.2 dBA").contains("85.0 dBA");
    }

    @Test
    @DisplayName("PENDING leo thang từ HIGH lên CRITICAL cập nhật đồng bộ (lastValue, threshold, message)")
    void pendingEscalation_updatesAtomicTripleTogether() {

        engine.evaluateTelemetry("dev-2", "HW-2", "room-2", "ZONE_A", noisePeak(78.0));
        clock.advance(Duration.ofSeconds(4));
        engine.evaluateTelemetry("dev-2", "HW-2", "room-2", "ZONE_A", noisePeak(79.0));
        clock.advance(Duration.ofSeconds(4));
        engine.evaluateTelemetry("dev-2", "HW-2", "room-2", "ZONE_A", noisePeak(80.5));

        AlertRuleEngine.FsmState pending = engine.getFsmMap().get("dev-2:NOISE_PEAK");
        assertThat(pending.getStatus()).isEqualTo(AlertStatus.PENDING);
        assertThat(pending.getSeverity()).isEqualTo(AlertSeverity.HIGH);
        assertThat(pending.getLastValue()).isEqualTo(80.5);
        assertThat(pending.getThreshold()).isEqualTo(75.0);

        clock.advance(Duration.ofSeconds(4));
        engine.evaluateTelemetry("dev-2", "HW-2", "room-2", "ZONE_A", noisePeak(74.0));
        assertThat(pending.getLastValue()).isEqualTo(80.5);
        assertThat(pending.getMessage()).contains("80.5 dBA").contains("75.0 dBA");

        clock.advance(Duration.ofSeconds(4));
        engine.evaluateTelemetry("dev-2", "HW-2", "room-2", "ZONE_A", noisePeak(86.0));
        assertThat(pending.getStatus()).isEqualTo(AlertStatus.FIRING);
        assertThat(pending.getSeverity()).isEqualTo(AlertSeverity.CRITICAL);
        assertThat(pending.getLastValue()).isEqualTo(86.0);
        assertThat(pending.getThreshold()).isEqualTo(85.0);
        assertThat(pending.getMessage()).contains("86.0 dBA").contains("85.0 dBA");
    }
}
