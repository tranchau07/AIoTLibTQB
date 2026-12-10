package com.example.AIoTLibTQB.service;

import com.example.AIoTLibTQB.document.AcousticMetrics;
import com.example.AIoTLibTQB.document.ComfortScoreRecord;
import com.example.AIoTLibTQB.document.Device;
import com.example.AIoTLibTQB.document.EnvironmentMetrics;
import com.example.AIoTLibTQB.document.TelemetryRecord;
import com.example.AIoTLibTQB.repository.TelemetryRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.mongodb.client.result.UpdateResult;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.Spy;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.integration.IntegrationMessageHeaderAccessor;
import org.springframework.integration.acks.AcknowledgmentCallback;
import org.springframework.integration.acks.SimpleAcknowledgment;
import org.springframework.integration.mqtt.inbound.MqttPahoMessageDrivenChannelAdapter;
import org.springframework.integration.mqtt.support.MqttHeaders;
import org.springframework.messaging.support.MessageBuilder;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class MqttMessageDispatcherServiceTest {

    @Mock DeviceMetadataCache deviceMetadataCache;
    @Mock AlertService alertService;
    @Mock TelemetryRepository telemetryRepository;
    @Mock TelemetrySanitizerService telemetrySanitizerService;
    @Mock DiscoveredDeviceService discoveredDeviceService;
    @Mock ComfortScoreService comfortScoreService;
    @Mock MongoTemplate mongoTemplate;
    @Mock DeviceWatchdogService deviceWatchdogService;
    @Spy ObjectMapper objectMapper = new ObjectMapper();

    @InjectMocks MqttMessageDispatcherService dispatcherService;

    DeviceMetadata mockDevice;

    @BeforeEach
    void setUp() {
        mockDevice = DeviceMetadata.builder()
                .id("dev-1")
                .hardwareId("ESP32_ROOM_101")
                .roomId("room-1")
                .zoneId("zone-A")
                .deviceType("ESP32_S3")
                .isActive(true)
                .build();
        dispatcherService.lastSeenThrottleCache.invalidateAll();
        dispatcherService.telemetryDedupCache.invalidateAll();
        dispatcherService.mqttDeviceRateLimitBuckets.invalidateAll();
        dispatcherService.resetUnackedInflightCount();
        dispatcherService.lastReconnectAttemptAt.set(null);
        dispatcherService.setDeviceWatchdogService(deviceWatchdogService);
        dispatcherService.setLatestTelemetryCache(null);
        dispatcherService.setMqttInboundAdapterProvider(null);
    }

    @Test
    @DisplayName("dispatch() - Nhận telemetry từ thiết bị hợp lệ -> Cập nhật nguyên tử, đánh giá alert và lưu vào Time-Series")
    void dispatch_telemetry_registeredDevice() {
        when(deviceMetadataCache.get("ESP32_ROOM_101")).thenReturn(Optional.of(mockDevice));
        when(telemetrySanitizerService.sanitize(eq("dev-1"), any())).thenReturn(
                new TelemetrySanitizerService.SanitizedMetrics(
                        AcousticMetrics.builder().noiseAvg(42.0).build(), null, null)
        );

        String json = """
        {
          "hardware_id": "ESP32_ROOM_101",
          "timestamp": %d,
          "wifi_rssi": -65,
          "data": {
            "acoustics": { "noise_avg": 42.0, "noise_peak": 55.0 }
          }
        }
        """.formatted(Instant.now().getEpochSecond());

        var msg = MessageBuilder.withPayload(json)
                .setHeader(MqttHeaders.RECEIVED_TOPIC, "devices/ESP32_ROOM_101/telemetry")
                .build();

        dispatcherService.dispatch(msg);

        verify(mongoTemplate).updateFirst(any(), any(), eq(Device.class));
        verify(telemetryRepository).save(any(TelemetryRecord.class));
        verify(discoveredDeviceService, never()).recordDiscovered(any(), any());
        verify(alertService).evaluateTelemetry(eq("dev-1"), eq("ESP32_ROOM_101"), eq("room-1"), eq("zone-A"), any());
    }

    @Test
    @DisplayName("dispatch() - Nhận telemetry từ thiết bị lạ -> Ghi nhận vào hàng đợi discovery và không lưu DB")
    void dispatch_telemetry_unregisteredDevice() {
        when(deviceMetadataCache.get("ESP32_UNKNOWN")).thenReturn(Optional.empty());

        String json = """
        {
          "hardware_id": "ESP32_UNKNOWN",
          "wifi_rssi": -72,
          "data": { "acoustics": { "noise_avg": 50.0 } }
        }
        """;

        var msg = MessageBuilder.withPayload(json)
                .setHeader(MqttHeaders.RECEIVED_TOPIC, "devices/ESP32_UNKNOWN/telemetry")
                .build();

        dispatcherService.dispatch(msg);

        verify(discoveredDeviceService).recordDiscovered("ESP32_UNKNOWN", -72);
        verify(telemetryRepository, never()).save(any());
        verify(mongoTemplate, never()).updateFirst(any(), any(), eq(Device.class));
        verify(alertService, never()).evaluateTelemetry(any(), any(), any(), any(), any());
    }

    @Test
    @DisplayName("dispatch() - Nhận status (LWT) từ thiết bị đã đăng ký -> Cập nhật offline và invalidate cache")
    void dispatch_status_knownDevice() {
        when(deviceMetadataCache.get("ESP32_ROOM_101")).thenReturn(Optional.of(mockDevice));
        when(mongoTemplate.updateFirst(any(), any(), eq(Device.class)))
                .thenReturn(UpdateResult.acknowledged(1L, 1L, null));

        String json = """
        {
          "hardware_id": "ESP32_ROOM_101",
          "status": "offline",
          "reason": "connection_lost"
        }
        """;

        var msg = MessageBuilder.withPayload(json)
                .setHeader(MqttHeaders.RECEIVED_TOPIC, "devices/ESP32_ROOM_101/status")
                .build();

        dispatcherService.dispatch(msg);

        verify(mongoTemplate).updateFirst(any(), any(), eq(Device.class));
        verify(deviceMetadataCache).invalidate("ESP32_ROOM_101");
        verify(discoveredDeviceService, never()).recordDiscovered(any(), any());
    }

    @Test
    @DisplayName("dispatch() - Phát hiện mạo danh hardware_id trong payload khác topic -> Bỏ qua bản tin (C2)")
    void dispatch_telemetry_hardwareIdMismatch() {
        String json = """
        {
          "hardware_id": "ESP32_ATTACKER_ID",
          "wifi_rssi": -50,
          "data": { "acoustics": { "noise_avg": 90.0 } }
        }
        """;

        var msg = MessageBuilder.withPayload(json)
                .setHeader(MqttHeaders.RECEIVED_TOPIC, "devices/ESP32_ROOM_101/telemetry")
                .build();

        dispatcherService.dispatch(msg);

        verify(deviceMetadataCache, never()).get(any());
        verify(telemetryRepository, never()).save(any());
        verify(mongoTemplate, never()).updateFirst(any(), any(), eq(Device.class));
    }

    @Test
    @DisplayName("dispatch() - Kẹp timestamp năm 1970 (chưa sync NTP) về thời gian server (H4)")
    void dispatch_telemetry_timestampClamping() {
        when(deviceMetadataCache.get("ESP32_ROOM_101")).thenReturn(Optional.of(mockDevice));
        when(telemetrySanitizerService.sanitize(eq("dev-1"), any())).thenReturn(
                new TelemetrySanitizerService.SanitizedMetrics(
                        AcousticMetrics.builder().noiseAvg(42.0).build(), null, null)
        );

        String json = """
        {
          "hardware_id": "ESP32_ROOM_101",
          "timestamp": 100,
          "data": { "acoustics": { "noise_avg": 42.0 } }
        }
        """;

        var msg = MessageBuilder.withPayload(json)
                .setHeader(MqttHeaders.RECEIVED_TOPIC, "devices/ESP32_ROOM_101/telemetry")
                .build();

        dispatcherService.dispatch(msg);

        ArgumentCaptor<TelemetryRecord> captor = ArgumentCaptor.forClass(TelemetryRecord.class);
        verify(telemetryRepository).save(captor.capture());

        Instant savedTs = captor.getValue().getTimestamp();
        assertThat(Duration.between(savedTs, Instant.now()).abs().toSeconds()).isLessThan(5);
    }

    @Test
    @DisplayName("dispatch() - R3: Bỏ qua không lưu DB khi toàn bộ số liệu cảm biến đều null (Empty Record)")
    void dispatch_telemetry_emptyMetrics_discardedWithoutDbInsertion() {
        when(deviceMetadataCache.get("ESP32_ROOM_101")).thenReturn(Optional.of(mockDevice));
        when(telemetrySanitizerService.sanitize(eq("dev-1"), any())).thenReturn(
                new TelemetrySanitizerService.SanitizedMetrics(null, null, null)
        );

        String json = """
        {
          "hardware_id": "ESP32_ROOM_101",
          "timestamp": %d,
          "data": {}
        }
        """.formatted(Instant.now().getEpochSecond());

        var msg = MessageBuilder.withPayload(json)
                .setHeader(MqttHeaders.RECEIVED_TOPIC, "devices/ESP32_ROOM_101/telemetry")
                .build();

        dispatcherService.dispatch(msg);

        verify(telemetryRepository, never()).save(any());
    }

    @Test
    @DisplayName("dispatch() - R4: Throttling ghi lastSeenAt trong 30 giây (chỉ update MongoDB 1 lần)")
    void dispatch_telemetry_throttling_lastSeenAtOnlyUpdatedOnceWithin30s() {
        when(deviceMetadataCache.get("ESP32_ROOM_101")).thenReturn(Optional.of(mockDevice));
        when(telemetrySanitizerService.sanitize(eq("dev-1"), any())).thenReturn(
                new TelemetrySanitizerService.SanitizedMetrics(
                        AcousticMetrics.builder().noiseAvg(40.0).build(), null, null)
        );

        long nowSec = Instant.now().getEpochSecond();
        String json1 = """
        {
          "hardware_id": "ESP32_ROOM_101",
          "timestamp": %d,
          "data": { "acoustics": { "noise_avg": 40.0 } }
        }
        """.formatted(nowSec - 1);
        String json2 = """
        {
          "hardware_id": "ESP32_ROOM_101",
          "timestamp": %d,
          "data": { "acoustics": { "noise_avg": 40.0 } }
        }
        """.formatted(nowSec);

        var msg1 = MessageBuilder.withPayload(json1)
                .setHeader(MqttHeaders.RECEIVED_TOPIC, "devices/ESP32_ROOM_101/telemetry")
                .build();
        var msg2 = MessageBuilder.withPayload(json2)
                .setHeader(MqttHeaders.RECEIVED_TOPIC, "devices/ESP32_ROOM_101/telemetry")
                .build();

        dispatcherService.dispatch(msg1);
        dispatcherService.dispatch(msg2);

        verify(mongoTemplate, times(1)).updateFirst(any(), any(), eq(Device.class));
        verify(telemetryRepository, times(2)).save(any(TelemetryRecord.class));
    }

    @Test
    @DisplayName("dispatch() - R1: Hỗ trợ timestamp 13 chữ số (epoch milliseconds)")
    void dispatch_telemetry_13DigitTimestamp_supportedCorrectly() {
        when(deviceMetadataCache.get("ESP32_ROOM_101")).thenReturn(Optional.of(mockDevice));
        when(telemetrySanitizerService.sanitize(eq("dev-1"), any())).thenReturn(
                new TelemetrySanitizerService.SanitizedMetrics(
                        AcousticMetrics.builder().noiseAvg(43.0).build(), null, null)
        );

        long nowMillis = System.currentTimeMillis();
        String json = """
        {
          "hardware_id": "ESP32_ROOM_101",
          "timestamp": %d,
          "data": { "acoustics": { "noise_avg": 43.0 } }
        }
        """.formatted(nowMillis);

        var msg = MessageBuilder.withPayload(json)
                .setHeader(MqttHeaders.RECEIVED_TOPIC, "devices/ESP32_ROOM_101/telemetry")
                .build();

        dispatcherService.dispatch(msg);

        ArgumentCaptor<TelemetryRecord> captor = ArgumentCaptor.forClass(TelemetryRecord.class);
        verify(telemetryRepository).save(captor.capture());

        Instant savedTs = captor.getValue().getTimestamp();
        assertThat(savedTs.toEpochMilli()).isEqualTo(nowMillis);
    }

    @Test
    @DisplayName("dispatch() - Tính toán và lưu trữ ComfortScoreRecord vào TelemetryRecord")
    void dispatch_telemetry_comfortScoreSaved() {
        when(deviceMetadataCache.get("ESP32_ROOM_101")).thenReturn(Optional.of(mockDevice));
        TelemetrySanitizerService.SanitizedMetrics metrics = new TelemetrySanitizerService.SanitizedMetrics(
                AcousticMetrics.builder().noiseAvg(34.0).build(), null, null
        );
        when(telemetrySanitizerService.sanitize(eq("dev-1"), any())).thenReturn(metrics);

        ComfortScoreRecord expectedComfort = ComfortScoreRecord.builder()
                .overall(100.0)
                .grade("Platinum")
                .acousticScore(100.0)
                .build();
        when(comfortScoreService.calculateForRoom(eq(metrics), eq("room-1"))).thenReturn(expectedComfort);

        String json = """
        {
          "hardware_id": "ESP32_ROOM_101",
          "timestamp": %d,
          "data": { "acoustics": { "noise_avg": 34.0 } }
        }
        """.formatted(Instant.now().getEpochSecond());

        var msg = MessageBuilder.withPayload(json)
                .setHeader(MqttHeaders.RECEIVED_TOPIC, "devices/ESP32_ROOM_101/telemetry")
                .build();

        dispatcherService.dispatch(msg);

        ArgumentCaptor<TelemetryRecord> captor = ArgumentCaptor.forClass(TelemetryRecord.class);
        verify(telemetryRepository).save(captor.capture());

        assertThat(captor.getValue().getComfortScore()).isEqualTo(expectedComfort);
        verify(comfortScoreService).calculateForRoom(eq(metrics), eq("room-1"));
    }

    @Test
    @DisplayName("Semaphore - Khi cạn kiệt permits, ghi log WARN và an toàn bỏ qua lưu Time-Series không chặn vô hạn")
    void dispatch_telemetry_semaphoreTimeout_dropsSafely() {
        when(deviceMetadataCache.get("ESP32_ROOM_101")).thenReturn(Optional.of(mockDevice));
        when(telemetrySanitizerService.sanitize(eq("dev-1"), any())).thenReturn(
                new TelemetrySanitizerService.SanitizedMetrics(
                        AcousticMetrics.builder().noiseAvg(50.0).build(), null, null)
        );

        int permits = dispatcherService.mongoWriteSemaphore.drainPermits();
        try {
            String json = """
            {
              "hardware_id": "ESP32_ROOM_101",
              "timestamp": %d,
              "data": { "acoustics": { "noise_avg": 50.0 } }
            }
            """.formatted(Instant.now().getEpochSecond());

            var msg = MessageBuilder.withPayload(json)
                    .setHeader(MqttHeaders.RECEIVED_TOPIC, "devices/ESP32_ROOM_101/telemetry")
                    .build();

            dispatcherService.dispatch(msg);

            verify(telemetryRepository, never()).save(any());
        } finally {
            dispatcherService.mongoWriteSemaphore.release(permits);
        }

        assertThat(dispatcherService.mongoWriteSemaphore.availablePermits()).isEqualTo(permits);
    }

    @Test
    @DisplayName("Pipeline order: telemetrySanitizerService.sanitize runs strictly BEFORE alertService.evaluateTelemetry")
    void dispatch_telemetry_sanitizesBeforeAlertEvaluation() {
        when(deviceMetadataCache.get("ESP32_ROOM_101")).thenReturn(Optional.of(mockDevice));
        TelemetrySanitizerService.SanitizedMetrics metrics = new TelemetrySanitizerService.SanitizedMetrics(
                AcousticMetrics.builder().noiseAvg(45.0).build(), null, null
        );
        when(telemetrySanitizerService.sanitize(eq("dev-1"), any())).thenReturn(metrics);

        String json = """
        {
          "hardware_id": "ESP32_ROOM_101",
          "timestamp": %d,
          "data": { "acoustics": { "noise_avg": 45.0 } }
        }
        """.formatted(Instant.now().getEpochSecond());

        var msg = MessageBuilder.withPayload(json)
                .setHeader(MqttHeaders.RECEIVED_TOPIC, "devices/ESP32_ROOM_101/telemetry")
                .build();

        dispatcherService.dispatch(msg);

        org.mockito.InOrder inOrder = inOrder(telemetrySanitizerService, alertService);
        inOrder.verify(telemetrySanitizerService).sanitize(eq("dev-1"), any());
        inOrder.verify(alertService).evaluateTelemetry(eq("dev-1"), eq("ESP32_ROOM_101"), eq("room-1"), eq("zone-A"), any());
    }

    @Test
    @DisplayName("LWT offline status message triggers triggerDeviceOfflineAlert and records in watchdog")
    void dispatch_status_lwtOffline_triggersOfflineAlertAndRecordsWatchdog() {
        when(mongoTemplate.updateFirst(any(), any(), eq(Device.class)))
                .thenReturn(UpdateResult.acknowledged(1, 1L, null));
        when(deviceMetadataCache.get("ESP32_ROOM_101")).thenReturn(Optional.of(mockDevice));

        String json = """
        {
          "hardware_id": "ESP32_ROOM_101",
          "status": "offline",
          "reason": "LWT connection lost"
        }
        """;

        var msg = MessageBuilder.withPayload(json)
                .setHeader(MqttHeaders.RECEIVED_TOPIC, "devices/ESP32_ROOM_101/status")
                .build();

        dispatcherService.dispatch(msg);

        verify(alertService).triggerDeviceOfflineAlert("dev-1", "ESP32_ROOM_101", "room-1", "zone-A");
        verify(deviceWatchdogService).recordOfflineDevice("ESP32_ROOM_101");
        verify(deviceMetadataCache).invalidate("ESP32_ROOM_101");
    }

    @Test
    @DisplayName("dispatch() - Giải mã JSON chỉ có acoustics.noise và tính/lưu noiseAvg + noisePeak thông qua TelemetrySanitizerService")
    void dispatch_telemetry_rawNoiseField_computesAndSavesAcousticMetrics() {
        TelemetrySanitizerService realSanitizer = new TelemetrySanitizerService();
        MqttMessageDispatcherService realDispatcher = new MqttMessageDispatcherService(
                objectMapper,
                deviceMetadataCache,
                alertService,
                telemetryRepository,
                realSanitizer,
                discoveredDeviceService,
                comfortScoreService,
                mongoTemplate
        );
        realDispatcher.setDeviceWatchdogService(deviceWatchdogService);

        when(deviceMetadataCache.get("ESP32_ROOM_101")).thenReturn(Optional.of(mockDevice));

        String json = """
        {
          "hardware_id": "ESP32_ROOM_101",
          "timestamp": %d,
          "wifi_rssi": -60,
          "data": {
            "acoustics": { "noise": 86.0 },
            "environment": { "temperature": 24.5, "humidity": 55.0, "lux": 420.0 }
          }
        }
        """.formatted(Instant.now().toEpochMilli());

        var msg = MessageBuilder.withPayload(json)
                .setHeader(MqttHeaders.RECEIVED_TOPIC, "devices/ESP32_ROOM_101/telemetry")
                .build();

        realDispatcher.dispatch(msg);

        ArgumentCaptor<TelemetryRecord> captor = ArgumentCaptor.forClass(TelemetryRecord.class);
        verify(telemetryRepository).save(captor.capture());
        assertThat(captor.getValue().getAcoustics()).isNotNull();
        assertThat(captor.getValue().getAcoustics().getNoiseAvg()).isEqualTo(86.0);
        assertThat(captor.getValue().getAcoustics().getNoisePeak()).isEqualTo(86.0);
        verify(alertService).evaluateTelemetry(eq("dev-1"), eq("ESP32_ROOM_101"), eq("room-1"), eq("zone-A"), any());
    }

    @Test
    @DisplayName("Hạng mục 2 Test 5 (Store-and-Forward trễ > 60s): Bản tin timestamp = now - 120s (40°C) vẫn lưu MongoDB nhưng KHÔNG gọi alertService.evaluateTelemetry()")
    void dispatch_telemetry_staleBufferedPacket_savesHistoryButSkipsAlertFsm() {
        when(deviceMetadataCache.get("ESP32_ROOM_101")).thenReturn(Optional.of(mockDevice));
        when(telemetrySanitizerService.sanitize(eq("dev-1"), any(), eq(false))).thenReturn(
                new TelemetrySanitizerService.SanitizedMetrics(
                        null, null, EnvironmentMetrics.builder().temperature(40.0).build())
        );

        long staleEpochSeconds = Instant.now().minusSeconds(120).getEpochSecond();
        String json = """
        {
          "hardware_id": "ESP32_ROOM_101",
          "timestamp": %d,
          "data": {
            "environment": { "temperature": 40.0 }
          }
        }
        """.formatted(staleEpochSeconds);

        var msg = MessageBuilder.withPayload(json)
                .setHeader(MqttHeaders.RECEIVED_TOPIC, "devices/ESP32_ROOM_101/telemetry")
                .build();

        dispatcherService.dispatch(msg);

        ArgumentCaptor<TelemetryRecord> captor = ArgumentCaptor.forClass(TelemetryRecord.class);
        verify(telemetryRepository, times(1)).save(captor.capture());
        assertThat(captor.getValue().getTimestamp().getEpochSecond()).isEqualTo(staleEpochSeconds);
        assertThat(captor.getValue().getEnvironment().getTemperature()).isEqualTo(40.0);

        verify(alertService, never()).evaluateTelemetry(any(), any(), any(), any(), any());
        verify(alertService, never()).evaluateTelemetry(any(), any(), any(), any());
    }

    @Test
    @DisplayName("Hạng mục 2 (Store-and-Forward millis trễ > 60s vs trễ nhẹ 30s): Millis > 60s bỏ qua FSM; bản tin trễ 30s vẫn đánh giá FSM")
    void dispatch_telemetry_staleMillisSkipped_whileRecentWithin60sEvaluated() {
        when(deviceMetadataCache.get("ESP32_ROOM_101")).thenReturn(Optional.of(mockDevice));
        var tempMetrics = new TelemetrySanitizerService.SanitizedMetrics(
                null, null, EnvironmentMetrics.builder().temperature(39.0).build());
        when(telemetrySanitizerService.sanitize(eq("dev-1"), any(), eq(false))).thenReturn(tempMetrics);
        when(telemetrySanitizerService.sanitize(eq("dev-1"), any())).thenReturn(tempMetrics);

        long staleMillis = Instant.now().minusSeconds(120).toEpochMilli();
        String staleJson = """
        {
          "hardware_id": "ESP32_ROOM_101",
          "timestamp": %d,
          "data": { "environment": { "temperature": 39.0 } }
        }
        """.formatted(staleMillis);

        dispatcherService.dispatch(MessageBuilder.withPayload(staleJson)
                .setHeader(MqttHeaders.RECEIVED_TOPIC, "devices/ESP32_ROOM_101/telemetry")
                .build());

        verify(telemetryRepository, times(1)).save(any(TelemetryRecord.class));
        verify(alertService, never()).evaluateTelemetry(any(), any(), any(), any(), any());

        long recentMillis = Instant.now().minusSeconds(30).toEpochMilli();
        String recentJson = """
        {
          "hardware_id": "ESP32_ROOM_101",
          "timestamp": %d,
          "data": { "environment": { "temperature": 39.0 } }
        }
        """.formatted(recentMillis);

        dispatcherService.dispatch(MessageBuilder.withPayload(recentJson)
                .setHeader(MqttHeaders.RECEIVED_TOPIC, "devices/ESP32_ROOM_101/telemetry")
                .build());

        verify(telemetryRepository, times(2)).save(any(TelemetryRecord.class));
        verify(alertService, times(1)).evaluateTelemetry(eq("dev-1"), eq("ESP32_ROOM_101"), eq("room-1"), eq("zone-A"), any());
    }

    @Test
    @DisplayName("Hạng mục 9: Cảm biến hỏng hoàn toàn (-99.0°C, empty clean metrics) vẫn gọi evaluateSensorHealth nhưng không lưu TelemetryRecord rỗng vào DB")
    void dispatch_telemetry_completelyMalfunctioningSensor_evaluatesSensorHealthWithoutSavingEmptyRecord() {
        TelemetrySanitizerService realSanitizer = new TelemetrySanitizerService();
        MqttMessageDispatcherService realDispatcher = new MqttMessageDispatcherService(
                objectMapper,
                deviceMetadataCache,
                alertService,
                telemetryRepository,
                realSanitizer,
                discoveredDeviceService,
                comfortScoreService,
                mongoTemplate
        );
        realDispatcher.setDeviceWatchdogService(deviceWatchdogService);
        when(deviceMetadataCache.get("ESP32_ROOM_101")).thenReturn(Optional.of(mockDevice));

        String json = """
        {
          "hardware_id": "ESP32_ROOM_101",
          "timestamp": %d,
          "data": {
            "environment": { "temperature": -99.0 }
          }
        }
        """.formatted(Instant.now().getEpochSecond());

        var msg = MessageBuilder.withPayload(json)
                .setHeader(MqttHeaders.RECEIVED_TOPIC, "devices/ESP32_ROOM_101/telemetry")
                .build();

        realDispatcher.dispatch(msg);

        verify(alertService).evaluateSensorHealth(
                eq("dev-1"),
                eq("ESP32_ROOM_101"),
                eq("room-1"),
                eq("zone-A"),
                eq(true),
                eq(false),
                eq(List.of("env.temperature"))
        );
        verify(telemetryRepository, never()).save(any());
        verify(alertService, never()).evaluateTelemetry(any(), any(), any(), any(), any());
    }

    @Test
    @DisplayName("Hạng mục 9: Bản tin hợp lệ gọi evaluateSensorHealth(false, true, []) song song với evaluateTelemetry & lưu Time-Series")
    void dispatch_telemetry_validPacket_callsEvaluateSensorHealthHealthy() {
        TelemetrySanitizerService realSanitizer = new TelemetrySanitizerService();
        MqttMessageDispatcherService realDispatcher = new MqttMessageDispatcherService(
                objectMapper,
                deviceMetadataCache,
                alertService,
                telemetryRepository,
                realSanitizer,
                discoveredDeviceService,
                comfortScoreService,
                mongoTemplate
        );
        realDispatcher.setDeviceWatchdogService(deviceWatchdogService);
        when(deviceMetadataCache.get("ESP32_ROOM_101")).thenReturn(Optional.of(mockDevice));

        String json = """
        {
          "hardware_id": "ESP32_ROOM_101",
          "timestamp": %d,
          "data": {
            "environment": { "temperature": 25.0, "humidity": 55.0 }
          }
        }
        """.formatted(Instant.now().getEpochSecond());

        var msg = MessageBuilder.withPayload(json)
                .setHeader(MqttHeaders.RECEIVED_TOPIC, "devices/ESP32_ROOM_101/telemetry")
                .build();

        realDispatcher.dispatch(msg);

        verify(alertService).evaluateSensorHealth(
                eq("dev-1"),
                eq("ESP32_ROOM_101"),
                eq("room-1"),
                eq("zone-A"),
                eq(false),
                eq(true),
                eq(List.of())
        );
        verify(alertService).evaluateTelemetry(eq("dev-1"), eq("ESP32_ROOM_101"), eq("room-1"), eq("zone-A"), any());
        verify(telemetryRepository).save(any(TelemetryRecord.class));
    }

    @Test
    @DisplayName("Hạng mục 9: Bản tin trễ > 60s (store-and-forward) chứa giá trị ngoài dải cũng bỏ qua evaluateSensorHealth")
    void dispatch_telemetry_staleBufferedOutOfBoundsPacket_skipsEvaluateSensorHealth() {
        TelemetrySanitizerService realSanitizer = new TelemetrySanitizerService();
        MqttMessageDispatcherService realDispatcher = new MqttMessageDispatcherService(
                objectMapper,
                deviceMetadataCache,
                alertService,
                telemetryRepository,
                realSanitizer,
                discoveredDeviceService,
                comfortScoreService,
                mongoTemplate
        );
        realDispatcher.setDeviceWatchdogService(deviceWatchdogService);
        when(deviceMetadataCache.get("ESP32_ROOM_101")).thenReturn(Optional.of(mockDevice));

        String staleJson = """
        {
          "hardware_id": "ESP32_ROOM_101",
          "timestamp": %d,
          "data": {
            "environment": { "temperature": -99.0 }
          }
        }
        """.formatted(Instant.now().minusSeconds(120).getEpochSecond());

        var msg = MessageBuilder.withPayload(staleJson)
                .setHeader(MqttHeaders.RECEIVED_TOPIC, "devices/ESP32_ROOM_101/telemetry")
                .build();

        realDispatcher.dispatch(msg);

        verify(alertService, never()).evaluateSensorHealth(any(), any(), any(), any(), anyBoolean(), anyBoolean(), any());
        verify(alertService, never()).evaluateSensorHealth(any(), any(), any(), any(), anyBoolean(), anyBoolean());
        verify(telemetryRepository, never()).save(any());
    }

    @Test
    @DisplayName("Gói trễ > 60s KHÔNG ghi đè latestTelemetryCache, trong khi gói Live cập nhật latestTelemetryCache, lastWifiRssi và bỏ qua an toàn khối ups")
    void dispatch_telemetry_staleSkipsLiveCache_whileLiveUpdatesCacheRssiCo2AndIgnoresUps() {
        TelemetrySanitizerService realSanitizer = new TelemetrySanitizerService();
        LatestTelemetryCache mockLatestCache = mock(LatestTelemetryCache.class);
        MqttMessageDispatcherService realDispatcher = new MqttMessageDispatcherService(
                objectMapper,
                deviceMetadataCache,
                alertService,
                telemetryRepository,
                realSanitizer,
                discoveredDeviceService,
                comfortScoreService,
                mongoTemplate
        );
        realDispatcher.setDeviceWatchdogService(deviceWatchdogService);
        realDispatcher.setLatestTelemetryCache(mockLatestCache);
        when(deviceMetadataCache.get("ESP32_ROOM_101")).thenReturn(Optional.of(mockDevice));

        long staleMillis = Instant.now().minusSeconds(120).toEpochMilli();
        String staleJson = """
        {
          "hardware_id": "ESP32_ROOM_101",
          "timestamp": %d,
          "wifi_rssi": -82,
          "data": {
            "environment": { "temperature": 29.0, "co2": 950 }
          },
          "ups": { "power_mode": 1, "battery_pct": 100 }
        }
        """.formatted(staleMillis);

        realDispatcher.dispatch(MessageBuilder.withPayload(staleJson)
                .setHeader(MqttHeaders.RECEIVED_TOPIC, "devices/ESP32_ROOM_101/telemetry")
                .build());

        verify(telemetryRepository, times(1)).save(any(TelemetryRecord.class));
        verify(mockLatestCache, never()).putRoomTelemetry(any(), any());
        verify(mongoTemplate, never()).updateFirst(
                any(),
                argThat((org.springframework.data.mongodb.core.query.Update u) ->
                        u.getUpdateObject().toString().contains("lastWifiRssi")),
                eq(Device.class)
        );

        realDispatcher.lastSeenThrottleCache.invalidateAll();
        long liveMillis = Instant.now().toEpochMilli();
        String liveJson = """
        {
          "hardware_id": "ESP32_ROOM_101",
          "timestamp": %d,
          "wifi_rssi": -61,
          "data": {
            "acoustics": { "noise": 44.0 },
            "environment": { "temperature": 24.5, "humidity": 55.0, "lux": 420.0, "co2": 580 }
          },
          "ups": { "power_mode": 1, "battery_pct": 100 }
        }
        """.formatted(liveMillis);

        realDispatcher.dispatch(MessageBuilder.withPayload(liveJson)
                .setHeader(MqttHeaders.RECEIVED_TOPIC, "devices/ESP32_ROOM_101/telemetry")
                .build());

        ArgumentCaptor<TelemetryRecord> recCaptor = ArgumentCaptor.forClass(TelemetryRecord.class);
        verify(telemetryRepository, times(2)).save(recCaptor.capture());
        TelemetryRecord liveRecord = recCaptor.getAllValues().get(1);
        assertThat(liveRecord.getEnvironment().getCo2()).isEqualTo(580.0);

        verify(mockLatestCache, times(1)).putRoomTelemetry(eq("room-1"), argThat(resp ->
                resp.getEnvironment() != null && Double.valueOf(580.0).equals(resp.getEnvironment().getCo2())));

        verify(mongoTemplate).updateFirst(
                any(),
                argThat((org.springframework.data.mongodb.core.query.Update update) ->
                        update.getUpdateObject().get("$set", org.bson.Document.class) != null
                                && Integer.valueOf(-61).equals(update.getUpdateObject().get("$set", org.bson.Document.class).getInteger("lastWifiRssi"))),
                eq(Device.class)
        );
    }

    @Test
    @DisplayName("dispatch() - Chống trùng QoS 1 theo (hardwareId, timestamp) và không gọi DB/Alert lần thứ 2")
    void dispatch_telemetry_duplicateQos1_ignoredAndAcknowledged() {
        when(deviceMetadataCache.get("ESP32_ROOM_101")).thenReturn(Optional.of(mockDevice));
        when(telemetrySanitizerService.sanitize(eq("dev-1"), any())).thenReturn(
                new TelemetrySanitizerService.SanitizedMetrics(
                        AcousticMetrics.builder().noiseAvg(44.0).build(), null, null)
        );

        long ts = Instant.now().toEpochMilli();
        String json = """
        {
          "hardware_id": "ESP32_ROOM_101",
          "timestamp": %d,
          "data": { "acoustics": { "noise_avg": 44.0 } }
        }
        """.formatted(ts);

        AcknowledgmentCallback ack1 = mock(AcknowledgmentCallback.class);
        AcknowledgmentCallback ack2 = mock(AcknowledgmentCallback.class);

        dispatcherService.dispatch(MessageBuilder.withPayload(json)
                .setHeader(MqttHeaders.RECEIVED_TOPIC, "devices/ESP32_ROOM_101/telemetry")
                .setHeader(IntegrationMessageHeaderAccessor.ACKNOWLEDGMENT_CALLBACK, ack1)
                .build());
        dispatcherService.dispatch(MessageBuilder.withPayload(json)
                .setHeader(MqttHeaders.RECEIVED_TOPIC, "devices/ESP32_ROOM_101/telemetry")
                .setHeader(IntegrationMessageHeaderAccessor.ACKNOWLEDGMENT_CALLBACK, ack2)
                .build());

        verify(telemetryRepository, times(1)).save(any(TelemetryRecord.class));
        verify(alertService, times(1)).evaluateTelemetry(any(), any(), any(), any(), any());
        verify(ack1, times(1)).acknowledge();
        verify(ack2, times(1)).acknowledge();
    }

    @Test
    @DisplayName("dispatch() - Không ACK và không gọi evaluateTelemetry khi lưu MongoDB gặp lỗi tạm thời")
    void dispatch_telemetry_dbFailure_doesNotAcknowledgeAndAllowsRetry() {
        when(deviceMetadataCache.get("ESP32_ROOM_101")).thenReturn(Optional.of(mockDevice));
        when(telemetrySanitizerService.sanitize(eq("dev-1"), any())).thenReturn(
                new TelemetrySanitizerService.SanitizedMetrics(
                        AcousticMetrics.builder().noiseAvg(48.0).build(), null, null)
        );
        when(telemetryRepository.save(any(TelemetryRecord.class)))
                .thenThrow(new RuntimeException("Mongo transient write failure"))
                .thenAnswer(inv -> inv.getArgument(0));

        long ts = Instant.now().toEpochMilli();
        String json = """
        {
          "hardware_id": "ESP32_ROOM_101",
          "timestamp": %d,
          "data": { "acoustics": { "noise_avg": 48.0 } }
        }
        """.formatted(ts);

        AcknowledgmentCallback ack1 = mock(AcknowledgmentCallback.class);
        dispatcherService.dispatch(MessageBuilder.withPayload(json)
                .setHeader(MqttHeaders.RECEIVED_TOPIC, "devices/ESP32_ROOM_101/telemetry")
                .setHeader(IntegrationMessageHeaderAccessor.ACKNOWLEDGMENT_CALLBACK, ack1)
                .build());

        verify(ack1, never()).acknowledge();
        verify(alertService, never()).evaluateTelemetry(any(), any(), any(), any(), any());

        AcknowledgmentCallback ack2 = mock(AcknowledgmentCallback.class);
        dispatcherService.dispatch(MessageBuilder.withPayload(json)
                .setHeader(MqttHeaders.RECEIVED_TOPIC, "devices/ESP32_ROOM_101/telemetry")
                .setHeader(IntegrationMessageHeaderAccessor.ACKNOWLEDGMENT_CALLBACK, ack2)
                .build());

        verify(ack2, times(1)).acknowledge();
        verify(alertService, times(1)).evaluateTelemetry(any(), any(), any(), any(), any());
    }

    @Test
    @DisplayName("dispatch() - Gói rỗng KHÔNG cập nhật lastSeenAt hay watchdog")
    void dispatch_telemetry_emptyRecord_doesNotUpdateLastSeenOrWatchdog() {
        when(deviceMetadataCache.get("ESP32_ROOM_101")).thenReturn(Optional.of(mockDevice));
        when(telemetrySanitizerService.sanitize(eq("dev-1"), any())).thenReturn(
                TelemetrySanitizerService.SanitizedMetrics.builder()
                        .hasValidRawReading(false)
                        .hasOutOfBoundsSensor(false)
                        .allValidReadings(false)
                        .malfunctioningSensors(List.of())
                        .build()
        );

        String json = """
        {
          "hardware_id": "ESP32_ROOM_101",
          "timestamp": %d,
          "data": {}
        }
        """.formatted(Instant.now().getEpochSecond());

        dispatcherService.dispatch(MessageBuilder.withPayload(json)
                .setHeader(MqttHeaders.RECEIVED_TOPIC, "devices/ESP32_ROOM_101/telemetry")
                .build());

        verify(deviceWatchdogService, never()).handleIncomingTelemetry(any());
        verify(mongoTemplate, never()).updateFirst(any(), any(), eq(Device.class));
        verify(telemetryRepository, never()).save(any());
    }

    @Test
    @DisplayName("dispatch() - Gói is_replay=true thiếu timestamp được xử lý như stale packet")
    void dispatch_telemetry_isReplayWithoutTimestamp_treatedAsStale() {
        when(deviceMetadataCache.get("ESP32_ROOM_101")).thenReturn(Optional.of(mockDevice));
        when(telemetrySanitizerService.sanitize(eq("dev-1"), any(), eq(false))).thenReturn(
                new TelemetrySanitizerService.SanitizedMetrics(
                        null, null, EnvironmentMetrics.builder().temperature(26.5).build())
        );

        String json = """
        {
          "hardware_id": "ESP32_ROOM_101",
          "is_replay": true,
          "data": { "environment": { "temperature": 26.5 } }
        }
        """;

        dispatcherService.dispatch(MessageBuilder.withPayload(json)
                .setHeader(MqttHeaders.RECEIVED_TOPIC, "devices/ESP32_ROOM_101/telemetry")
                .build());

        verify(telemetryRepository, times(1)).save(any(TelemetryRecord.class));
        verify(alertService, never()).evaluateTelemetry(any(), any(), any(), any(), any());
    }

    @Test
    @DisplayName("dispatch() - Từ chối gói status có giá trị lạ, thiếu hardware_id hoặc từ thiết bị bị vô hiệu hóa")
    void dispatch_status_whitelistInactiveAndMissingHardwareId() {
        String missingHw = """
        {
          "status": "offline"
        }
        """;
        dispatcherService.dispatch(MessageBuilder.withPayload(missingHw)
                .setHeader(MqttHeaders.RECEIVED_TOPIC, "devices/ESP32_ROOM_101/status")
                .build());

        String invalidStatus = """
        {
          "hardware_id": "ESP32_ROOM_101",
          "status": "rebooting"
        }
        """;
        dispatcherService.dispatch(MessageBuilder.withPayload(invalidStatus)
                .setHeader(MqttHeaders.RECEIVED_TOPIC, "devices/ESP32_ROOM_101/status")
                .build());

        DeviceMetadata inactiveDevice = DeviceMetadata.builder()
                .id("dev-inactive")
                .hardwareId("ESP32_INACTIVE")
                .roomId("room-1")
                .zoneId("zone-A")
                .isActive(false)
                .build();
        when(deviceMetadataCache.get("ESP32_INACTIVE")).thenReturn(Optional.of(inactiveDevice));
        String inactiveStatus = """
        {
          "hardware_id": "ESP32_INACTIVE",
          "status": "online"
        }
        """;
        dispatcherService.dispatch(MessageBuilder.withPayload(inactiveStatus)
                .setHeader(MqttHeaders.RECEIVED_TOPIC, "devices/ESP32_INACTIVE/status")
                .build());

        verify(mongoTemplate, never()).updateFirst(any(), any(), eq(Device.class));
        verify(alertService, never()).triggerDeviceOfflineAlert(any(), any(), any(), any());
    }

    @Test
    @DisplayName("dispatch() - Chặn noisy-neighbor MQTT vượt hạn ngạch burst 60 gói mỗi thiết bị")
    void dispatch_telemetry_perDeviceRateLimitDropsExcess() {
        when(deviceMetadataCache.get("ESP32_FLOOD")).thenReturn(Optional.empty());
        long baseTs = Instant.now().toEpochMilli();

        for (int i = 0; i < 100; i++) {
            String json = """
            {
              "hardware_id": "ESP32_FLOOD",
              "timestamp": %d,
              "data": { "acoustics": { "noise_avg": 42.0 } }
            }
            """.formatted(baseTs + i);
            dispatcherService.dispatch(MessageBuilder.withPayload(json)
                    .setHeader(MqttHeaders.RECEIVED_TOPIC, "devices/ESP32_FLOOD/telemetry")
                    .build());
        }

        verify(discoveredDeviceService, atLeast(60)).recordDiscovered(eq("ESP32_FLOOD"), any());
        verify(discoveredDeviceService, atMost(75)).recordDiscovered(eq("ESP32_FLOOD"), any());
    }

    @Test
    @DisplayName("dispatch() - Hai gói khác dữ liệu cùng 1 giây epoch-second đều được lưu, không bị dedup nhầm")
    void dispatch_telemetry_distinctPayloadsInSameEpochSecond_bothSaved() {
        when(deviceMetadataCache.get("ESP32_ROOM_101")).thenReturn(Optional.of(mockDevice));
        when(telemetrySanitizerService.sanitize(eq("dev-1"), any())).thenReturn(
                new TelemetrySanitizerService.SanitizedMetrics(
                        AcousticMetrics.builder().noiseAvg(44.0).build(), null, null)
        );

        long epochSec = Instant.now().getEpochSecond();
        String json1 = """
        {
          "hardware_id": "ESP32_ROOM_101",
          "timestamp": %d,
          "data": { "acoustics": { "noise_avg": 44.0 } }
        }
        """.formatted(epochSec);
        String json2 = """
        {
          "hardware_id": "ESP32_ROOM_101",
          "timestamp": %d,
          "data": { "acoustics": { "noise_avg": 47.5 } }
        }
        """.formatted(epochSec);

        dispatcherService.dispatch(MessageBuilder.withPayload(json1)
                .setHeader(MqttHeaders.RECEIVED_TOPIC, "devices/ESP32_ROOM_101/telemetry")
                .build());
        dispatcherService.dispatch(MessageBuilder.withPayload(json2)
                .setHeader(MqttHeaders.RECEIVED_TOPIC, "devices/ESP32_ROOM_101/telemetry")
                .build());

        verify(telemetryRepository, times(2)).save(any(TelemetryRecord.class));
    }

    @Test
    @DisplayName("dispatch() - Bỏ qua topic chứa ký tự không hợp lệ (+/#) và không ghi LWT offline thiết bị lạ vào discovery")
    void dispatch_invalidTopicHardwareIdAndUnknownOfflineLwt_notRecordedInDiscovery() {
        String invalidTopicPayload = """
        {
          "hardware_id": "BAD+ID#1",
          "status": "online"
        }
        """;
        dispatcherService.dispatch(MessageBuilder.withPayload(invalidTopicPayload)
                .setHeader(MqttHeaders.RECEIVED_TOPIC, "devices/BAD+ID#1/status")
                .build());

        when(deviceMetadataCache.get("ESP32_NEW_OFF")).thenReturn(Optional.empty());
        String unknownOfflinePayload = """
        {
          "hardware_id": "ESP32_NEW_OFF",
          "status": "offline",
          "reason": "lwt"
        }
        """;
        dispatcherService.dispatch(MessageBuilder.withPayload(unknownOfflinePayload)
                .setHeader(MqttHeaders.RECEIVED_TOPIC, "devices/ESP32_NEW_OFF/status")
                .build());

        verify(discoveredDeviceService, never()).recordDiscovered(any(), any());
    }

    @Test
    @DisplayName("dispatch() - LWT offline đến muộn ngay sau online bị bỏ qua; offline hợp lệ xóa cache telemetry phòng")
    void dispatch_status_staleLwtIgnoredAndValidOfflineEvictsLatestCache() {
        LatestTelemetryCache latestCache = mock(LatestTelemetryCache.class);
        dispatcherService.setLatestTelemetryCache(latestCache);
        when(deviceMetadataCache.get("ESP32_ROOM_101")).thenReturn(Optional.of(mockDevice));
        when(mongoTemplate.updateFirst(any(), any(), eq(Device.class)))
                .thenReturn(UpdateResult.acknowledged(1L, 1L, null));

        dispatcherService.lastSeenThrottleCache.put("ESP32_ROOM_101", Instant.now());

        String staleLwtJson = """
        {
          "hardware_id": "ESP32_ROOM_101",
          "status": "offline",
          "reason": "lwt"
        }
        """;
        dispatcherService.dispatch(MessageBuilder.withPayload(staleLwtJson)
                .setHeader(MqttHeaders.RECEIVED_TOPIC, "devices/ESP32_ROOM_101/status")
                .build());

        verify(mongoTemplate, never()).updateFirst(any(), any(), eq(Device.class));
        verify(latestCache, never()).removeDeviceTelemetry(any(), any());

        dispatcherService.lastSeenThrottleCache.invalidateAll();
        String validOfflineJson = """
        {
          "hardware_id": "ESP32_ROOM_101",
          "status": "offline",
          "reason": "lwt"
        }
        """;
        dispatcherService.dispatch(MessageBuilder.withPayload(validOfflineJson)
                .setHeader(MqttHeaders.RECEIVED_TOPIC, "devices/ESP32_ROOM_101/status")
                .build());

        verify(mongoTemplate, times(1)).updateFirst(any(), any(), eq(Device.class));
        verify(latestCache, times(1)).removeDeviceTelemetry("room-1", "dev-1");
    }

    @Test
    @DisplayName("dispatch() - Khi số bản tin unacked chạm ngưỡng 10 -> kích hoạt recycle adapter chống tắc cửa sổ inflight")
    void dispatch_unackedReachesThreshold_recyclesInboundAdapter() {
        @SuppressWarnings("unchecked")
        ObjectProvider<MqttPahoMessageDrivenChannelAdapter> provider = mock(ObjectProvider.class);
        MqttPahoMessageDrivenChannelAdapter adapter = mock(MqttPahoMessageDrivenChannelAdapter.class);
        when(provider.getIfAvailable()).thenReturn(adapter);
        dispatcherService.setMqttInboundAdapterProvider(provider);

        when(deviceMetadataCache.get("ESP32_ROOM_101")).thenReturn(Optional.of(mockDevice));
        when(telemetrySanitizerService.sanitize(eq("dev-1"), any())).thenReturn(
                new TelemetrySanitizerService.SanitizedMetrics(
                        AcousticMetrics.builder().noiseAvg(48.0).build(), null, null)
        );
        when(telemetryRepository.save(any(TelemetryRecord.class)))
                .thenThrow(new RuntimeException("Mongo transient write failure"));

        long baseTs = Instant.now().toEpochMilli();
        for (int i = 0; i < 10; i++) {
            String json = """
            {
              "hardware_id": "ESP32_ROOM_101",
              "timestamp": %d,
              "data": { "acoustics": { "noise_avg": 48.0 } }
            }
            """.formatted(baseTs + i);
            AcknowledgmentCallback ack = mock(AcknowledgmentCallback.class);
            dispatcherService.dispatch(MessageBuilder.withPayload(json)
                    .setHeader(MqttHeaders.RECEIVED_TOPIC, "devices/ESP32_ROOM_101/telemetry")
                    .setHeader(IntegrationMessageHeaderAccessor.ACKNOWLEDGMENT_CALLBACK, ack)
                    .build());
            verify(ack, never()).acknowledge();
        }

        verify(adapter, timeout(2000).times(1)).stop();
        verify(adapter, timeout(2000).times(1)).start();
    }

    @Test
    @DisplayName("dispatch() - Hỗ trợ SimpleAcknowledgment của MqttPahoMessageDrivenChannelAdapter khi thành công và khi lỗi DB")
    void dispatch_telemetry_withPahoSimpleAcknowledgment_acknowledgesOnSuccessAndSkipsOnFailure() {
        when(deviceMetadataCache.get("ESP32_ROOM_101")).thenReturn(Optional.of(mockDevice));
        when(telemetrySanitizerService.sanitize(eq("dev-1"), any())).thenReturn(
                new TelemetrySanitizerService.SanitizedMetrics(
                        AcousticMetrics.builder().noiseAvg(44.5).build(), null, null)
        );

        SimpleAcknowledgment successAck = mock(SimpleAcknowledgment.class);
        long nowMs = Instant.now().toEpochMilli();
        String okJson = """
        {
          "hardware_id": "ESP32_ROOM_101",
          "timestamp": %d,
          "data": { "acoustics": { "noise_avg": 44.5 } }
        }
        """.formatted(nowMs);
        dispatcherService.dispatch(MessageBuilder.withPayload(okJson)
                .setHeader(MqttHeaders.RECEIVED_TOPIC, "devices/ESP32_ROOM_101/telemetry")
                .setHeader(IntegrationMessageHeaderAccessor.ACKNOWLEDGMENT_CALLBACK, successAck)
                .build());
        verify(successAck, times(1)).acknowledge();
        assertThat(dispatcherService.getUnackedInflightCount()).isZero();

        when(telemetryRepository.save(any(TelemetryRecord.class)))
                .thenThrow(new RuntimeException("Mongo down"));
        SimpleAcknowledgment failAck = mock(SimpleAcknowledgment.class);
        String failJson = """
        {
          "hardware_id": "ESP32_ROOM_101",
          "timestamp": %d,
          "data": { "acoustics": { "noise_avg": 45.0 } }
        }
        """.formatted(nowMs + 1000);
        dispatcherService.dispatch(MessageBuilder.withPayload(failJson)
                .setHeader(MqttHeaders.RECEIVED_TOPIC, "devices/ESP32_ROOM_101/telemetry")
                .setHeader(IntegrationMessageHeaderAccessor.ACKNOWLEDGMENT_CALLBACK, failAck)
                .build());
        verify(failAck, never()).acknowledge();
        assertThat(dispatcherService.getUnackedInflightCount()).isEqualTo(1);
    }
}
