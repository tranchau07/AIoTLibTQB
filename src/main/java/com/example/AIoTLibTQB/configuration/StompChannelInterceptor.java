package com.example.AIoTLibTQB.configuration;

import com.example.AIoTLibTQB.service.ZoneAccessService;
import lombok.AccessLevel;
import lombok.experimental.FieldDefaults;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.MessageDeliveryException;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.ChannelInterceptor;
import org.springframework.messaging.support.MessageBuilder;
import org.springframework.messaging.support.MessageHeaderAccessor;
import org.springframework.security.core.Authentication;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtException;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationConverter;
import org.springframework.stereotype.Component;

import java.security.Principal;
import java.util.Objects;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Slf4j
@Component
@FieldDefaults(level = AccessLevel.PRIVATE, makeFinal = true)
public class StompChannelInterceptor implements ChannelInterceptor {

    static final Pattern ZONE_ALERTS_TOPIC_PATTERN = Pattern.compile("^/topic/zones/([^/]+)/alerts$");

    CustomJwtDecoder customJwtDecoder;
    JwtAuthenticationConverter jwtAuthenticationConverter;
    ZoneAccessService zoneAccessService;

    public StompChannelInterceptor(
            CustomJwtDecoder customJwtDecoder,
            JwtAuthenticationConverter jwtAuthenticationConverter) {
        this(customJwtDecoder, jwtAuthenticationConverter, null);
    }

    @Autowired
    public StompChannelInterceptor(
            CustomJwtDecoder customJwtDecoder,
            JwtAuthenticationConverter jwtAuthenticationConverter,
            @Autowired(required = false) ZoneAccessService zoneAccessService) {
        this.customJwtDecoder = customJwtDecoder;
        this.jwtAuthenticationConverter = jwtAuthenticationConverter;
        this.zoneAccessService = zoneAccessService;
    }

    @Override
    public Message<?> preSend(Message<?> message, MessageChannel channel) {
        StompHeaderAccessor accessor = MessageHeaderAccessor.getAccessor(message, StompHeaderAccessor.class);
        if (accessor == null) {
            accessor = StompHeaderAccessor.wrap(message);
        }

        StompCommand command = accessor.getCommand();
        if (StompCommand.SEND.equals(command)) {
            String destination = accessor.getDestination();
            if (destination != null && destination.startsWith("/topic/")) {
                log.warn("STOMP SEND rejected: client attempted to publish to broker topic '{}'", destination);
                throw new MessageDeliveryException("Client SEND to broker topics is forbidden");
            }
        } else if (StompCommand.CONNECT.equals(command)) {
            Authentication authentication = authenticateConnect(accessor);
            if (accessor.isMutable()) {
                accessor.setUser(authentication);
                return message;
            } else {
                StompHeaderAccessor mutableAccessor = StompHeaderAccessor.create(command);
                mutableAccessor.copyHeaders(accessor.toMap());
                mutableAccessor.setUser(authentication);
                mutableAccessor.setLeaveMutable(true);
                return MessageBuilder.createMessage(message.getPayload(), mutableAccessor.getMessageHeaders());
            }
        } else if (StompCommand.SUBSCRIBE.equals(command)) {
            handleSubscribe(accessor);
        }

        return message;
    }

    private Authentication authenticateConnect(StompHeaderAccessor accessor) {
        String token = extractToken(accessor);
        String publicMode = accessor.getFirstNativeHeader("X-Public-Kiosk");
        if (token == null || token.isBlank()) {
            if ("true".equalsIgnoreCase(publicMode)) {
                log.debug("STOMP CONNECT allowed in anonymous public kiosk mode");
                return null;
            }
            log.warn("STOMP CONNECT rejected: missing Authorization header");
            throw new MessageDeliveryException("Missing or empty Authorization token for STOMP connection");
        }

        try {
            Jwt jwt = customJwtDecoder.decode(token);
            Authentication authentication = jwtAuthenticationConverter.convert(jwt);
            log.info("STOMP CONNECT authenticated successfully: user={}",
                    authentication != null ? authentication.getName() : "unknown");
            return authentication;
        } catch (JwtException e) {
            log.warn("STOMP CONNECT rejected: invalid JWT token: {}", e.getMessage());
            throw new MessageDeliveryException("Invalid JWT token: " + e.getMessage());
        } catch (MessageDeliveryException e) {
            throw e;
        } catch (Exception e) {
            log.warn("STOMP CONNECT rejected: authentication error: {}", e.getMessage());
            throw new MessageDeliveryException("Authentication error: " + e.getMessage());
        }
    }

    private void handleSubscribe(StompHeaderAccessor accessor) {
        String destination = accessor.getDestination();
        Principal user = accessor.getUser();
        if (user == null) {
            if (destination != null && destination.startsWith("/topic/public/rooms/")) {
                return;
            }
            log.warn("STOMP SUBSCRIBE rejected: user is not authenticated for destination {}",
                    destination);
            throw new MessageDeliveryException("Access denied: user must be authenticated to subscribe");
        }
        if (destination == null) {
            return;
        }

        if ("/topic/alerts".equals(destination)) {
            boolean hasViewAlerts = user instanceof Authentication auth && hasAuthority(auth, "VIEW_ALERTS");
            boolean hasViewAllZones = user instanceof Authentication auth
                    && hasAuthority(auth, ZoneAccessService.VIEW_ALL_ZONES_AUTHORITY);
            if (!hasViewAlerts || !hasViewAllZones) {
                log.warn("STOMP SUBSCRIBE rejected: user {} lacks VIEW_ALERTS + VIEW_ALL_ZONES for {}",
                        user.getName(), destination);
                throw new MessageDeliveryException("Access denied: VIEW_ALERTS and VIEW_ALL_ZONES permissions required for " + destination);
            }
        } else {
            Matcher zoneMatcher = ZONE_ALERTS_TOPIC_PATTERN.matcher(destination);
            if (zoneMatcher.matches()) {
                boolean hasViewAlerts = user instanceof Authentication auth && hasAuthority(auth, "VIEW_ALERTS");
                if (!hasViewAlerts) {
                    log.warn("STOMP SUBSCRIBE rejected: user {} lacks VIEW_ALERTS for {}", user.getName(), destination);
                    throw new MessageDeliveryException("Access denied: VIEW_ALERTS permission required for " + destination);
                }
                String zoneId = zoneMatcher.group(1);
                Authentication auth = (Authentication) user;
                boolean zoneAllowed = zoneAccessService != null
                        ? zoneAccessService.scopeFor(auth).allows(zoneId)
                        : hasAuthority(auth, ZoneAccessService.VIEW_ALL_ZONES_AUTHORITY);
                if (!zoneAllowed) {
                    log.warn("STOMP SUBSCRIBE rejected: user {} lacks access to zone {} for {}",
                            user.getName(), zoneId, destination);
                    throw new MessageDeliveryException("Access denied: zone access denied for " + destination);
                }
            }
        }

        if (destination.startsWith("/topic/rooms/") && user instanceof Authentication auth) {
            boolean isDevice = hasAuthority(auth, "DEVICE") || hasAuthority(auth, "ROLE_DEVICE");
            boolean canReadTelemetry = hasAuthority(auth, "READ_SENSOR_DATA");
            if (isDevice || !canReadTelemetry) {
                log.warn("STOMP SUBSCRIBE rejected: user {} cannot subscribe to room telemetry {}",
                        user.getName(), destination);
                throw new MessageDeliveryException("Access denied: READ_SENSOR_DATA permission required for room telemetry");
            }
        }
    }

    private boolean hasAuthority(Authentication auth, String authority) {
        return auth.getAuthorities() != null
                && auth.getAuthorities().stream()
                .filter(Objects::nonNull)
                .anyMatch(a -> authority.equals(a.getAuthority()));
    }

    private String extractToken(StompHeaderAccessor accessor) {
        String authHeader = accessor.getFirstNativeHeader("Authorization");
        if (authHeader == null || authHeader.isBlank()) {
            authHeader = accessor.getFirstNativeHeader("authorization");
        }
        if (authHeader == null || authHeader.isBlank()) {
            authHeader = accessor.getFirstNativeHeader("token");
        }
        if (authHeader != null && !authHeader.isBlank()) {
            if (authHeader.startsWith("Bearer ") || authHeader.startsWith("bearer ")) {
                return authHeader.substring(7).trim();
            }
            return authHeader.trim();
        }
        return null;
    }
}
