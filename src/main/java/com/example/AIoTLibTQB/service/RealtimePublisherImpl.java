package com.example.AIoTLibTQB.service;

import com.example.AIoTLibTQB.document.Room;
import com.example.AIoTLibTQB.dto.response.AlertResponse;
import com.example.AIoTLibTQB.dto.response.PublicRoomStatusResponse;
import com.example.AIoTLibTQB.dto.response.TelemetryResponse;
import com.example.AIoTLibTQB.enums.RoomType;
import com.example.AIoTLibTQB.repository.RoomRepository;
import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import lombok.AccessLevel;
import lombok.experimental.FieldDefaults;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Component;

import java.time.Duration;

@Slf4j
@Component
@FieldDefaults(level = AccessLevel.PRIVATE)
public class RealtimePublisherImpl implements RealtimePublisher {

    final SimpMessagingTemplate messagingTemplate;
    final RoomRepository roomRepository;
    final Cache<String, Boolean> publicRoomVisibilityCache = Caffeine.newBuilder()
            .expireAfterWrite(Duration.ofSeconds(30))
            .maximumSize(1000)
            .build();

    public RealtimePublisherImpl(SimpMessagingTemplate messagingTemplate) {
        this(messagingTemplate, null);
    }

    @Autowired
    public RealtimePublisherImpl(
            @Autowired(required = false) SimpMessagingTemplate messagingTemplate,
            @Autowired(required = false) RoomRepository roomRepository) {
        this.messagingTemplate = messagingTemplate;
        this.roomRepository = roomRepository;
    }

    private boolean isPublicRoomVisible(String roomId) {
        if (roomRepository == null || roomId == null || roomId.isBlank()) {
            return true;
        }
        Boolean cached = publicRoomVisibilityCache.getIfPresent(roomId);
        if (cached != null) {
            return cached;
        }
        boolean visible = roomRepository.findById(roomId)
                .map(room -> room.getType() != RoomType.BOOK_STORAGE && !Boolean.FALSE.equals(room.getPublicVisible()))
                .orElse(false);
        publicRoomVisibilityCache.put(roomId, visible);
        return visible;
    }

    @Override
    public void publishRoomTelemetry(String roomId, Object payload) {
        if (messagingTemplate != null) {
            try {
                messagingTemplate.convertAndSend("/topic/rooms/" + roomId + "/telemetry", payload);
                if (payload instanceof TelemetryResponse tel && isPublicRoomVisible(roomId)) {
                    PublicRoomStatusResponse publicPayload = PublicRoomStatusResponse.builder()
                            .id(roomId)
                            .timestamp(tel.getTimestamp())
                            .acoustics(tel.getAcoustics())
                            .airQuality(tel.getAirQuality())
                            .environment(tel.getEnvironment())
                            .comfortScore(tel.getComfortScore())
                            .build();
                    messagingTemplate.convertAndSend("/topic/public/rooms/" + roomId + "/telemetry", publicPayload);
                }
                log.debug("Published room telemetry to /topic/rooms/{}/telemetry", roomId);
            } catch (Exception e) {
                log.warn("Failed to publish room telemetry to /topic/rooms/{}/telemetry: {}", roomId, e.getMessage());
            }
        } else {
            log.debug("RealtimePublisher (stub): room telemetry for roomId={}, payload={}", roomId, payload);
        }
    }

    @Override
    public void publishAlert(AlertResponse alert) {
        if (alert == null) {
            return;
        }
        if (messagingTemplate != null) {
            try {
                messagingTemplate.convertAndSend("/topic/alerts", alert);
                log.info("Published alert to /topic/alerts: id={}, type={}, status={}",
                        alert.getId(), alert.getType(), alert.getStatus());
                if (alert.getZoneId() != null && !alert.getZoneId().isBlank()) {
                    String zoneTopic = "/topic/zones/" + alert.getZoneId() + "/alerts";
                    messagingTemplate.convertAndSend(zoneTopic, alert);
                    log.debug("Published alert also to {}: id={}", zoneTopic, alert.getId());
                }
            } catch (Exception e) {
                log.warn("Failed to publish alert to /topic/alerts: {}", e.getMessage());
            }
        } else {
            log.info("RealtimePublisher (stub): alert id={}, type={}, status={}, zoneId={}, msg={}",
                    alert.getId(), alert.getType(), alert.getStatus(), alert.getZoneId(), alert.getMessage());
        }
    }
}
