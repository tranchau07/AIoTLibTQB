package com.example.AIoTLibTQB.configuration;

import lombok.AccessLevel;
import lombok.experimental.FieldDefaults;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.security.oauth2.jwt.JwtException;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.WebSocketSession;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

@Slf4j
@Component
@FieldDefaults(level = AccessLevel.PRIVATE, makeFinal = true)
public class StompSessionRegistry {

    CustomJwtDecoder customJwtDecoder;
    Map<String, WebSocketSession> activeSessions = new ConcurrentHashMap<>();
    Map<String, String> sessionTokens = new ConcurrentHashMap<>();

    @Autowired
    public StompSessionRegistry(@Autowired(required = false) CustomJwtDecoder customJwtDecoder) {
        this.customJwtDecoder = customJwtDecoder;
    }

    public void registerSession(WebSocketSession session) {
        if (session != null && session.getId() != null) {
            activeSessions.put(session.getId(), session);
        }
    }

    public void unregisterSession(String sessionId) {
        if (sessionId != null) {
            activeSessions.remove(sessionId);
            sessionTokens.remove(sessionId);
        }
    }

    public void bindToken(String sessionId, String rawToken) {
        if (sessionId != null && rawToken != null && !rawToken.isBlank()) {
            sessionTokens.put(sessionId, rawToken);
        }
    }

    public String getToken(String sessionId) {
        return sessionId != null ? sessionTokens.get(sessionId) : null;
    }

    public int getActiveSessionCount() {
        return activeSessions.size();
    }

    @Scheduled(fixedRate = 30000)
    public int evictExpiredOrRevokedSessions() {
        if (customJwtDecoder == null || sessionTokens.isEmpty()) {
            return 0;
        }
        int evicted = 0;
        for (Map.Entry<String, String> entry : sessionTokens.entrySet()) {
            String sessionId = entry.getKey();
            String token = entry.getValue();
            try {
                customJwtDecoder.decode(token);
            } catch (JwtException | IllegalArgumentException ex) {
                WebSocketSession session = activeSessions.remove(sessionId);
                sessionTokens.remove(sessionId);
                evicted++;
                if (session != null && session.isOpen()) {
                    try {
                        session.close(CloseStatus.POLICY_VIOLATION);
                    } catch (Exception closeEx) {
                        log.debug("Failed closing expired WebSocket session {}: {}", sessionId, closeEx.getMessage());
                    }
                }
                log.info("Evicted expired/revoked STOMP session: sessionId={}", sessionId);
            }
        }
        return evicted;
    }
}
