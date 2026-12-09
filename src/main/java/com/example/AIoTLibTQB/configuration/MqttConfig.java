package com.example.AIoTLibTQB.configuration;

import lombok.AccessLevel;
import lombok.RequiredArgsConstructor;
import lombok.experimental.FieldDefaults;
import org.eclipse.paho.client.mqttv3.MqttConnectOptions;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.integration.annotation.ServiceActivator;
import org.springframework.integration.channel.DirectChannel;
import org.springframework.integration.core.MessageProducer;
import org.springframework.integration.mqtt.core.DefaultMqttPahoClientFactory;
import org.springframework.integration.mqtt.core.MqttPahoClientFactory;
import org.springframework.integration.mqtt.inbound.MqttPahoMessageDrivenChannelAdapter;
import org.springframework.integration.mqtt.outbound.MqttPahoMessageHandler;
import org.springframework.integration.mqtt.support.DefaultPahoMessageConverter;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.MessageHandler;
import org.springframework.messaging.support.ExecutorSubscribableChannel;

import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLSocketFactory;
import javax.net.ssl.TrustManagerFactory;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.KeyStore;
import java.security.cert.Certificate;
import java.security.cert.CertificateFactory;
import java.util.Locale;
import java.util.concurrent.Executors;

@Configuration
@RequiredArgsConstructor
@FieldDefaults(level = AccessLevel.PRIVATE, makeFinal = true)
public class MqttConfig {

    MqttProperties mqttProperties;

    @Bean
    public MqttPahoClientFactory mqttClientFactory() {
        DefaultMqttPahoClientFactory factory = new DefaultMqttPahoClientFactory();
        MqttConnectOptions options = new MqttConnectOptions();
        String brokerUrl = mqttProperties.getBrokerUrl();
        options.setServerURIs(new String[] { brokerUrl });
        if (mqttProperties.getUsername() != null && !mqttProperties.getUsername().isBlank()) {
            options.setUserName(mqttProperties.getUsername());
            if (mqttProperties.getPassword() != null) {
                options.setPassword(mqttProperties.getPassword().toCharArray());
            }
        }
        if (isTlsBrokerUrl(brokerUrl)) {
            options.setSocketFactory(buildSslSocketFactory(mqttProperties.getTlsCaCertPath()));
            options.setHttpsHostnameVerificationEnabled(mqttProperties.isTlsHostnameVerification());
        }
        options.setCleanSession(mqttProperties.isCleanSession());
        options.setAutomaticReconnect(true);
        options.setKeepAliveInterval(30);
        options.setConnectionTimeout(10);
        options.setMaxInflight(mqttProperties.getMaxInflight());
        factory.setConnectionOptions(options);
        return factory;
    }

    static boolean isTlsBrokerUrl(String brokerUrl) {
        if (brokerUrl == null) {
            return false;
        }
        String normalized = brokerUrl.trim().toLowerCase(Locale.ROOT);
        return normalized.startsWith("ssl://") || normalized.startsWith("tls://");
    }

    static SSLSocketFactory buildSslSocketFactory(String caCertPath) {
        try {
            TrustManagerFactory tmf = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
            if (caCertPath != null && !caCertPath.isBlank()) {
                KeyStore keyStore = KeyStore.getInstance(KeyStore.getDefaultType());
                keyStore.load(null, null);
                CertificateFactory cf = CertificateFactory.getInstance("X.509");
                try (InputStream is = Files.newInputStream(Path.of(caCertPath.trim()))) {
                    int index = 0;
                    for (Certificate cert : cf.generateCertificates(is)) {
                        keyStore.setCertificateEntry("mqtt-ca-" + index++, cert);
                    }
                    if (index == 0) {
                        throw new IllegalStateException("No X.509 certificates found in " + caCertPath);
                    }
                }
                tmf.init(keyStore);
            } else {
                tmf.init((KeyStore) null);
            }
            SSLContext sslContext = SSLContext.getInstance("TLS");
            sslContext.init(null, tmf.getTrustManagers(), null);
            return sslContext.getSocketFactory();
        } catch (Exception e) {
            throw new IllegalStateException("Failed to initialize MQTT TLS SSLSocketFactory", e);
        }
    }

    @Bean
    public MessageChannel mqttInboundChannel() {
        return new ExecutorSubscribableChannel(Executors.newVirtualThreadPerTaskExecutor());
    }

    @Bean
    public MessageChannel mqttOutboundChannel() {
        return new DirectChannel();
    }

    @Bean
    @ServiceActivator(inputChannel = "mqttOutboundChannel")
    public MessageHandler mqttOutbound() {
        String baseClientId = mqttProperties.getClientId() != null && !mqttProperties.getClientId().isBlank()
                ? mqttProperties.getClientId().trim()
                : "aiot_backend";
        MqttPahoMessageHandler handler = new MqttPahoMessageHandler(
                baseClientId + "_publisher",
                mqttClientFactory()
        );
        handler.setAsync(true);
        handler.setDefaultQos(1);
        handler.setDefaultRetained(false);
        return handler;
    }

    @Bean
    public MqttPahoMessageDrivenChannelAdapter inbound() {
        MqttPahoMessageDrivenChannelAdapter adapter =
                new MqttPahoMessageDrivenChannelAdapter(
                        mqttProperties.getClientId(),
                        mqttClientFactory(),
                        mqttProperties.getDefaultTelemetryTopic(),
                        mqttProperties.getDefaultStatusTopic()
                );
        adapter.setCompletionTimeout(5000);
        adapter.setConverter(new DefaultPahoMessageConverter());
        adapter.setQos(1);
        adapter.setManualAcks(mqttProperties.isManualAcks());
        adapter.setOutputChannel(mqttInboundChannel());
        return adapter;
    }
}
