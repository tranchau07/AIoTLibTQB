package com.example.AIoTLibTQB.service;

import com.example.AIoTLibTQB.dto.response.TelemetryResponse;

import java.util.Map;
import java.util.Optional;

public interface LatestTelemetryCache {

    void putRoomTelemetry(String roomId, TelemetryResponse telemetry);

    Optional<TelemetryResponse> getRoomTelemetry(String roomId);

    Map<String, TelemetryResponse> getAllRoomLatest();

    void removeRoomTelemetry(String roomId);

    default void removeDeviceTelemetry(String roomId, String deviceId) {
    }
}
