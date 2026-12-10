package com.example.AIoTLibTQB.configuration;

import com.example.AIoTLibTQB.service.MqttMessageDispatcherService;
import org.eclipse.paho.client.mqttv3.IMqttAsyncClient;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.actuate.health.Health;
import org.springframework.boot.actuate.health.Status;
import org.springframework.integration.mqtt.event.MqttConnectionFailedEvent;
import org.springframework.integration.mqtt.event.MqttSubscribedEvent;
import org.springframework.integration.mqtt.inbound.MqttPahoMessageDrivenChannelAdapter;
import org.springframework.test.util.ReflectionTestUtils;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class MqttHealthIndicatorTest {

    @Mock
    private ObjectProvider<MqttPahoMessageDrivenChannelAdapter> adapterProvider;

    private MqttProperties mqttProperties;
    private MqttHealthIndicator indicator;

    @BeforeEach
    void setUp() {
        mqttProperties = new MqttProperties();
        mqttProperties.setBrokerUrl("ssl://mosquitto:8883");
        indicator = new MqttHealthIndicator(adapterProvider, mqttProperties);
    }

    @Test
    void health_returnsDownWhenAdapterMissing() {
        when(adapterProvider.getIfAvailable()).thenReturn(null);

        Health health = indicator.health();

        assertEquals(Status.DOWN, health.getStatus());
        assertEquals("adapter_unavailable", health.getDetails().get("reason"));
    }

    @Test
    void health_returnsDownWhenAdapterStopped() {
        MqttPahoMessageDrivenChannelAdapter adapter = mock(MqttPahoMessageDrivenChannelAdapter.class);
        when(adapter.isRunning()).thenReturn(false);
        when(adapterProvider.getIfAvailable()).thenReturn(adapter);

        Health health = indicator.health();

        assertEquals(Status.DOWN, health.getStatus());
        assertEquals(false, health.getDetails().get("running"));
    }

    @Test
    void health_returnsDownWhenLiveClientDisconnected() {
        MqttPahoMessageDrivenChannelAdapter adapter = mock(MqttPahoMessageDrivenChannelAdapter.class);
        IMqttAsyncClient client = mock(IMqttAsyncClient.class);
        when(adapter.isRunning()).thenReturn(true);
        when(client.isConnected()).thenReturn(false);
        ReflectionTestUtils.setField(adapter, "client", client);
        when(adapterProvider.getIfAvailable()).thenReturn(adapter);

        Health health = indicator.health();

        assertEquals(Status.DOWN, health.getStatus());
        assertEquals("paho_client_disconnected", health.getDetails().get("reason"));
    }

    @Test
    void health_transitionsDownOnFailureEventAndUpOnSubscribedEvent() {
        MqttPahoMessageDrivenChannelAdapter adapter = mock(MqttPahoMessageDrivenChannelAdapter.class);
        when(adapter.isRunning()).thenReturn(true);
        when(adapterProvider.getIfAvailable()).thenReturn(adapter);

        indicator.onMqttConnectionFailed(new MqttConnectionFailedEvent(adapter, new RuntimeException("lost")));
        Health failed = indicator.health();
        assertEquals(Status.DOWN, failed.getStatus());
        assertEquals("RuntimeException", failed.getDetails().get("reason"));

        indicator.onMqttSubscribed(new MqttSubscribedEvent(adapter, "subscribed"));
        Health recovered = indicator.health();
        assertEquals(Status.UP, recovered.getStatus());
        assertEquals(true, recovered.getDetails().get("connected"));
    }

    @Test
    void health_returnsUnknownWhenConnectingBeforeFirstEvent() {
        MqttPahoMessageDrivenChannelAdapter adapter = mock(MqttPahoMessageDrivenChannelAdapter.class);
        when(adapter.isRunning()).thenReturn(true);
        when(adapterProvider.getIfAvailable()).thenReturn(adapter);

        Health health = indicator.health();

        assertEquals(Status.UNKNOWN, health.getStatus());
        assertEquals("connecting", health.getDetails().get("reason"));
    }

    @Test
    void onMqttSubscribed_resetsDispatcherUnackedCounter() {
        MqttMessageDispatcherService dispatcher = mock(MqttMessageDispatcherService.class);
        MqttPahoMessageDrivenChannelAdapter adapter = mock(MqttPahoMessageDrivenChannelAdapter.class);
        when(adapter.isRunning()).thenReturn(true);
        when(adapterProvider.getIfAvailable()).thenReturn(adapter);
        when(dispatcher.getUnackedInflightCount()).thenReturn(0);
        indicator.setDispatcherService(dispatcher);

        indicator.onMqttSubscribed(new MqttSubscribedEvent(adapter, "subscribed"));
        Health health = indicator.health();

        verify(dispatcher).resetUnackedInflightCount();
        assertEquals(Status.UP, health.getStatus());
        assertEquals(0, health.getDetails().get("unackedInflightCount"));
    }

    @Test
    void sanitizeBrokerUrl_stripsEmbeddedCredentials() {
        assertEquals(
                "ssl://mosquitto:8883",
                MqttHealthIndicator.sanitizeBrokerUrl("ssl://user:secret@mosquitto:8883")
        );
    }
}
