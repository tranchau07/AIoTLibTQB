package com.example.AIoTLibTQB.service;

import com.example.AIoTLibTQB.dto.response.TelemetryResponse;
import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import lombok.AccessLevel;
import lombok.RequiredArgsConstructor;
import lombok.experimental.FieldDefaults;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.util.Map;

@Slf4j
@Service
@RequiredArgsConstructor
@FieldDefaults(level = AccessLevel.PRIVATE, makeFinal = true)
public class TelemetryConflationService {

    LatestTelemetryCache latestTelemetryCache;
    RealtimePublisher realtimePublisher;

    Cache<String, String> lastPublishedSignature = Caffeine.newBuilder()
            .maximumSize(2000)
            .expireAfterAccess(Duration.ofHours(1))
            .build();

    @Scheduled(fixedRateString = "${app.telemetry.conflation-ms:500}")
    public void conflateAndPublish() {
        Map<String, TelemetryResponse> allLatest = latestTelemetryCache.getAllRoomLatest();
        if (allLatest == null || allLatest.isEmpty()) {
            return;
        }

        for (Map.Entry<String, TelemetryResponse> entry : allLatest.entrySet()) {
            String roomId = entry.getKey();
            TelemetryResponse telemetry = entry.getValue();
            if (roomId == null || telemetry == null) {
                continue;
            }

            String signature = buildSignature(telemetry);

            String lastSig = lastPublishedSignature.getIfPresent(roomId);
            if (!signature.equals(lastSig)) {
                try {
                    realtimePublisher.publishRoomTelemetry(roomId, telemetry);
                    lastPublishedSignature.put(roomId, signature);
                    log.debug("Conflated telemetry published for roomId={}", roomId);
                } catch (Exception e) {
                    log.warn("Failed to publish conflated telemetry for roomId {}: {}", roomId, e.getMessage());
                }
            }
        }
    }

    private String buildSignature(TelemetryResponse t) {
        StringBuilder sb = new StringBuilder(96);
        sb.append(t.getId() != null ? t.getId() : "").append(':');
        sb.append(t.getTimestamp() != null ? t.getTimestamp().toString() : "").append(':');
        if (t.getComfortScore() != null && t.getComfortScore().getOverall() != null) {
            sb.append(t.getComfortScore().getOverall());
        }
        sb.append(':');
        if (t.getEnvironment() != null) {
            sb.append(t.getEnvironment().getTemperature()).append(',')
                    .append(t.getEnvironment().getHumidity()).append(',')
                    .append(t.getEnvironment().getLux()).append(',')
                    .append(t.getEnvironment().getCo2());
        }
        sb.append(':');
        if (t.getAcoustics() != null) {
            sb.append(t.getAcoustics().getNoiseAvg()).append(',')
                    .append(t.getAcoustics().getNoisePeak());
        }
        sb.append(':');
        if (t.getAirQuality() != null) {
            sb.append(t.getAirQuality().getPm2_5());
        }
        return sb.toString();
    }

    public void removeRoomSignature(String roomId) {
        if (roomId != null) {
            lastPublishedSignature.invalidate(roomId);
        }
    }

    public void clearSignatures() {
        lastPublishedSignature.invalidateAll();
    }
}
