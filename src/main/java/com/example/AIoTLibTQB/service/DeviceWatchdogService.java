package com.example.AIoTLibTQB.service;

import com.example.AIoTLibTQB.document.Device;
import com.example.AIoTLibTQB.repository.DeviceRepository;
import jakarta.annotation.PostConstruct;
import lombok.AccessLevel;
import lombok.experimental.FieldDefaults;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.data.mongodb.core.query.Update;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

@Slf4j
@Service
@FieldDefaults(level = AccessLevel.PRIVATE, makeFinal = true)
public class DeviceWatchdogService {

    DeviceRepository deviceRepository;
    MongoTemplate mongoTemplate;
    AlertService alertService;
    DeviceMetadataCache deviceMetadataCache;

    @Autowired(required = false)
    @lombok.experimental.NonFinal
    LatestTelemetryCache latestTelemetryCache;

    public void setLatestTelemetryCache(LatestTelemetryCache latestTelemetryCache) {
        this.latestTelemetryCache = latestTelemetryCache;
    }

    @lombok.experimental.NonFinal
    Clock clock;

    Set<String> offlineDeviceHardwareIds = ConcurrentHashMap.newKeySet();

    @Autowired
    public DeviceWatchdogService(
            DeviceRepository deviceRepository,
            MongoTemplate mongoTemplate,
            AlertService alertService,
            DeviceMetadataCache deviceMetadataCache,
            @Autowired(required = false) Clock clock) {
        this.deviceRepository = deviceRepository;
        this.mongoTemplate = mongoTemplate;
        this.alertService = alertService;
        this.deviceMetadataCache = deviceMetadataCache;
        this.clock = clock != null ? clock : Clock.systemUTC();
    }

    public DeviceWatchdogService(
            DeviceRepository deviceRepository,
            MongoTemplate mongoTemplate,
            AlertService alertService,
            DeviceMetadataCache deviceMetadataCache) {
        this(deviceRepository, mongoTemplate, alertService, deviceMetadataCache, Clock.systemUTC());
    }

    @PostConstruct
    public void rehydrateOfflineDevicesFromDb() {
        try {
            List<Device> devices = deviceRepository != null ? deviceRepository.findAll() : List.of();
            int count = 0;
            for (Device device : devices) {
                if (device != null && device.isActive() && device.getHardwareId() != null
                        && "OFFLINE".equalsIgnoreCase(device.getConnectionState())) {
                    offlineDeviceHardwareIds.add(device.getHardwareId());
                    count++;
                }
            }
            if (count > 0) {
                log.info("Rehydrated {} offline device(s) into watchdog memory on startup", count);
            }
        } catch (Exception e) {
            log.error("Failed watchdog offline device rehydration on startup: {}", e.getMessage(), e);
        }
    }

    @Scheduled(fixedRate = 15000)
    public void scanOfflineDevices() {
        Instant threshold = clock.instant().minus(2, ChronoUnit.MINUTES);
        scanOfflineDevices(threshold);
    }

    public List<String> scanOfflineDevices(Instant threshold) {
        log.debug("Starting watchdog offline scan with threshold={}", threshold);
        List<Device> staleDevices = new ArrayList<>();

        List<Device> pastThreshold = deviceRepository.findByIsActiveTrueAndLastSeenAtBefore(threshold);
        if (pastThreshold != null) {
            staleDevices.addAll(pastThreshold);
        }

        List<Device> nullLastSeen = deviceRepository.findByIsActiveTrueAndLastSeenAtIsNull();
        if (nullLastSeen != null) {
            for (Device dev : nullLastSeen) {
                if (dev != null && dev.getHardwareId() != null
                        && (dev.getCreatedAt() == null || !dev.getCreatedAt().isAfter(threshold))
                        && staleDevices.stream().noneMatch(d -> dev.getHardwareId().equals(d.getHardwareId()))) {
                    staleDevices.add(dev);
                }
            }
        }

        List<String> newlyOfflineHardwareIds = new ArrayList<>();

        for (Device device : staleDevices) {
            if (device == null || device.getHardwareId() == null) {
                continue;
            }

            if (device.getLastSeenAt() != null && !device.getLastSeenAt().isBefore(threshold)) {
                continue;
            }

            String hardwareId = device.getHardwareId();
            String deviceId = device.getId();
            String roomId = device.getRoomId();
            String zoneId = device.getZoneId();

            boolean alreadyOffline = "OFFLINE".equalsIgnoreCase(device.getConnectionState())
                    || offlineDeviceHardwareIds.contains(hardwareId);

            if (!alreadyOffline) {

                offlineDeviceHardwareIds.add(hardwareId);

                Query query = Query.query(Criteria.where("hardwareId").is(hardwareId));
                Update update = new Update()
                        .set("connectionState", "OFFLINE")
                        .set("lastOfflineAt", clock.instant());
                mongoTemplate.updateFirst(query, update, Device.class);

                alertService.triggerDeviceOfflineAlert(deviceId, hardwareId, roomId, zoneId);

                if (latestTelemetryCache != null && roomId != null) {
                    latestTelemetryCache.removeDeviceTelemetry(roomId, deviceId);
                }

                deviceMetadataCache.invalidate(hardwareId);

                newlyOfflineHardwareIds.add(hardwareId);
                log.warn("Watchdog transitioned device to OFFLINE: hardwareId={}, deviceId={}, roomId={}",
                        hardwareId, deviceId, roomId);
            } else {

                offlineDeviceHardwareIds.add(hardwareId);
            }
        }

        return newlyOfflineHardwareIds;
    }

    public boolean isOffline(String hardwareId) {
        if (hardwareId == null) {
            return false;
        }
        return offlineDeviceHardwareIds.contains(hardwareId);
    }

    public void recordOfflineDevice(String hardwareId) {
        if (hardwareId != null) {
            offlineDeviceHardwareIds.add(hardwareId);
        }
    }

    public boolean handleIncomingTelemetry(String hardwareId) {
        return handleIncomingTelemetry(hardwareId, null);
    }

    public boolean handleIncomingTelemetry(String hardwareId, Integer wifiRssi) {
        if (hardwareId == null) {
            return false;
        }

        if (offlineDeviceHardwareIds.remove(hardwareId)) {

            Query query = Query.query(Criteria.where("hardwareId").is(hardwareId));
            Update update = new Update()
                    .set("connectionState", "ONLINE")
                    .set("lastSeenAt", clock.instant());
            if (wifiRssi != null) {
                update.set("lastWifiRssi", wifiRssi);
            }
            mongoTemplate.updateFirst(query, update, Device.class);

            alertService.resolveDeviceOfflineAlert(hardwareId);

            deviceMetadataCache.invalidate(hardwareId);

            log.info("Device restored from OFFLINE to ONLINE: hardwareId={}", hardwareId);
            return true;
        }

        return false;
    }

    public boolean restoreOnline(String hardwareId) {
        return handleIncomingTelemetry(hardwareId);
    }

    public Set<String> getOfflineDeviceHardwareIds() {
        return Collections.unmodifiableSet(offlineDeviceHardwareIds);
    }

    public void markOfflineInMemory(String hardwareId) {
        if (hardwareId != null) {
            offlineDeviceHardwareIds.add(hardwareId);
        }
    }

    public void removeOfflineDevice(String hardwareId) {
        if (hardwareId != null) {
            offlineDeviceHardwareIds.remove(hardwareId);
        }
    }

    public void clearOfflineInMemory() {
        offlineDeviceHardwareIds.clear();
    }

    public void setClock(Clock clock) {
        this.clock = clock != null ? clock : Clock.systemUTC();
    }
}
