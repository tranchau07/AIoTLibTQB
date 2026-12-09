package com.example.AIoTLibTQB.configuration;

import org.eclipse.paho.client.mqttv3.MqttConnectOptions;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.integration.mqtt.core.MqttPahoClientFactory;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class MqttConfigTlsTest {

    @Test
    @DisplayName("isTlsBrokerUrl recognizes ssl:// and tls:// schemes and excludes tcp://")
    void isTlsBrokerUrl_detectsScheme() {
        assertThat(MqttConfig.isTlsBrokerUrl("ssl://mosquitto:8883")).isTrue();
        assertThat(MqttConfig.isTlsBrokerUrl("tls://broker.example.org:8883")).isTrue();
        assertThat(MqttConfig.isTlsBrokerUrl("tcp://mosquitto:1883")).isFalse();
        assertThat(MqttConfig.isTlsBrokerUrl(null)).isFalse();
    }

    @Test
    @DisplayName("mqttClientFactory configures SSLSocketFactory for ssl:// broker URL")
    void mqttClientFactory_attachesSslSocketFactoryForTlsUrl() {
        MqttProperties props = new MqttProperties();
        props.setBrokerUrl("ssl://mosquitto:8883");
        props.setUsername("aiot_backend");
        props.setPassword("test-pass");
        props.setTlsHostnameVerification(true);

        MqttConfig config = new MqttConfig(props);
        MqttPahoClientFactory factory = config.mqttClientFactory();
        MqttConnectOptions options = factory.getConnectionOptions();

        assertThat(options.getSocketFactory()).isNotNull();
        assertThat(options.isHttpsHostnameVerificationEnabled()).isTrue();
    }

    @Test
    @DisplayName("mqttClientFactory leaves SSLSocketFactory null for plaintext tcp:// URL")
    void mqttClientFactory_skipsSslForPlainTcpUrl() {
        MqttProperties props = new MqttProperties();
        props.setBrokerUrl("tcp://mosquitto:1883");

        MqttConfig config = new MqttConfig(props);
        MqttConnectOptions options = config.mqttClientFactory().getConnectionOptions();

        assertThat(options.getSocketFactory()).isNull();
    }

    @Test
    @DisplayName("buildSslSocketFactory fails fast when configured CA PEM file does not exist")
    void buildSslSocketFactory_missingFileThrowsIllegalStateException() {
        assertThatThrownBy(() -> MqttConfig.buildSslSocketFactory("/nonexistent/mqtt/ca.crt"))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("MQTT TLS SSLSocketFactory");
    }

    @Test
    @DisplayName("mqttClientFactory and inbound adapter apply persistent session, maxInflight=100, and manualAcks=true")
    void mqttConfig_defaultsToPersistentSessionManualAcksAndMaxInflight() {
        MqttProperties props = new MqttProperties();
        MqttConfig config = new MqttConfig(props);

        MqttConnectOptions options = config.mqttClientFactory().getConnectionOptions();
        assertThat(options.isCleanSession()).isFalse();
        assertThat(options.getMaxInflight()).isEqualTo(100);

        var adapter = (org.springframework.integration.mqtt.inbound.MqttPahoMessageDrivenChannelAdapter) config.inbound();
        assertThat((Boolean) org.springframework.test.util.ReflectionTestUtils.getField(adapter, "manualAcks")).isTrue();
    }
}
