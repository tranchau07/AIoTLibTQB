package com.example.AIoTLibTQB.controller;

import com.example.AIoTLibTQB.dto.response.ApiResponse;
import com.example.AIoTLibTQB.dto.response.ZoneResponse;
import com.example.AIoTLibTQB.service.ZoneAccessService;
import lombok.AccessLevel;
import lombok.RequiredArgsConstructor;
import lombok.experimental.FieldDefaults;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/v1/zones")
@RequiredArgsConstructor
@FieldDefaults(level = AccessLevel.PRIVATE, makeFinal = true)
public class ZoneController {

    ZoneAccessService zoneAccessService;

    @PreAuthorize("hasAnyAuthority('READ_SENSOR_DATA', 'VIEW_DEVICE_STATUS', 'MANAGE_DEVICES', 'MANAGE_ZONES', 'MANAGE_USERS', 'VIEW_ALERTS')")
    @GetMapping
    public ApiResponse<List<ZoneResponse>> getAll() {
        ZoneAccessService.ZoneScope scope = zoneAccessService.currentScope();
        List<ZoneResponse> definitions = zoneAccessService.listDefinitions();
        List<ZoneResponse> filtered = scope.fullAccess()
                ? definitions
                : definitions.stream().filter(z -> z != null && scope.allows(z.getId())).toList();
        return ApiResponse.<List<ZoneResponse>>builder()
                .result(filtered)
                .build();
    }
}
