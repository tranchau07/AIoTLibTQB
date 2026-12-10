package com.example.AIoTLibTQB.configuration;

import com.example.AIoTLibTQB.service.MqttMessageDispatcherService;
import lombok.AccessLevel;
import lombok.experimental.FieldDefaults;
import org.eclipse.paho.client.mqttv3.IMqttAsyncClient;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.actuate.health.Health;
import org.springframework.boot.actuate.health.HealthIndicator;
import org.springframework.context.event.EventListener;
import org.springframework.integration.mqtt.event.MqttConnectionFailedEvent;
import org.springframework.integration.mqtt.event.MqttSubscribedEvent;
import org.springframework.integration.mqtt.inbound.MqttPahoMessageDrivenChannelAdapter;
import org.springframework.stereotype.Component;
import org.springframework.util.ReflectionUtils;

import java.lang.reflect.Field;
import java.time.Instant;
import java.util.concurrent.atomic.AtomicReference;

@Component("mqtt")
@FieldDefaults(level = AccessLevel.PRIVATE, makeFinal = true)
public class MqttHealthIndicator implements HealthIndicator {

    private static final Field PAHO_CLIENT_FIELD;

    static {
        Field field = ReflectionUtils.findField(
                MqttPahoMessageDrivenChannelAdapter.class,
                "client",
                IMqttAsyncClient.class
        );
        if (field != null) {
            field.setAccessible(true);
        }
        PAHO_CLIENT_FIELD = field;
    }

    ObjectProvider<MqttPahoMessageDrivenChannelAdapter> adapterProvider;
    MqttProperties mqttProperties;
    AtomicReference<Boolean> lastEventConnected = new AtomicReference<>(null);
    AtomicReference<String> lastFailureReason = new AtomicReference<>(null);
    AtomicReference<Instant> lastEventAt = new AtomicReference<>(null);

    @Autowired(required = false)
    @lombok.experimental.NonFinal
    MqttMessageDispatcherService dispatcherService;

    public void setDispatcherService(MqttMessageDispatcherService dispatcherService) {
        this.dispatcherService = dispatcherService;
    }

    public MqttHealthIndicator(
            ObjectProvider<MqttPahoMessageDrivenChannelAdapter> adapterProvider,
            MqttProperties mqttProperties
    ) {
        this.adapterProvider = adapterProvider;
        this.mqttProperties = mqttProperties;
    }

    @EventListener
    public void onMqttSubscribed(MqttSubscribedEvent event) {
        lastEventConnected.set(Boolean.TRUE);
        lastFailureReason.set(null);
        lastEventAt.set(Instant.now());
        if (dispatcherService != null) {
            dispatcherService.resetUnackedInflightCount();
        }
    }

    @EventListener
    public void onMqttConnectionFailed(MqttConnectionFailedEvent event) {
        lastEventConnected.set(Boolean.FALSE);
        Throwable cause = event != null ? event.getCause() : null;
        lastFailureReason.set(cause != null ? cause.getClass().getSimpleName() : "connection_failed");
        lastEventAt.set(Instant.now());
    }

    @Override
    public Health health() {
        MqttPahoMessageDrivenChannelAdapter adapter = adapterProvider.getIfAvailable();
        String broker = sanitizeBrokerUrl(mqttProperties.getBrokerUrl());

        if (adapter == null) {
            return Health.down()
                    .withDetail("broker", broker)
                    .withDetail("reason", "adapter_unavailable")
                    .build();
        }

        boolean running = adapter.isRunning();
        if (!running) {
            return Health.down()
                    .withDetail("broker", broker)
                    .withDetail("running", false)
                    .withDetail("connected", false)
                    .build();
        }

        Boolean liveClientConnected = inspectLiveClientConnected(adapter);
        if (Boolean.FALSE.equals(liveClientConnected)) {
            return buildDownWithReason(broker, "paho_client_disconnected");
        }

        Boolean eventConnected = lastEventConnected.get();
        if (Boolean.FALSE.equals(eventConnected) && !Boolean.TRUE.equals(liveClientConnected)) {
            String reason = lastFailureReason.get();
            return buildDownWithReason(broker, reason != null ? reason : "connection_failed");
        }

        if (liveClientConnected == null && eventConnected == null) {
            return Health.unknown()
                    .withDetail("broker", broker)
                    .withDetail("running", true)
                    .withDetail("connected", false)
                    .withDetail("reason", "connecting")
                    .build();
        }

        Health.Builder builder = Health.up()
                .withDetail("broker", broker)
                .withDetail("running", true)
                .withDetail("connected", true);
        if (dispatcherService != null) {
            builder.withDetail("unackedInflightCount", dispatcherService.getUnackedInflightCount());
        }
        Instant updatedAt = lastEventAt.get();
        if (updatedAt != null) {
            builder.withDetail("lastEventAt", updatedAt.toString());
        }
        return builder.build();
    }

    private Health buildDownWithReason(String broker, String reason) {
        Health.Builder builder = Health.down()
                .withDetail("broker", broker)
                .withDetail("running", true)
                .withDetail("connected", false)
                .withDetail("reason", reason);
        Instant updatedAt = lastEventAt.get();
        if (updatedAt != null) {
            builder.withDetail("lastEventAt", updatedAt.toString());
        }
        return builder.build();
    }

    private Boolean inspectLiveClientConnected(MqttPahoMessageDrivenChannelAdapter adapter) {
        if (PAHO_CLIENT_FIELD == null) {
            return null;
        }
        try {
            Object raw = ReflectionUtils.getField(PAHO_CLIENT_FIELD, adapter);
            if (raw instanceof IMqttAsyncClient client) {
                return client.isConnected();
            }
        } catch (RuntimeException ignored) {
            return null;
        }
        return null;
    }

    static String sanitizeBrokerUrl(String brokerUrl) {
        if (brokerUrl == null || brokerUrl.isBlank()) {
            return "unknown";
        }
        String trimmed = brokerUrl.trim();
        int atIdx = trimmed.indexOf('@');
        int schemeIdx = trimmed.indexOf("://");
        if (atIdx > 0 && schemeIdx > 0 && atIdx > schemeIdx + 3) {
            return trimmed.substring(0, schemeIdx + 3) + trimmed.substring(atIdx + 1);
        }
        return trimmed;
    }
}
