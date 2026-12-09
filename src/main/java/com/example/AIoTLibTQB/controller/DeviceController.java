package com.example.AIoTLibTQB.controller;

import com.example.AIoTLibTQB.dto.request.DeviceAuthRequest;
import com.example.AIoTLibTQB.dto.request.DeviceRegistrationRequest;
import com.example.AIoTLibTQB.dto.request.DeviceUpdateRequest;
import com.example.AIoTLibTQB.dto.response.ApiResponse;
import com.example.AIoTLibTQB.dto.response.AuthenticationResponse;
import com.example.AIoTLibTQB.dto.response.DeviceRegistrationResponse;
import com.example.AIoTLibTQB.dto.response.DeviceResponse;
import com.example.AIoTLibTQB.dto.response.DiscoveredDeviceResponse;
import com.example.AIoTLibTQB.dto.response.PageResponse;
import com.example.AIoTLibTQB.enums.ErrorCode;
import com.example.AIoTLibTQB.exception.AppException;
import com.example.AIoTLibTQB.service.DeviceService;
import com.example.AIoTLibTQB.service.DiscoveredDeviceService;
import jakarta.validation.Valid;
import lombok.AccessLevel;
import lombok.RequiredArgsConstructor;
import lombok.experimental.FieldDefaults;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/v1/devices")
@RequiredArgsConstructor
@FieldDefaults(level = AccessLevel.PRIVATE, makeFinal = true)
public class DeviceController {

    DeviceService deviceService;
    DiscoveredDeviceService discoveredDeviceService;

    @PreAuthorize("hasAuthority('MANAGE_DEVICES')")
    @GetMapping("/discovered")
    public ApiResponse<List<DiscoveredDeviceResponse>> getDiscovered() {
        return ApiResponse.<List<DiscoveredDeviceResponse>>builder()
                .result(discoveredDeviceService.getDiscoveredDevices())
                .build();
    }

    @PreAuthorize("hasAuthority('MANAGE_DEVICES')")
    @PostMapping({"", "/register"})
    public ApiResponse<DeviceRegistrationResponse> register(
            @RequestBody @Valid DeviceRegistrationRequest request) {
        return ApiResponse.<DeviceRegistrationResponse>builder()
                .result(deviceService.register(request))
                .build();
    }

    @PreAuthorize("hasAuthority('MANAGE_DEVICES')")
    @PutMapping("/{id}")
    public ApiResponse<DeviceResponse> update(
            @PathVariable String id,
            @RequestBody @Valid DeviceUpdateRequest request) {
        return ApiResponse.<DeviceResponse>builder()
                .result(deviceService.update(id, request))
                .build();
    }

    @PreAuthorize("hasAuthority('WRITE_SENSOR_DATA')")
    @PostMapping("/{id}/heartbeat")
    public ApiResponse<Void> heartbeat(@PathVariable String id) {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth != null && auth.getPrincipal() instanceof Jwt jwt
                && "DEVICE".equalsIgnoreCase(jwt.getClaimAsString("tokenType"))) {
            String tokenDeviceId = jwt.getClaimAsString("deviceId");
            if (tokenDeviceId == null || !tokenDeviceId.equals(id)) {
                throw new AppException(ErrorCode.UNAUTHORIZED);
            }
        }
        deviceService.updateLastSeen(id);
        return ApiResponse.<Void>builder().build();
    }

    @PostMapping("/authenticate")
    public ApiResponse<AuthenticationResponse> authenticate(
            @RequestBody @Valid DeviceAuthRequest request) {
        return ApiResponse.<AuthenticationResponse>builder()
                .result(deviceService.authenticateDevice(request))
                .build();
    }

    @PreAuthorize("hasAuthority('VIEW_DEVICE_STATUS')")
    @GetMapping
    public ApiResponse<PageResponse<DeviceResponse>> getAll(
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "10") int size,
            @RequestParam(required = false) String zoneId,
            @RequestParam(required = false) String roomId,
            @RequestParam(required = false) String search,
            @RequestParam(required = false) String status) {
        int safePage = Math.max(0, page);
        int safeSize = Math.max(1, Math.min(100, size));
        Pageable pageable = PageRequest.of(safePage, safeSize);
        return ApiResponse.<PageResponse<DeviceResponse>>builder()
                .result(deviceService.getAll(pageable, zoneId, roomId, search, status))
                .build();
    }

    @PreAuthorize("hasAuthority('VIEW_DEVICE_STATUS')")
    @GetMapping("/{id}")
    public ApiResponse<DeviceResponse> getById(@PathVariable String id) {
        return ApiResponse.<DeviceResponse>builder()
                .result(deviceService.getById(id))
                .build();
    }

    @PreAuthorize("hasAuthority('VIEW_DEVICE_STATUS')")
    @GetMapping("/zone/{zoneId}")
    public ApiResponse<List<DeviceResponse>> getByZone(@PathVariable String zoneId) {
        return ApiResponse.<List<DeviceResponse>>builder()
                .result(deviceService.getByZone(zoneId))
                .build();
    }

    @PreAuthorize("hasAuthority('MANAGE_DEVICES')")
    @PostMapping("/{id}/regenerate-key")
    public ApiResponse<DeviceRegistrationResponse> regenerateKey(@PathVariable String id) {
        return ApiResponse.<DeviceRegistrationResponse>builder()
                .result(deviceService.regenerateApiKey(id))
                .build();
    }

    @PreAuthorize("hasAuthority('MANAGE_DEVICES')")
    @PatchMapping("/{id}/status")
    public ApiResponse<DeviceResponse> toggleStatus(
            @PathVariable String id,
            @RequestParam boolean active) {
        return ApiResponse.<DeviceResponse>builder()
                .result(deviceService.toggleStatus(id, active))
                .build();
    }

    @PreAuthorize("hasAuthority('ADMIN')")
    @DeleteMapping("/{id}")
    public ApiResponse<Void> delete(@PathVariable String id) {
        deviceService.delete(id);
        return ApiResponse.<Void>builder().build();
    }
}
