package com.example.AIoTLibTQB.service;

import com.example.AIoTLibTQB.document.AcousticMetrics;
import com.example.AIoTLibTQB.document.AirQualityMetrics;
import com.example.AIoTLibTQB.document.ComfortScoreRecord;
import com.example.AIoTLibTQB.document.EnvironmentMetrics;
import com.example.AIoTLibTQB.dto.response.TelemetryResponse;
import com.example.AIoTLibTQB.repository.DeviceRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Instant;
import java.util.Map;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class LatestTelemetryCacheTest {

    LatestTelemetryCacheImpl cache;

    @Mock
    RealtimePublisher realtimePublisher;

    TelemetryConflationService conflationService;

    @BeforeEach
    void setUp() {
        cache = new LatestTelemetryCacheImpl();
        conflationService = new TelemetryConflationService(cache, realtimePublisher);
    }

    @Test
    @DisplayName("putRoomTelemetry & getRoomTelemetry store and retrieve the latest telemetry per room")
    void putAndGetRoomTelemetry() {
        TelemetryResponse telemetry = TelemetryResponse.builder()
                .id("t-1")
                .timestamp(Instant.parse("2026-10-22T10:00:00Z"))
                .acoustics(AcousticMetrics.builder().noiseAvg(45.0).build())
                .comfortScore(ComfortScoreRecord.builder().overall(88.5).grade("Gold").build())
                .build();

        cache.putRoomTelemetry("room-101", telemetry);

        Optional<TelemetryResponse> result = cache.getRoomTelemetry("room-101");
        assertThat(result).isPresent();
        assertThat(result.get().getId()).isEqualTo("t-1");
        assertThat(result.get().getComfortScore().getOverall()).isEqualTo(88.5);

        assertThat(cache.getRoomTelemetry("room-non-existent")).isEmpty();
    }

    @Test
    @DisplayName("getAllRoomLatest returns unmodifiable snapshot of all rooms")
    void getAllRoomLatest() {
        TelemetryResponse t1 = TelemetryResponse.builder().id("t-1").build();
        TelemetryResponse t2 = TelemetryResponse.builder().id("t-2").build();

        cache.putRoomTelemetry("room-1", t1);
        cache.putRoomTelemetry("room-2", t2);

        Map<String, TelemetryResponse> all = cache.getAllRoomLatest();
        assertThat(all).hasSize(2);
        assertThat(all).containsKeys("room-1", "room-2");
    }

    @Test
    @DisplayName("Conflation Throttling: single update is published once to RealtimePublisher")
    void conflateAndPublish_singleUpdate() {
        TelemetryResponse t1 = TelemetryResponse.builder()
                .id("t-101")
                .timestamp(Instant.parse("2026-10-22T12:00:00Z"))
                .comfortScore(ComfortScoreRecord.builder().overall(82.0).build())
                .build();

        cache.putRoomTelemetry("room-A", t1);
        conflationService.conflateAndPublish();

        verify(realtimePublisher, times(1)).publishRoomTelemetry(eq("room-A"), eq(t1));
    }

    @Test
    @DisplayName("Conflation Throttling: multiple rapid updates within 1s window collapse into single latest broadcast")
    void conflateAndPublish_rapidUpdates_collapsesToLatest() {
        TelemetryResponse update1 = TelemetryResponse.builder()
                .id("t-1")
                .timestamp(Instant.parse("2026-10-22T12:00:00.100Z"))
                .acoustics(AcousticMetrics.builder().noiseAvg(50.0).build())
                .build();
        TelemetryResponse update2 = TelemetryResponse.builder()
                .id("t-2")
                .timestamp(Instant.parse("2026-10-22T12:00:00.500Z"))
                .acoustics(AcousticMetrics.builder().noiseAvg(55.0).build())
                .build();
        TelemetryResponse update3 = TelemetryResponse.builder()
                .id("t-3")
                .timestamp(Instant.parse("2026-10-22T12:00:00.900Z"))
                .acoustics(AcousticMetrics.builder().noiseAvg(60.0).build())
                .build();

        cache.putRoomTelemetry("room-A", update1);
        cache.putRoomTelemetry("room-A", update2);
        cache.putRoomTelemetry("room-A", update3);

        conflationService.conflateAndPublish();

        verify(realtimePublisher, times(1)).publishRoomTelemetry(eq("room-A"), eq(update3));
        verify(realtimePublisher, never()).publishRoomTelemetry(eq("room-A"), eq(update1));
        verify(realtimePublisher, never()).publishRoomTelemetry(eq("room-A"), eq(update2));
    }

    @Test
    @DisplayName("Conflation Throttling: subsequent tick with no new telemetry does NOT re-publish duplicate")
    void conflateAndPublish_noNewData_skipsPublish() {
        TelemetryResponse t1 = TelemetryResponse.builder()
                .id("t-steady")
                .timestamp(Instant.parse("2026-10-22T12:00:00Z"))
                .build();

        cache.putRoomTelemetry("room-B", t1);

        conflationService.conflateAndPublish();
        verify(realtimePublisher, times(1)).publishRoomTelemetry(eq("room-B"), any());

        conflationService.conflateAndPublish();
        verify(realtimePublisher, times(1)).publishRoomTelemetry(eq("room-B"), any());
    }

    @Test
    @DisplayName("Monotonic timestamp guard: older timestamp telemetry never overwrites newer cached live state")
    void putRoomTelemetry_olderTimestampDoesNotOverwriteNewer() {
        TelemetryResponse newer = TelemetryResponse.builder()
                .id("t-new")
                .timestamp(Instant.parse("2026-12-07T10:00:00Z"))
                .acoustics(AcousticMetrics.builder().noiseAvg(42.0).build())
                .build();
        TelemetryResponse older = TelemetryResponse.builder()
                .id("t-old")
                .timestamp(Instant.parse("2026-12-07T09:50:00Z"))
                .acoustics(AcousticMetrics.builder().noiseAvg(79.0).build())
                .build();

        cache.putRoomTelemetry("room-C", newer);
        cache.putRoomTelemetry("room-C", older);

        Optional<TelemetryResponse> stored = cache.getRoomTelemetry("room-C");
        assertThat(stored).isPresent();
        assertThat(stored.get().getId()).isEqualTo("t-new");
        assertThat(stored.get().getAcoustics().getNoiseAvg()).isEqualTo(42.0);
    }

    @Test
    @DisplayName("Multi-sensor room aggregation averages acoustics/environment/comfort across concurrent nodes in same room")
    void putRoomTelemetry_multiNodeSameRoom_aggregatesMetrics() {
        Instant ts = Instant.parse("2026-12-07T10:05:00Z");
        TelemetryResponse n1 = TelemetryResponse.builder()
                .id("t-n1")
                .timestamp(ts)
                .metadata(com.example.AIoTLibTQB.document.TelemetryMetadata.builder().deviceId("dev-1").roomId("room-401").build())
                .acoustics(AcousticMetrics.builder().noiseAvg(40.0).noisePeak(52.0).build())
                .environment(EnvironmentMetrics.builder().temperature(24.0).humidity(50.0).build())
                .comfortScore(ComfortScoreRecord.builder().overall(90.0).grade("Platinum").build())
                .build();
        TelemetryResponse n2 = TelemetryResponse.builder()
                .id("t-n2")
                .timestamp(ts.plusSeconds(2))
                .metadata(com.example.AIoTLibTQB.document.TelemetryMetadata.builder().deviceId("dev-2").roomId("room-401").build())
                .acoustics(AcousticMetrics.builder().noiseAvg(50.0).noisePeak(68.0).build())
                .environment(EnvironmentMetrics.builder().temperature(26.0).humidity(60.0).build())
                .comfortScore(ComfortScoreRecord.builder().overall(80.0).grade("Gold").build())
                .build();

        cache.putRoomTelemetry("room-401", n1);
        cache.putRoomTelemetry("room-401", n2);

        Optional<TelemetryResponse> agg = cache.getRoomTelemetry("room-401");
        assertThat(agg).isPresent();
        assertThat(agg.get().getAcoustics().getNoiseAvg()).isEqualTo(45.0);
        assertThat(agg.get().getAcoustics().getNoisePeak()).isEqualTo(68.0);
        assertThat(agg.get().getEnvironment().getTemperature()).isEqualTo(25.0);
        assertThat(agg.get().getComfortScore().getOverall()).isEqualTo(85.0);
    }

    @Test
    @DisplayName("putRoomTelemetry performs zero DB reads on DeviceRepository and removeDeviceTelemetry recalculates room aggregate")
    void putRoomTelemetry_doesNotQueryDeviceRepository_andRemoveDeviceTelemetryRecomputesRoom() {
        DeviceRepository deviceRepository = mock(DeviceRepository.class);
        LatestTelemetryCacheImpl dbBackedCache = new LatestTelemetryCacheImpl(null, null, deviceRepository, null);
        Instant ts = Instant.parse("2026-12-07T10:10:00Z");

        TelemetryResponse n1 = TelemetryResponse.builder()
                .id("t-1")
                .timestamp(ts)
                .metadata(com.example.AIoTLibTQB.document.TelemetryMetadata.builder().deviceId("dev-1").roomId("room-401").build())
                .acoustics(AcousticMetrics.builder().noiseAvg(40.0).noisePeak(50.0).build())
                .comfortScore(ComfortScoreRecord.builder().overall(90.0).grade("Platinum").build())
                .build();
        TelemetryResponse n2 = TelemetryResponse.builder()
                .id("t-2")
                .timestamp(ts.plusSeconds(1))
                .metadata(com.example.AIoTLibTQB.document.TelemetryMetadata.builder().deviceId("dev-2").roomId("room-401").build())
                .acoustics(AcousticMetrics.builder().noiseAvg(60.0).noisePeak(70.0).build())
                .comfortScore(ComfortScoreRecord.builder().overall(70.0).grade("Silver").build())
                .build();

        dbBackedCache.putRoomTelemetry("room-401", n1);
        dbBackedCache.putRoomTelemetry("room-401", n2);

        verifyNoInteractions(deviceRepository);
        assertThat(dbBackedCache.getRoomTelemetry("room-401")).isPresent();
        assertThat(dbBackedCache.getRoomTelemetry("room-401").get().getAcoustics().getNoiseAvg()).isEqualTo(50.0);

        dbBackedCache.removeDeviceTelemetry("room-401", "dev-1");
        assertThat(dbBackedCache.getRoomTelemetry("room-401")).isPresent();
        assertThat(dbBackedCache.getRoomTelemetry("room-401").get().getAcoustics().getNoiseAvg()).isEqualTo(60.0);

        dbBackedCache.removeDeviceTelemetry("room-401", "dev-2");
        assertThat(dbBackedCache.getRoomTelemetry("room-401")).isEmpty();
    }
}
