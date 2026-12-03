package com.example.AIoTLibTQB.controller;

import com.example.AIoTLibTQB.dto.response.ApiResponse;
import com.example.AIoTLibTQB.dto.response.ZoneResponse;
import com.example.AIoTLibTQB.service.ZoneAccessService;
import lombok.AccessLevel;
import lombok.RequiredArgsConstructor;
import lombok.experimental.FieldDefaults;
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

    @GetMapping
    public ApiResponse<List<ZoneResponse>> getAll() {
        return ApiResponse.<List<ZoneResponse>>builder()
                .result(zoneAccessService.listDefinitions())
                .build();
    }
}
