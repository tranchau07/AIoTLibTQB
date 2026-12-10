package com.example.AIoTLibTQB.service;

import com.example.AIoTLibTQB.document.ComfortScoreRecord;
import com.example.AIoTLibTQB.document.Device;
import com.example.AIoTLibTQB.document.TelemetryMetadata;
import com.example.AIoTLibTQB.document.TelemetryRecord;
import com.example.AIoTLibTQB.dto.mqtt.StatusPayload;
import com.example.AIoTLibTQB.dto.mqtt.TelemetryPayload;
import com.example.AIoTLibTQB.dto.response.TelemetryResponse;
import com.example.AIoTLibTQB.repository.DeviceRepository;
import com.example.AIoTLibTQB.repository.TelemetryRepository;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import com.mongodb.client.result.UpdateResult;
import io.github.bucket4j.Bandwidth;
import io.github.bucket4j.Bucket;
import lombok.AccessLevel;
import lombok.RequiredArgsConstructor;
import lombok.experimental.FieldDefaults;
import lombok.extern.slf4j.Slf4j;
import org.slf4j.MDC;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.data.mongodb.core.query.Update;
import org.springframework.integration.IntegrationMessageHeaderAccessor;
import org.springframework.integration.acks.AcknowledgmentCallback;
import org.springframework.integration.acks.SimpleAcknowledgment;
import org.springframework.integration.annotation.ServiceActivator;
import org.springframework.integration.mqtt.inbound.MqttPahoMessageDrivenChannelAdapter;
import org.springframework.integration.mqtt.support.MqttHeaders;
import org.springframework.messaging.Message;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.time.Instant;
import java.util.HexFormat;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Slf4j
@Service
@RequiredArgsConstructor
@FieldDefaults(level = AccessLevel.PRIVATE, makeFinal = true)
public class MqttMessageDispatcherService {

    ObjectMapper objectMapper;
    DeviceMetadataCache deviceMetadataCache;
    AlertService alertService;
    TelemetryRepository telemetryRepository;
    TelemetrySanitizerService telemetrySanitizerService;
    DiscoveredDeviceService discoveredDeviceService;
    ComfortScoreService comfortScoreService;
    MongoTemplate mongoTemplate;

    @Autowired(required = false)
    @lombok.experimental.NonFinal
    DeviceWatchdogService deviceWatchdogService;

    public void setDeviceWatchdogService(DeviceWatchdogService deviceWatchdogService) {
        this.deviceWatchdogService = deviceWatchdogService;
    }

    @Autowired(required = false)
    @lombok.experimental.NonFinal
    LatestTelemetryCache latestTelemetryCache;

    public void setLatestTelemetryCache(LatestTelemetryCache latestTelemetryCache) {
        this.latestTelemetryCache = latestTelemetryCache;
    }

    @Autowired(required = false)
    @lombok.experimental.NonFinal
    ObjectProvider<MqttPahoMessageDrivenChannelAdapter> mqttInboundAdapterProvider;

    public void setMqttInboundAdapterProvider(ObjectProvider<MqttPahoMessageDrivenChannelAdapter> mqttInboundAdapterProvider) {
        this.mqttInboundAdapterProvider = mqttInboundAdapterProvider;
    }

    private static final Duration LAST_SEEN_THROTTLE_WINDOW = Duration.ofSeconds(30);
    private static final Duration STALE_ALERT_EVALUATION_THRESHOLD = Duration.ofSeconds(60);
    private static final Duration TELEMETRY_DEDUP_WINDOW = Duration.ofSeconds(60);
    private static final Duration LWT_RECENT_ACTIVITY_GUARD = Duration.ofSeconds(5);
    private static final Duration RECONNECT_COOLDOWN = Duration.ofSeconds(15);
    private static final int UNACKED_RECONNECT_THRESHOLD = 10;
    private static final int MONGO_WRITE_PERMITS = 30;
    private static final long MONGO_ACQUIRE_TIMEOUT_MS = 3000;
    private static final int MAX_LOG_PAYLOAD_LENGTH = 256;
    private static final long MQTT_DEVICE_BURST_CAPACITY = 60;
    private static final long MQTT_DEVICE_REFILL_PER_SEC = 10;

    @lombok.experimental.PackagePrivate
    final AtomicInteger unackedInflightCount = new AtomicInteger(0);

    @lombok.experimental.PackagePrivate
    final AtomicBoolean reconnectInProgress = new AtomicBoolean(false);

    @lombok.experimental.PackagePrivate
    final AtomicReference<Instant> lastReconnectAttemptAt = new AtomicReference<>(null);

    public int getUnackedInflightCount() {
        return unackedInflightCount.get();
    }

    public void resetUnackedInflightCount() {
        unackedInflightCount.set(0);
    }

    @lombok.experimental.PackagePrivate
    Cache<String, Instant> lastSeenThrottleCache = Caffeine.newBuilder()
            .expireAfterWrite(LAST_SEEN_THROTTLE_WINDOW)
            .maximumSize(10_000)
            .build();

    @lombok.experimental.PackagePrivate
    Cache<String, Boolean> telemetryDedupCache = Caffeine.newBuilder()
            .expireAfterWrite(TELEMETRY_DEDUP_WINDOW)
            .maximumSize(50_000)
            .build();

    @lombok.experimental.PackagePrivate
    Cache<String, Bucket> mqttDeviceRateLimitBuckets = Caffeine.newBuilder()
            .expireAfterAccess(Duration.ofMinutes(10))
            .maximumSize(10_000)
            .build();

    @lombok.experimental.PackagePrivate
    final Semaphore mongoWriteSemaphore = new Semaphore(MONGO_WRITE_PERMITS, true);

    private static final Pattern STATUS_TOPIC_PATTERN = Pattern.compile("^devices/([A-Za-z0-9_.-]{3,64})/status$");
    private static final Pattern TELEMETRY_TOPIC_PATTERN = Pattern.compile("^devices/([A-Za-z0-9_.-]{3,64})/telemetry$");

    @ServiceActivator(inputChannel = "mqttInboundChannel")
    public void dispatch(Message<?> message) {
        String traceId = "mqtt-" + UUID.randomUUID().toString().replace("-", "").substring(0, 8);
        MDC.put("traceId", traceId);
        Object ack = null;
        boolean shouldAck = true;
        try {
            ack = message.getHeaders().get(IntegrationMessageHeaderAccessor.ACKNOWLEDGMENT_CALLBACK);
            String topic = (String) message.getHeaders().get(MqttHeaders.RECEIVED_TOPIC);
            Object rawPayload = message.getPayload();

            if (topic == null || rawPayload == null) {
                log.warn("Received MQTT message without topic or payload: {}", message);
                return;
            }

            String payloadStr = (rawPayload instanceof byte[])
                    ? new String((byte[]) rawPayload, StandardCharsets.UTF_8)
                    : rawPayload.toString();

            try {
                Matcher statusMatcher = STATUS_TOPIC_PATTERN.matcher(topic);
                if (statusMatcher.matches()) {
                    String topicHardwareId = statusMatcher.group(1);
                    shouldAck = handleStatusMessage(topicHardwareId, payloadStr);
                    return;
                }

                Matcher telemetryMatcher = TELEMETRY_TOPIC_PATTERN.matcher(topic);
                if (telemetryMatcher.matches()) {
                    String topicHardwareId = telemetryMatcher.group(1);
                    shouldAck = handleTelemetryMessage(topicHardwareId, payloadStr);
                    return;
                }

                log.debug("Ignored unrecognized MQTT topic: {}", topic);

            } catch (Exception e) {
                shouldAck = false;
                log.error("Failed to parse/process MQTT message from topic '{}': payload='{}', error: {}",
                        topic, truncateForLog(payloadStr), e.getMessage(), e);
            }
        } finally {
            if (shouldAck) {
                acknowledgeIfPresent(ack);
            } else if (isAcknowledgmentHeader(ack)) {
                int unacked = unackedInflightCount.incrementAndGet();
                if (unacked >= UNACKED_RECONNECT_THRESHOLD) {
                    triggerAdapterReconnectAsync(unacked);
                }
            }
            MDC.remove("traceId");
        }
    }

    private void triggerAdapterReconnectAsync(int unackedCount) {
        if (mqttInboundAdapterProvider == null) {
            return;
        }
        Instant now = Instant.now();
        Instant lastAttempt = lastReconnectAttemptAt.get();
        if (lastAttempt != null && Duration.between(lastAttempt, now).compareTo(RECONNECT_COOLDOWN) < 0) {
            return;
        }
        if (!reconnectInProgress.compareAndSet(false, true)) {
            return;
        }
        lastReconnectAttemptAt.set(now);
        Thread.startVirtualThread(() -> {
            try {
                MqttPahoMessageDrivenChannelAdapter adapter = mqttInboundAdapterProvider.getIfAvailable();
                if (adapter != null) {
                    log.warn("Unacked MQTT inflight count reached {} (threshold={}); recycling MQTT inbound adapter to redeliver QoS 1 messages",
                            unackedCount, UNACKED_RECONNECT_THRESHOLD);
                    adapter.stop();
                    adapter.start();
                    unackedInflightCount.set(0);
                }
            } catch (Exception e) {
                log.error("Failed to recycle MQTT inbound adapter after unacked inflight buildup: {}", e.getMessage(), e);
            } finally {
                reconnectInProgress.set(false);
            }
        });
    }

    private boolean isAcknowledgmentHeader(Object ack) {
        return ack instanceof SimpleAcknowledgment || ack instanceof AcknowledgmentCallback;
    }

    private void acknowledgeIfPresent(Object ack) {
        if (ack instanceof SimpleAcknowledgment simpleAck) {
            simpleAck.acknowledge();
        } else if (ack instanceof AcknowledgmentCallback ackCallback) {
            ackCallback.acknowledge();
        }
    }

    private boolean consumeDeviceRateLimit(String topicHardwareId) {
        Bucket bucket = mqttDeviceRateLimitBuckets.get(topicHardwareId, k -> createMqttDeviceBucket());
        if (!bucket.tryConsume(1)) {
            log.warn("MQTT per-device rate limit exceeded for hardwareId={}", topicHardwareId);
            return false;
        }
        return true;
    }

    private Bucket createMqttDeviceBucket() {
        Bandwidth limit = Bandwidth.builder()
                .capacity(MQTT_DEVICE_BURST_CAPACITY)
                .refillGreedy(MQTT_DEVICE_REFILL_PER_SEC, Duration.ofSeconds(1))
                .build();
        return Bucket.builder().addLimit(limit).build();
    }

    private String truncateForLog(String value) {
        if (value == null) {
            return "";
        }
        if (value.length() <= MAX_LOG_PAYLOAD_LENGTH) {
            return value;
        }
        return value.substring(0, MAX_LOG_PAYLOAD_LENGTH) + "...(truncated)";
    }

    private boolean handleStatusMessage(String topicHardwareId, String payloadStr) {
        try {
            StatusPayload statusPayload = objectMapper.readValue(payloadStr, StatusPayload.class);
            String hardwareId = topicHardwareId;

            if (statusPayload.getHardwareId() == null || statusPayload.getHardwareId().isBlank()
                    || !statusPayload.getHardwareId().equals(topicHardwareId)) {
                log.warn("Hardware ID missing or mismatch detected in status payload: topic='{}', payload='{}'",
                        topicHardwareId, statusPayload.getHardwareId());
                return true;
            }

            if (!consumeDeviceRateLimit(topicHardwareId)) {
                return true;
            }

            String rawStatus = statusPayload.getStatus();
            boolean isOffline;
            if ("offline".equalsIgnoreCase(rawStatus)) {
                isOffline = true;
            } else if ("online".equalsIgnoreCase(rawStatus)) {
                isOffline = false;
            } else {
                log.warn("Ignored invalid status value '{}' for hardwareId={}", rawStatus, hardwareId);
                return true;
            }

            DeviceMetadata metadata = deviceMetadataCache.get(hardwareId).orElse(null);
            if (metadata == null) {
                log.info("Status received from unregistered device: hardwareId={}, status={}",
                        hardwareId, rawStatus);
                if (!isOffline) {
                    discoveredDeviceService.recordDiscovered(hardwareId, null);
                }
                return true;
            }

            if (!metadata.isActive()) {
                log.warn("Status rejected from inactive device: id={}, hardwareId={}, status={}",
                        metadata.getId(), hardwareId, rawStatus);
                return true;
            }

            Instant now = Instant.now();
            if (isOffline && isStaleOfflineStatus(hardwareId, statusPayload, now)) {
                log.info("Ignored stale/out-of-order offline status for hardwareId={}, reason={}, ts={}",
                        hardwareId, statusPayload.getReason(), statusPayload.getTimestamp());
                return true;
            }

            Query query = Query.query(Criteria.where("hardwareId").is(hardwareId));
            Update update = new Update();

            if (isOffline) {
                update.set("connectionState", "OFFLINE");
                update.set("lastOfflineAt", now);
                lastSeenThrottleCache.invalidate(hardwareId);
            } else {
                update.set("connectionState", "ONLINE");
                update.set("lastSeenAt", now);
                lastSeenThrottleCache.put(hardwareId, now);
            }

            if (statusPayload.getFirmwareVersion() != null && !statusPayload.getFirmwareVersion().isBlank()) {
                update.set("firmwareVersion", statusPayload.getFirmwareVersion());
            }

            UpdateResult result = mongoTemplate.updateFirst(query, update, Device.class);
            if (result.getMatchedCount() > 0) {
                deviceMetadataCache.invalidate(hardwareId);
                log.info("Device status updated: hardwareId={}, status={}, reason={}",
                        hardwareId, rawStatus, statusPayload.getReason());

                if (isOffline) {
                    if (latestTelemetryCache != null && metadata.getRoomId() != null) {
                        latestTelemetryCache.removeDeviceTelemetry(metadata.getRoomId(), metadata.getId());
                    }
                    if (deviceWatchdogService != null) {
                        deviceWatchdogService.recordOfflineDevice(hardwareId);
                    }
                    if (alertService != null) {
                        alertService.triggerDeviceOfflineAlert(metadata.getId(), metadata.getHardwareId(), metadata.getRoomId(), metadata.getZoneId());
                    }
                } else {
                    if (deviceWatchdogService != null) {
                        deviceWatchdogService.removeOfflineDevice(hardwareId);
                    }
                    if (alertService != null) {
                        alertService.resolveDeviceOfflineAlert(hardwareId);
                    }
                }
            } else {
                log.info("Status received from unregistered device: hardwareId={}, status={}",
                        hardwareId, rawStatus);
                if (!isOffline) {
                    discoveredDeviceService.recordDiscovered(hardwareId, null);
                }
            }
            return true;

        } catch (JsonProcessingException e) {
            log.error("Malformed status JSON for hardwareId={}: payload='{}', error: {}",
                    topicHardwareId, truncateForLog(payloadStr), e.getMessage());
            return true;
        } catch (Exception e) {
            log.error("Error handling status message for hardwareId={}: payload='{}', error: {}",
                    topicHardwareId, truncateForLog(payloadStr), e.getMessage(), e);
            return false;
        }
    }

    private boolean handleTelemetryMessage(String topicHardwareId, String payloadStr) {
        String dedupKey = null;
        try {
            TelemetryPayload telemetryPayload = objectMapper.readValue(payloadStr, TelemetryPayload.class);
            String hardwareId = topicHardwareId;

            if (telemetryPayload.getHardwareId() == null || telemetryPayload.getHardwareId().isBlank()
                    || !telemetryPayload.getHardwareId().equals(topicHardwareId)) {
                log.warn("Hardware ID missing or mismatch detected in telemetry payload: topic='{}', payload='{}'",
                        topicHardwareId, telemetryPayload.getHardwareId());
                return true;
            }

            if (!consumeDeviceRateLimit(topicHardwareId)) {
                return true;
            }

            Integer sanitizedWifiRssi = sanitizeWifiRssi(telemetryPayload.getWifiRssi());

            DeviceMetadata device = deviceMetadataCache.get(hardwareId).orElse(null);

            if (device == null) {
                discoveredDeviceService.recordDiscovered(hardwareId, sanitizedWifiRssi);
                log.debug("Telemetry dropped & recorded into discovery queue: hardwareId={}", hardwareId);
                return true;
            }

            if (!device.isActive()) {
                log.warn("Telemetry rejected from inactive device: id={}, hardwareId={}", device.getId(), hardwareId);
                return true;
            }

            Instant now = Instant.now();
            Long rawTimestamp = telemetryPayload.getTimestamp();
            Instant timestamp = parseAndNormalizeTimestamp(rawTimestamp, now, hardwareId);
            boolean isReplayWithoutValidTs = Boolean.TRUE.equals(telemetryPayload.getIsReplay())
                    && (rawTimestamp == null || rawTimestamp <= 0);
            boolean isStalePacket = isReplayWithoutValidTs
                    || Duration.between(timestamp, now).compareTo(STALE_ALERT_EVALUATION_THRESHOLD) > 0;

            if (rawTimestamp != null && rawTimestamp > 0) {
                dedupKey = hardwareId + ":" + timestamp.toEpochMilli() + ":" + computeShortPayloadHash(payloadStr);
                if (telemetryDedupCache.asMap().putIfAbsent(dedupKey, Boolean.TRUE) != null) {
                    log.debug("Duplicate QoS 1 telemetry ignored: hardwareId={}, ts={}", hardwareId, timestamp);
                    dedupKey = null;
                    return true;
                }
            }

            TelemetrySanitizerService.SanitizedMetrics sanitized = isStalePacket
                    ? telemetrySanitizerService.sanitize(device.getId(), telemetryPayload.getData(), false)
                    : telemetrySanitizerService.sanitize(device.getId(), telemetryPayload.getData());

            boolean emptyCleanMetrics = isEmptyMetrics(sanitized);
            boolean hasValidRawReading = sanitized != null && sanitized.isHasValidRawReading();
            boolean hasOutOfBoundsSensor = sanitized != null && sanitized.isHasOutOfBoundsSensor();
            boolean allValidReadings = sanitized != null && sanitized.isAllValidReadings();

            if (alertService != null && !isStalePacket && (!emptyCleanMetrics || hasOutOfBoundsSensor)) {
                alertService.evaluateSensorHealth(
                        device.getId(),
                        device.getHardwareId(),
                        device.getRoomId(),
                        device.getZoneId(),
                        hasOutOfBoundsSensor,
                        allValidReadings,
                        sanitized.getMalfunctioningSensors()
                );
            }

            if (emptyCleanMetrics || !hasValidRawReading) {
                log.debug("Discarded empty telemetry record with no valid metrics: hardwareId={}", hardwareId);
                return true;
            }

            boolean restoredOnline = false;
            if (deviceWatchdogService != null) {
                restoredOnline = (!isStalePacket && sanitizedWifiRssi != null)
                        ? deviceWatchdogService.handleIncomingTelemetry(hardwareId, sanitizedWifiRssi)
                        : deviceWatchdogService.handleIncomingTelemetry(hardwareId);
            }
            boolean metadataWasOffline = "OFFLINE".equalsIgnoreCase(device.getConnectionState());

            if (restoredOnline) {
                lastSeenThrottleCache.put(hardwareId, Instant.now());
            } else if (metadataWasOffline) {
                Update recoveryUpdate = new Update()
                        .set("connectionState", "ONLINE")
                        .set("lastSeenAt", Instant.now());
                if (!isStalePacket && sanitizedWifiRssi != null) {
                    recoveryUpdate.set("lastWifiRssi", sanitizedWifiRssi);
                }
                mongoTemplate.updateFirst(
                        Query.query(Criteria.where("hardwareId").is(hardwareId)),
                        recoveryUpdate,
                        Device.class
                );
                if (alertService != null) {
                    alertService.resolveDeviceOfflineAlert(hardwareId);
                }
                deviceMetadataCache.invalidate(hardwareId);
                lastSeenThrottleCache.put(hardwareId, Instant.now());
            } else {
                Instant lastSeenUpdate = lastSeenThrottleCache.getIfPresent(hardwareId);
                if (lastSeenUpdate == null) {
                    Update update = new Update().set("lastSeenAt", Instant.now());
                    if (deviceWatchdogService == null) {
                        update.set("connectionState", "ONLINE");
                    }
                    if (!isStalePacket && sanitizedWifiRssi != null) {
                        update.set("lastWifiRssi", sanitizedWifiRssi);
                    }
                    mongoTemplate.updateFirst(
                            Query.query(Criteria.where("hardwareId").is(hardwareId)),
                            update,
                            Device.class
                    );
                    lastSeenThrottleCache.put(hardwareId, Instant.now());
                }
            }

            ComfortScoreRecord comfortScore = comfortScoreService.calculateForRoom(sanitized, device.getRoomId());

            TelemetryRecord record = TelemetryRecord.builder()
                    .timestamp(timestamp)
                    .metadata(TelemetryMetadata.builder()
                            .deviceId(device.getId())
                            .hardwareId(device.getHardwareId())
                            .roomId(device.getRoomId())
                            .build())
                    .acoustics(sanitized.getAcoustics())
                    .airQuality(sanitized.getAirQuality())
                    .environment(sanitized.getEnvironment())
                    .comfortScore(comfortScore)
                    .wifiRssi(sanitizedWifiRssi)
                    .build();

            boolean acquired = false;
            boolean persisted = false;
            try {
                acquired = mongoWriteSemaphore.tryAcquire(MONGO_ACQUIRE_TIMEOUT_MS, TimeUnit.MILLISECONDS);
                if (!acquired) {
                    log.warn("MongoDB write throttled: semaphore acquisition timed out after {}ms for hardwareId={}",
                            MONGO_ACQUIRE_TIMEOUT_MS, hardwareId);
                    invalidateDedup(dedupKey);
                    return false;
                }
                telemetryRepository.save(record);
                persisted = true;
                log.debug("Saved telemetry record for device: hardwareId={}, roomId={}, ts={}",
                        hardwareId, device.getRoomId(), timestamp);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                log.warn("Interrupted while waiting for MongoDB write semaphore for hardwareId={}: {}", hardwareId, e.getMessage());
                invalidateDedup(dedupKey);
                return false;
            } finally {
                if (acquired) {
                    mongoWriteSemaphore.release();
                }
            }

            if (persisted && alertService != null && !isStalePacket) {
                TelemetryPayload.TelemetryData cleanData = toTelemetryData(sanitized);
                alertService.evaluateTelemetry(device.getId(), device.getHardwareId(), device.getRoomId(), device.getZoneId(), cleanData);
            } else if (isStalePacket) {
                log.debug("Skipped FSM alert evaluation for stale buffered telemetry: hardwareId={}, packetTs={}, now={}",
                        hardwareId, timestamp, now);
            }

            if (persisted && !isStalePacket && latestTelemetryCache != null && device.getRoomId() != null) {
                TelemetryResponse response = TelemetryResponse.builder()
                        .id(record.getId())
                        .timestamp(record.getTimestamp())
                        .metadata(record.getMetadata())
                        .acoustics(record.getAcoustics())
                        .airQuality(record.getAirQuality())
                        .environment(record.getEnvironment())
                        .comfortScore(record.getComfortScore())
                        .wifiRssi(record.getWifiRssi())
                        .build();
                latestTelemetryCache.putRoomTelemetry(device.getRoomId(), response);
            }
            return persisted;

        } catch (JsonProcessingException e) {
            log.error("Malformed telemetry JSON for hardwareId={}: payload='{}', error: {}",
                    topicHardwareId, truncateForLog(payloadStr), e.getMessage());
            return true;
        } catch (Exception e) {
            invalidateDedup(dedupKey);
            log.error("Error handling telemetry message for hardwareId={}: payload='{}', error: {}",
                    topicHardwareId, truncateForLog(payloadStr), e.getMessage(), e);
            return false;
        }
    }

    private void invalidateDedup(String dedupKey) {
        if (dedupKey != null) {
            telemetryDedupCache.invalidate(dedupKey);
        }
    }

    private boolean isStaleOfflineStatus(String hardwareId, StatusPayload statusPayload, Instant now) {
        Instant recentSeen = lastSeenThrottleCache.getIfPresent(hardwareId);
        if (recentSeen == null) {
            return false;
        }
        Long rawTs = statusPayload.getTimestamp();
        if (rawTs != null && rawTs > 0) {
            Instant statusTs = rawTs >= 100_000_000_000L
                    ? Instant.ofEpochMilli(rawTs)
                    : Instant.ofEpochSecond(rawTs);
            if (statusTs.isBefore(recentSeen)) {
                return true;
            }
        }
        String reason = statusPayload.getReason();
        if (reason != null && reason.toLowerCase(Locale.ROOT).contains("lwt")) {
            return Duration.between(recentSeen, now).compareTo(LWT_RECENT_ACTIVITY_GUARD) < 0;
        }
        return false;
    }

    private String computeShortPayloadHash(String payloadStr) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hash = digest.digest(payloadStr.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(hash, 0, 8);
        } catch (NoSuchAlgorithmException e) {
            return Integer.toHexString(payloadStr.hashCode());
        }
    }

    private Instant parseAndNormalizeTimestamp(Long rawTimestamp, Instant now, String hardwareId) {
        if (rawTimestamp == null || rawTimestamp <= 0) {
            return now;
        }

        Instant parsed;
        if (rawTimestamp >= 100_000_000_000L) {
            parsed = Instant.ofEpochMilli(rawTimestamp);
        } else {
            parsed = Instant.ofEpochSecond(rawTimestamp);
        }

        if (parsed.isBefore(Instant.parse("2020-01-01T00:00:00Z"))) {
            log.warn("Telemetry timestamp out of bounds ({}), clamping to current server time for hardwareId={}",
                    parsed, hardwareId);
            return now;
        }

        if (parsed.isAfter(now.plusSeconds(60))) {
            log.warn("Telemetry timestamp out of bounds in future ({}), clamping to current server time for hardwareId={}",
                    parsed, hardwareId);
            return now;
        }

        return parsed;
    }

    private TelemetryPayload.TelemetryData toTelemetryData(TelemetrySanitizerService.SanitizedMetrics sanitized) {
        if (sanitized == null) return null;
        TelemetryPayload.AcousticsData acoustics = null;
        if (sanitized.getAcoustics() != null) {
            acoustics = TelemetryPayload.AcousticsData.builder()
                    .noiseAvg(sanitized.getAcoustics().getNoiseAvg())
                    .noisePeak(sanitized.getAcoustics().getNoisePeak())
                    .build();
        }
        TelemetryPayload.EnvironmentData env = null;
        if (sanitized.getEnvironment() != null) {
            env = TelemetryPayload.EnvironmentData.builder()
                    .temperature(sanitized.getEnvironment().getTemperature())
                    .humidity(sanitized.getEnvironment().getHumidity())
                    .lux(sanitized.getEnvironment().getLux())
                    .co2(sanitized.getEnvironment().getCo2())
                    .build();
        }
        TelemetryPayload.AirQualityData airQuality = null;
        if (sanitized.getAirQuality() != null) {
            airQuality = TelemetryPayload.AirQualityData.builder()
                    .pm1_0(sanitized.getAirQuality().getPm1_0())
                    .pm2_5(sanitized.getAirQuality().getPm2_5())
                    .pm4_0(sanitized.getAirQuality().getPm4_0())
                    .pm10(sanitized.getAirQuality().getPm10())
                    .build();
        }
        return TelemetryPayload.TelemetryData.builder()
                .acoustics(acoustics)
                .environment(env)
                .airQuality(airQuality)
                .build();
    }

    private boolean isEmptyMetrics(TelemetrySanitizerService.SanitizedMetrics sanitized) {
        if (sanitized == null) {
            return true;
        }
        return sanitized.getAcoustics() == null
                && sanitized.getAirQuality() == null
                && sanitized.getEnvironment() == null;
    }

    private Integer sanitizeWifiRssi(Integer rawRssi) {
        if (rawRssi == null || rawRssi < -120 || rawRssi > 0) {
            return null;
        }
        return rawRssi;
    }
}
