package com.example.AIoTLibTQB.configuration;

import com.example.AIoTLibTQB.document.Room;
import com.example.AIoTLibTQB.document.User;
import com.example.AIoTLibTQB.enums.RoomType;
import com.example.AIoTLibTQB.repository.RoomRepository;
import com.example.AIoTLibTQB.repository.UserRepository;
import com.example.AIoTLibTQB.service.ZoneAccessService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.MessageDeliveryException;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.MessageBuilder;
import org.springframework.security.authentication.AbstractAuthenticationToken;
import org.springframework.security.authentication.TestingAuthenticationToken;
import org.springframework.security.oauth2.jwt.BadJwtException;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationConverter;

import java.security.Principal;
import java.time.Instant;
import java.util.Collections;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class StompChannelInterceptorTest {

    @Mock
    CustomJwtDecoder customJwtDecoder;

    @Mock
    JwtAuthenticationConverter jwtAuthenticationConverter;

    @Mock
    UserRepository userRepository;

    @Mock
    MessageChannel messageChannel;

    StompChannelInterceptor interceptor;

    Jwt mockJwt;
    AbstractAuthenticationToken mockAuth;

    @BeforeEach
    void setUp() {
        interceptor = new StompChannelInterceptor(
                customJwtDecoder,
                jwtAuthenticationConverter,
                new ZoneAccessService(userRepository, null, null)
        );
        mockJwt = new Jwt(
                "mock.token.value",
                Instant.now(),
                Instant.now().plusSeconds(3600),
                Map.of("alg", "HS512"),
                Map.of("sub", "john_doe", "roles", Collections.singletonList("USER"))
        );
        mockAuth = new TestingAuthenticationToken("john_doe", "credentials", "ROLE_USER");
    }

    @Test
    @DisplayName("CONNECT with valid Bearer token sets authenticated Principal in simpUser")
    void connect_validBearerToken_authenticatesUser() {
        StompHeaderAccessor accessor = StompHeaderAccessor.create(StompCommand.CONNECT);
        accessor.setLeaveMutable(true);
        accessor.setNativeHeader("Authorization", "Bearer valid.jwt.token");
        Message<byte[]> message = MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders());

        when(customJwtDecoder.decode("valid.jwt.token")).thenReturn(mockJwt);
        when(jwtAuthenticationConverter.convert(mockJwt)).thenReturn(mockAuth);

        Message<?> result = interceptor.preSend(message, messageChannel);

        assertThat(result).isNotNull();
        StompHeaderAccessor resultAccessor = StompHeaderAccessor.wrap(result);
        Principal simpUser = resultAccessor.getUser();
        assertThat(simpUser).isNotNull();
        assertThat(simpUser.getName()).isEqualTo("john_doe");
        verify(customJwtDecoder, times(1)).decode("valid.jwt.token");
        verify(jwtAuthenticationConverter, times(1)).convert(mockJwt);
    }

    @Test
    @DisplayName("CONNECT with raw token without Bearer prefix still extracts and validates token")
    void connect_validRawToken_authenticatesUser() {
        StompHeaderAccessor accessor = StompHeaderAccessor.create(StompCommand.CONNECT);
        accessor.setLeaveMutable(true);
        accessor.setNativeHeader("Authorization", "valid.raw.token");
        Message<byte[]> message = MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders());

        when(customJwtDecoder.decode("valid.raw.token")).thenReturn(mockJwt);
        when(jwtAuthenticationConverter.convert(mockJwt)).thenReturn(mockAuth);

        Message<?> result = interceptor.preSend(message, messageChannel);

        assertThat(result).isNotNull();
        StompHeaderAccessor resultAccessor = StompHeaderAccessor.wrap(result);
        assertThat(resultAccessor.getUser()).isNotNull();
        assertThat(resultAccessor.getUser().getName()).isEqualTo("john_doe");
    }

    @Test
    @DisplayName("CONNECT with token in 'token' header extracts and authenticates")
    void connect_tokenInTokenHeader_authenticatesUser() {
        StompHeaderAccessor accessor = StompHeaderAccessor.create(StompCommand.CONNECT);
        accessor.setLeaveMutable(true);
        accessor.setNativeHeader("token", "header.token.value");
        Message<byte[]> message = MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders());

        when(customJwtDecoder.decode("header.token.value")).thenReturn(mockJwt);
        when(jwtAuthenticationConverter.convert(mockJwt)).thenReturn(mockAuth);

        Message<?> result = interceptor.preSend(message, messageChannel);

        assertThat(result).isNotNull();
        StompHeaderAccessor resultAccessor = StompHeaderAccessor.wrap(result);
        assertThat(resultAccessor.getUser()).isNotNull();
    }

    @Test
    @DisplayName("CONNECT with missing Authorization header throws MessageDeliveryException")
    void connect_missingToken_throwsException() {
        StompHeaderAccessor accessor = StompHeaderAccessor.create(StompCommand.CONNECT);
        accessor.setLeaveMutable(true);
        Message<byte[]> message = MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders());

        assertThatThrownBy(() -> interceptor.preSend(message, messageChannel))
                .isInstanceOf(MessageDeliveryException.class)
                .hasMessageContaining("Missing or empty Authorization token");

        verify(customJwtDecoder, never()).decode(anyString());
    }

    @Test
    @DisplayName("CONNECT with invalid JWT throws MessageDeliveryException")
    void connect_invalidToken_throwsException() {
        StompHeaderAccessor accessor = StompHeaderAccessor.create(StompCommand.CONNECT);
        accessor.setLeaveMutable(true);
        accessor.setNativeHeader("Authorization", "Bearer invalid.token");
        Message<byte[]> message = MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders());

        when(customJwtDecoder.decode("invalid.token")).thenThrow(new BadJwtException("Invalid signature"));

        assertThatThrownBy(() -> interceptor.preSend(message, messageChannel))
                .isInstanceOf(MessageDeliveryException.class)
                .hasMessageContaining("Invalid JWT token");
    }

    @Test
    @DisplayName("SUBSCRIBE to room telemetry with READ_SENSOR_DATA + VIEW_ALL_ZONES succeeds; missing permission or zone access throws MessageDeliveryException")
    void subscribe_authenticatedUser_success() {
        StompHeaderAccessor allowedAccessor = StompHeaderAccessor.create(StompCommand.SUBSCRIBE);
        allowedAccessor.setLeaveMutable(true);
        allowedAccessor.setDestination("/topic/rooms/room-101/telemetry");
        allowedAccessor.setUser(new TestingAuthenticationToken("alice", "pass", "READ_SENSOR_DATA", "VIEW_ALL_ZONES"));
        Message<byte[]> allowedMessage = MessageBuilder.createMessage(new byte[0], allowedAccessor.getMessageHeaders());

        Message<?> result = interceptor.preSend(allowedMessage, messageChannel);
        assertThat(result).isNotNull();

        StompHeaderAccessor scopedDeniedAccessor = StompHeaderAccessor.create(StompCommand.SUBSCRIBE);
        scopedDeniedAccessor.setLeaveMutable(true);
        scopedDeniedAccessor.setDestination("/topic/rooms/room-101/telemetry");
        scopedDeniedAccessor.setUser(new TestingAuthenticationToken("scoped_no_zone", "pass", "READ_SENSOR_DATA"));
        Message<byte[]> scopedDeniedMessage = MessageBuilder.createMessage(new byte[0], scopedDeniedAccessor.getMessageHeaders());

        assertThatThrownBy(() -> interceptor.preSend(scopedDeniedMessage, messageChannel))
                .isInstanceOf(MessageDeliveryException.class)
                .hasMessageContaining("zone access denied");

        StompHeaderAccessor deniedAccessor = StompHeaderAccessor.create(StompCommand.SUBSCRIBE);
        deniedAccessor.setLeaveMutable(true);
        deniedAccessor.setDestination("/topic/rooms/room-101/telemetry");
        deniedAccessor.setUser(new TestingAuthenticationToken("bob", "pass", "VIEW_ALERTS"));
        Message<byte[]> deniedMessage = MessageBuilder.createMessage(new byte[0], deniedAccessor.getMessageHeaders());

        assertThatThrownBy(() -> interceptor.preSend(deniedMessage, messageChannel))
                .isInstanceOf(MessageDeliveryException.class)
                .hasMessageContaining("Access denied: READ_SENSOR_DATA permission required for room telemetry");
    }

    @Test
    @DisplayName("SUBSCRIBE with unauthenticated user (null Principal) throws MessageDeliveryException")
    void subscribe_unauthenticatedUser_throwsException() {
        StompHeaderAccessor accessor = StompHeaderAccessor.create(StompCommand.SUBSCRIBE);
        accessor.setLeaveMutable(true);
        accessor.setDestination("/topic/rooms/room-101/telemetry");
        accessor.setUser(null);
        Message<byte[]> message = MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders());

        assertThatThrownBy(() -> interceptor.preSend(message, messageChannel))
                .isInstanceOf(MessageDeliveryException.class)
                .hasMessageContaining("Access denied: user must be authenticated to subscribe");
    }

    @Test
    @DisplayName("SEND frame to /topic destination throws MessageDeliveryException")
    void send_toTopicDestination_throwsMessageDeliveryException() {
        StompHeaderAccessor accessor = StompHeaderAccessor.create(StompCommand.SEND);
        accessor.setLeaveMutable(true);
        accessor.setDestination("/topic/rooms/room-101/telemetry");
        accessor.setUser(new TestingAuthenticationToken("attacker", "pass"));
        Message<byte[]> message = MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders());

        assertThatThrownBy(() -> interceptor.preSend(message, messageChannel))
                .isInstanceOf(MessageDeliveryException.class)
                .hasMessageContaining("Client SEND to broker topics is forbidden");
    }

    @Test
    @DisplayName("SUBSCRIBE to /topic/alerts by user without alert permissions throws MessageDeliveryException")
    void subscribe_alerts_unauthorizedUser_throwsMessageDeliveryException() {
        StompHeaderAccessor accessor = StompHeaderAccessor.create(StompCommand.SUBSCRIBE);
        accessor.setLeaveMutable(true);
        accessor.setDestination("/topic/alerts");

        accessor.setUser(new TestingAuthenticationToken("alice", "pass", "VIEW_DEVICE_STATUS"));
        Message<byte[]> message = MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders());

        assertThatThrownBy(() -> interceptor.preSend(message, messageChannel))
                .isInstanceOf(MessageDeliveryException.class)
                .hasMessageContaining("Access denied: VIEW_ALERTS and VIEW_ALL_ZONES permissions required for /topic/alerts");
    }

    @Test
    @DisplayName("SUBSCRIBE to /topic/rooms by DEVICE role throws MessageDeliveryException")
    void subscribe_rooms_deviceRole_throwsMessageDeliveryException() {
        StompHeaderAccessor accessor = StompHeaderAccessor.create(StompCommand.SUBSCRIBE);
        accessor.setLeaveMutable(true);
        accessor.setDestination("/topic/rooms/room-101/telemetry");
        accessor.setUser(new TestingAuthenticationToken("esp32", "pass", "ROLE_DEVICE", "READ_SENSOR_DATA"));
        Message<byte[]> message = MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders());

        assertThatThrownBy(() -> interceptor.preSend(message, messageChannel))
                .isInstanceOf(MessageDeliveryException.class)
                .hasMessageContaining("Access denied: READ_SENSOR_DATA permission required for room telemetry");
    }

    @Test
    @DisplayName("SEND frame passes through unchanged without blocking")
    void send_command_passesThrough() {
        StompHeaderAccessor accessor = StompHeaderAccessor.create(StompCommand.SEND);
        accessor.setLeaveMutable(true);
        accessor.setDestination("/app/chat");
        Message<byte[]> message = MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders());

        Message<?> result = interceptor.preSend(message, messageChannel);

        assertThat(result).isNotNull();
    }

    @Test
    @DisplayName("Anonymous public kiosk CONNECT + SUBSCRIBE to /topic/public/rooms/* allowed, but /topic/alerts rejected")
    void anonymousPublicKiosk_allowsPublicRoomTopicAndRejectsAlerts() {
        StompHeaderAccessor connectAcc = StompHeaderAccessor.create(StompCommand.CONNECT);
        connectAcc.setLeaveMutable(true);
        connectAcc.setNativeHeader("X-Public-Kiosk", "true");
        Message<byte[]> connectMsg = MessageBuilder.createMessage(new byte[0], connectAcc.getMessageHeaders());

        Message<?> connected = interceptor.preSend(connectMsg, messageChannel);
        assertThat(connected).isNotNull();

        StompHeaderAccessor subPublic = StompHeaderAccessor.create(StompCommand.SUBSCRIBE);
        subPublic.setLeaveMutable(true);
        subPublic.setDestination("/topic/public/rooms/room-101/telemetry");
        subPublic.setUser(null);
        Message<byte[]> subPublicMsg = MessageBuilder.createMessage(new byte[0], subPublic.getMessageHeaders());
        assertThat(interceptor.preSend(subPublicMsg, messageChannel)).isNotNull();

        StompHeaderAccessor subAlerts = StompHeaderAccessor.create(StompCommand.SUBSCRIBE);
        subAlerts.setLeaveMutable(true);
        subAlerts.setDestination("/topic/alerts");
        subAlerts.setUser(null);
        Message<byte[]> subAlertsMsg = MessageBuilder.createMessage(new byte[0], subAlerts.getMessageHeaders());
        assertThatThrownBy(() -> interceptor.preSend(subAlertsMsg, messageChannel))
                .isInstanceOf(MessageDeliveryException.class)
                .hasMessageContaining("Access denied");
    }

    @Test
    @DisplayName("SUBSCRIBE to /topic/alerts requires VIEW_ALERTS + VIEW_ALL_ZONES; /topic/zones/{zoneId}/alerts allows assigned zone without VIEW_ALL_ZONES")
    void subscribe_alerts_customRoleWithViewAlertsPermission_succeeds() {
        TestingAuthenticationToken allZonesUser = new TestingAuthenticationToken(
                "custom_user", "pass", "CUSTOM_ROLE", "VIEW_ALERTS", "VIEW_ALL_ZONES");

        for (String destination : new String[]{"/topic/alerts", "/topic/zones/ZONE_A/alerts"}) {
            StompHeaderAccessor accessor = StompHeaderAccessor.create(StompCommand.SUBSCRIBE);
            accessor.setLeaveMutable(true);
            accessor.setDestination(destination);
            accessor.setUser(allZonesUser);
            Message<byte[]> message = MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders());

            assertThat(interceptor.preSend(message, messageChannel)).isNotNull();
        }

        User zoneManager = User.builder().username("zm_a").assignedZones(Set.of("ZONE_A")).build();
        when(userRepository.findByUsername("zm_a")).thenReturn(Optional.of(zoneManager));
        TestingAuthenticationToken scopedUser = new TestingAuthenticationToken(
                "zm_a", "pass", "ZONE_MANAGER", "VIEW_ALERTS");

        StompHeaderAccessor globalAccessor = StompHeaderAccessor.create(StompCommand.SUBSCRIBE);
        globalAccessor.setLeaveMutable(true);
        globalAccessor.setDestination("/topic/alerts");
        globalAccessor.setUser(scopedUser);
        Message<byte[]> globalMsg = MessageBuilder.createMessage(new byte[0], globalAccessor.getMessageHeaders());
        assertThatThrownBy(() -> interceptor.preSend(globalMsg, messageChannel))
                .isInstanceOf(MessageDeliveryException.class)
                .hasMessageContaining("VIEW_ALL_ZONES");

        StompHeaderAccessor zoneAAccessor = StompHeaderAccessor.create(StompCommand.SUBSCRIBE);
        zoneAAccessor.setLeaveMutable(true);
        zoneAAccessor.setDestination("/topic/zones/ZONE_A/alerts");
        zoneAAccessor.setUser(scopedUser);
        assertThat(interceptor.preSend(MessageBuilder.createMessage(new byte[0], zoneAAccessor.getMessageHeaders()), messageChannel))
                .isNotNull();

        StompHeaderAccessor zoneBAccessor = StompHeaderAccessor.create(StompCommand.SUBSCRIBE);
        zoneBAccessor.setLeaveMutable(true);
        zoneBAccessor.setDestination("/topic/zones/ZONE_B/alerts");
        zoneBAccessor.setUser(scopedUser);
        Message<byte[]> zoneBMsg = MessageBuilder.createMessage(new byte[0], zoneBAccessor.getMessageHeaders());
        assertThatThrownBy(() -> interceptor.preSend(zoneBMsg, messageChannel))
                .isInstanceOf(MessageDeliveryException.class)
                .hasMessageContaining("zone access denied");
    }

    @Test
    @DisplayName("SUBSCRIBE to /topic/alerts rejects bare ADMIN/ROLE_ADMIN without VIEW_ALERTS + VIEW_ALL_ZONES")
    void subscribe_alerts_adminAuthorities_succeeds() {
        for (String roleAuthority : new String[]{"ADMIN", "ROLE_ADMIN"}) {
            TestingAuthenticationToken bareAdmin = new TestingAuthenticationToken("admin_user", "pass", roleAuthority);
            StompHeaderAccessor bareAccessor = StompHeaderAccessor.create(StompCommand.SUBSCRIBE);
            bareAccessor.setLeaveMutable(true);
            bareAccessor.setDestination("/topic/alerts");
            bareAccessor.setUser(bareAdmin);
            Message<byte[]> bareMessage = MessageBuilder.createMessage(new byte[0], bareAccessor.getMessageHeaders());

            assertThatThrownBy(() -> interceptor.preSend(bareMessage, messageChannel))
                    .isInstanceOf(MessageDeliveryException.class)
                    .hasMessageContaining("VIEW_ALERTS and VIEW_ALL_ZONES");

            TestingAuthenticationToken permittedAdmin = new TestingAuthenticationToken(
                    "admin_user", "pass", roleAuthority, "VIEW_ALERTS", "VIEW_ALL_ZONES");
            for (String destination : new String[]{"/topic/alerts", "/topic/zones/ZONE_B/alerts"}) {
                StompHeaderAccessor accessor = StompHeaderAccessor.create(StompCommand.SUBSCRIBE);
                accessor.setLeaveMutable(true);
                accessor.setDestination(destination);
                accessor.setUser(permittedAdmin);
                Message<byte[]> message = MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders());

                assertThat(interceptor.preSend(message, messageChannel)).isNotNull();
            }
        }
    }

    @Test
    @DisplayName("SUBSCRIBE to /topic/alerts and /topic/zones/{zoneId}/alerts rejects roles missing VIEW_ALERTS")
    void subscribe_alerts_rolesWithoutViewAlertsPermission_throwsMessageDeliveryException() {
        for (String role : new String[]{"VIEWER", "ROLE_VIEWER", "LIBRARIAN", "ZONE_MANAGER", "MAINTENANCE"}) {
            TestingAuthenticationToken strippedUser = new TestingAuthenticationToken(
                    "user_" + role, "pass", role, "READ_SENSOR_DATA", "VIEW_ALL_ZONES");

            StompHeaderAccessor globalAccessor = StompHeaderAccessor.create(StompCommand.SUBSCRIBE);
            globalAccessor.setLeaveMutable(true);
            globalAccessor.setDestination("/topic/alerts");
            globalAccessor.setUser(strippedUser);
            Message<byte[]> globalMsg = MessageBuilder.createMessage(new byte[0], globalAccessor.getMessageHeaders());

            assertThatThrownBy(() -> interceptor.preSend(globalMsg, messageChannel))
                    .isInstanceOf(MessageDeliveryException.class)
                    .hasMessageContaining("Access denied: VIEW_ALERTS and VIEW_ALL_ZONES permissions required for /topic/alerts");

            StompHeaderAccessor zoneAccessor = StompHeaderAccessor.create(StompCommand.SUBSCRIBE);
            zoneAccessor.setLeaveMutable(true);
            zoneAccessor.setDestination("/topic/zones/ZONE_A/alerts");
            zoneAccessor.setUser(strippedUser);
            Message<byte[]> zoneMsg = MessageBuilder.createMessage(new byte[0], zoneAccessor.getMessageHeaders());

            assertThatThrownBy(() -> interceptor.preSend(zoneMsg, messageChannel))
                    .isInstanceOf(MessageDeliveryException.class)
                    .hasMessageContaining("Access denied: VIEW_ALERTS permission required for /topic/zones/ZONE_A/alerts");
        }
    }

    @Test
    @DisplayName("SUBSCRIBE to /topic/zones/{zoneId}/alerts with unauthenticated user throws MessageDeliveryException")
    void subscribe_zoneAlerts_unauthenticatedUser_throwsMessageDeliveryException() {
        StompHeaderAccessor accessor = StompHeaderAccessor.create(StompCommand.SUBSCRIBE);
        accessor.setLeaveMutable(true);
        accessor.setDestination("/topic/zones/ZONE_A/alerts");
        accessor.setUser(null);
        Message<byte[]> message = MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders());

        assertThatThrownBy(() -> interceptor.preSend(message, messageChannel))
                .isInstanceOf(MessageDeliveryException.class)
                .hasMessageContaining("Access denied: user must be authenticated to subscribe");
    }

    @Test
    @DisplayName("Anonymous kiosk SUBSCRIBE to BOOK_STORAGE public topic is rejected when RoomRepository is present")
    void subscribe_anonymousPublicTopic_bookStorageRejected() {
        RoomRepository roomRepo = mock(RoomRepository.class);
        when(roomRepo.findById("room-storage")).thenReturn(Optional.of(
                Room.builder().id("room-storage").type(RoomType.BOOK_STORAGE).publicVisible(false).build()));

        StompChannelInterceptor strictInterceptor = new StompChannelInterceptor(
                customJwtDecoder,
                jwtAuthenticationConverter,
                new ZoneAccessService(userRepository, null, null, roomRepo),
                roomRepo
        );

        StompHeaderAccessor storageAcc = StompHeaderAccessor.create(StompCommand.SUBSCRIBE);
        storageAcc.setLeaveMutable(true);
        storageAcc.setDestination("/topic/public/rooms/room-storage/telemetry");
        storageAcc.setUser(null);
        Message<byte[]> storageMsg = MessageBuilder.createMessage(new byte[0], storageAcc.getMessageHeaders());

        assertThatThrownBy(() -> strictInterceptor.preSend(storageMsg, messageChannel))
                .isInstanceOf(MessageDeliveryException.class)
                .hasMessageContaining("not publicly visible");
    }

    @Test
    @DisplayName("SUBSCRIBE re-validates session JWT and rejects revoked token; StompSessionRegistry evicts expired WebSocket with POLICY_VIOLATION")
    void subscribe_revokedTokenRejected_andRegistryEvictsExpiredSession() throws Exception {
        StompSessionRegistry registry = new StompSessionRegistry(customJwtDecoder);
        interceptor.setStompSessionRegistry(registry);

        org.springframework.web.socket.WebSocketSession wsSession = mock(org.springframework.web.socket.WebSocketSession.class);
        when(wsSession.getId()).thenReturn("sess-1");
        when(wsSession.isOpen()).thenReturn(true);
        registry.registerSession(wsSession);

        java.util.Map<String, Object> attrs = new java.util.HashMap<>();
        StompHeaderAccessor connectAcc = StompHeaderAccessor.create(StompCommand.CONNECT);
        connectAcc.setLeaveMutable(true);
        connectAcc.setSessionId("sess-1");
        connectAcc.setSessionAttributes(attrs);
        connectAcc.setNativeHeader("Authorization", "Bearer live.jwt.token");

        when(customJwtDecoder.decode("live.jwt.token")).thenReturn(mockJwt);
        when(jwtAuthenticationConverter.convert(mockJwt))
                .thenReturn(new TestingAuthenticationToken("alice", "pass", "READ_SENSOR_DATA", "VIEW_ALL_ZONES"));

        interceptor.preSend(MessageBuilder.createMessage(new byte[0], connectAcc.getMessageHeaders()), messageChannel);

        when(customJwtDecoder.decode("live.jwt.token")).thenThrow(new BadJwtException("Token revoked"));

        StompHeaderAccessor subAcc = StompHeaderAccessor.create(StompCommand.SUBSCRIBE);
        subAcc.setLeaveMutable(true);
        subAcc.setSessionId("sess-1");
        subAcc.setSessionAttributes(attrs);
        subAcc.setDestination("/topic/rooms/room-101/telemetry");
        subAcc.setUser(new TestingAuthenticationToken("alice", "pass", "READ_SENSOR_DATA", "VIEW_ALL_ZONES"));

        assertThatThrownBy(() -> interceptor.preSend(MessageBuilder.createMessage(new byte[0], subAcc.getMessageHeaders()), messageChannel))
                .isInstanceOf(MessageDeliveryException.class)
                .hasMessage("Invalid JWT token");

        int evicted = registry.evictExpiredOrRevokedSessions();
        assertThat(evicted).isEqualTo(1);
        verify(wsSession).close(org.springframework.web.socket.CloseStatus.POLICY_VIOLATION);
    }
}
