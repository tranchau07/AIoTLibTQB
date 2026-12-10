package com.example.AIoTLibTQB.service;

import com.example.AIoTLibTQB.controller.PublicController;
import com.example.AIoTLibTQB.controller.TelemetryController;
import com.example.AIoTLibTQB.document.AcousticMetrics;
import com.example.AIoTLibTQB.document.AirQualityMetrics;
import com.example.AIoTLibTQB.document.ComfortScoreRecord;
import com.example.AIoTLibTQB.document.Device;
import com.example.AIoTLibTQB.document.EnvironmentMetrics;
import com.example.AIoTLibTQB.document.FurnitureItemDoc;
import com.example.AIoTLibTQB.document.Point2D;
import com.example.AIoTLibTQB.document.Room;
import com.example.AIoTLibTQB.document.RoomFurnitureLayout;
import com.example.AIoTLibTQB.document.RoomThresholdConfig;
import com.example.AIoTLibTQB.document.TelemetryDailyRecord;
import com.example.AIoTLibTQB.document.TelemetryRecord;
import com.example.AIoTLibTQB.dto.mqtt.TelemetryPayload;
import com.example.AIoTLibTQB.dto.request.DeviceAuthRequest;
import com.example.AIoTLibTQB.dto.request.DeviceRegistrationRequest;
import com.example.AIoTLibTQB.dto.request.RoomFurnitureUpdateRequest;
import com.example.AIoTLibTQB.dto.request.RoomThresholdUpdateRequest;
import com.example.AIoTLibTQB.dto.request.RoomUpdateRequest;
import com.example.AIoTLibTQB.dto.response.ApiResponse;
import com.example.AIoTLibTQB.dto.response.PublicRoomStatusResponse;
import com.example.AIoTLibTQB.dto.response.RoomFurnitureResponse;
import com.example.AIoTLibTQB.dto.response.TelemetryBucketResponse;
import com.example.AIoTLibTQB.dto.response.TelemetryResponse;
import com.example.AIoTLibTQB.dto.response.TelemetrySummaryResponse;
import com.example.AIoTLibTQB.enums.ErrorCode;
import com.example.AIoTLibTQB.enums.RoomType;
import com.example.AIoTLibTQB.exception.AppException;
import com.example.AIoTLibTQB.repository.DeviceRepository;
import com.example.AIoTLibTQB.repository.RoomFurnitureLayoutRepository;
import com.example.AIoTLibTQB.repository.RoomRepository;
import com.example.AIoTLibTQB.repository.TelemetryRepository;
import com.example.AIoTLibTQB.repository.UserRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.aggregation.Aggregation;
import org.springframework.data.mongodb.core.aggregation.AggregationResults;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.security.authentication.TestingAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class WaveCDomainAndTelemetryFixesTest {

    @BeforeEach
    void setUpAuth() {
        SecurityContextHolder.getContext().setAuthentication(
                new TestingAuthenticationToken("admin_wave_c", "n/a", "ADMIN", "VIEW_ALL_ZONES")
        );
    }

    @AfterEach
    void clearAuth() {
        SecurityContextHolder.clearContext();
    }

    @Test
    void roomService_updateFurnitureLayoutWithoutSensitiveAccess_preservesExistingSensorsAndHidesMeta() {
        RoomRepository roomRepo = mock(RoomRepository.class);
        DeviceRepository deviceRepo = mock(DeviceRepository.class);
        RoomFurnitureLayoutRepository layoutRepo = mock(RoomFurnitureLayoutRepository.class);
        RoomService roomService = new RoomService(roomRepo, deviceRepo, null, null, null, layoutRepo, null);

        Room room = Room.builder().id("r-101").code("TQB_101").name("Room 101").zoneId("ZONE_A").build();
        FurnitureItemDoc existingSensor = FurnitureItemDoc.builder()
                .id("sensor-1").typeId("IOT_NODE").x(0.5).y(0.5).widthM(0.4).depthM(0.4).rotationDeg(0.0).build();
        RoomFurnitureLayout existingLayout = RoomFurnitureLayout.builder()
                .id("layout-1").roomId("r-101").version(2L).items(List.of(existingSensor)).build();

        when(roomRepo.findById("r-101")).thenReturn(Optional.of(room));
        when(layoutRepo.findByRoomId("r-101")).thenReturn(Optional.of(existingLayout));
        when(layoutRepo.save(any(RoomFurnitureLayout.class))).thenAnswer(inv -> inv.getArgument(0));

        FurnitureItemDoc newDesk = FurnitureItemDoc.builder()
                .id("desk-1").typeId("DESK").x(0.3).y(0.3).widthM(1.2).depthM(0.6).rotationDeg(0.0).build();
        RoomFurnitureUpdateRequest req = RoomFurnitureUpdateRequest.builder()
                .expectedVersion(2L)
                .items(List.of(newDesk))
                .build();

        RoomFurnitureResponse resp = roomService.updateFurnitureLayout("r-101", req, "librarian", false);

        assertThat(existingLayout.getItems()).extracting(FurnitureItemDoc::getId)
                .containsExactlyInAnyOrder("desk-1", "sensor-1");
        assertThat(resp.getItems()).extracting(FurnitureItemDoc::getId).containsExactly("desk-1");
        assertThat(resp.getVersion()).isNull();
        assertThat(resp.getUpdatedAt()).isNull();
    }

    @Test
    void roomService_update_bookStorageDefaultsHidden_zoneChangeSyncsDevices_andPartialHumidityChecked() {
        RoomRepository roomRepo = mock(RoomRepository.class);
        DeviceRepository deviceRepo = mock(DeviceRepository.class);
        DeviceMetadataCache metaCache = mock(DeviceMetadataCache.class);
        RoomService roomService = new RoomService(roomRepo, deviceRepo, null, null, null, null, null);
        roomService.setDeviceMetadataCache(metaCache);

        Room room = Room.builder()
                .id("r-201")
                .code("TQB_201")
                .name("Room 201")
                .type(RoomType.STUDY_ROOM)
                .zoneId("ZONE_A")
                .publicVisible(true)
                .capacity(40)
                .description("Old desc")
                .build();
        Device device = Device.builder().id("d-1").hardwareId("ESP32_TQB_201").roomId("r-201").zoneId("ZONE_A").build();

        when(roomRepo.findById("r-201")).thenReturn(Optional.of(room));
        when(roomRepo.save(any(Room.class))).thenAnswer(inv -> inv.getArgument(0));
        when(deviceRepo.findByRoomId("r-201")).thenReturn(List.of(device));

        RoomUpdateRequest req = RoomUpdateRequest.builder()
                .type(RoomType.BOOK_STORAGE)
                .zoneId("ZONE_B")
                .clearCapacity(true)
                .description("")
                .build();

        var updated = roomService.update("r-201", req);

        assertThat(updated.getPublicVisible()).isFalse();
        assertThat(updated.getCapacity()).isNull();
        assertThat(updated.getDescription()).isNull();
        assertThat(device.getZoneId()).isEqualTo("ZONE_B");
        verify(deviceRepo).save(device);
        verify(metaCache).invalidate("ESP32_TQB_201");

        Room studyRoom = Room.builder().id("r-study").code("TQB_101").type(RoomType.STUDY_ROOM).zoneId("ZONE_A").build();
        when(roomRepo.findById("r-study")).thenReturn(Optional.of(studyRoom));

        RoomThresholdUpdateRequest badPartialHumidity = RoomThresholdUpdateRequest.builder()
                .humidityMin(80.0)
                .build();
        assertThatThrownBy(() -> roomService.updateThresholds("r-study", badPartialHumidity))
                .isInstanceOf(AppException.class)
                .extracting(e -> ((AppException) e).getErrorCode())
                .isEqualTo(ErrorCode.INVALID_PARAMETER);
    }

    @Test
    void furnitureGeometry_validatesObbBuildingBoundsDoorOverlapAndFoldbackPolygon() {
        FurnitureItemDoc edgeOverflow = FurnitureItemDoc.builder()
                .id("desk-edge").typeId("DESK").x(0.01).y(0.5).widthM(4.0).depthM(1.0).rotationDeg(0.0).build();
        assertThat(FurnitureGeometryValidator.isFurnitureInsideRoom(edgeOverflow, null)).isFalse();

        FurnitureItemDoc nanItem = FurnitureItemDoc.builder()
                .id("desk-nan").typeId("DESK").x(0.5).y(0.5).widthM(1.0).depthM(1.0).rotationDeg(Double.NaN).build();
        assertThat(FurnitureGeometryValidator.isFurnitureInsideRoom(nanItem, null)).isFalse();

        FurnitureItemDoc door = FurnitureItemDoc.builder()
                .id("door-1").typeId("DOOR").x(0.5).y(0.5).widthM(1.2).depthM(0.4).rotationDeg(0.0).build();
        FurnitureItemDoc desk = FurnitureItemDoc.builder()
                .id("desk-1").typeId("DESK").x(0.5).y(0.5).widthM(1.2).depthM(0.6).rotationDeg(0.0).build();
        assertThat(FurnitureGeometryValidator.doFurnitureItemsOverlap(desk, door)).isTrue();

        List<Point2D> foldback = List.of(
                new Point2D(0.1, 0.1),
                new Point2D(0.5, 0.1),
                new Point2D(0.3, 0.1),
                new Point2D(0.3, 0.5)
        );
        assertThat(FurnitureGeometryValidator.validateBoundaryPolygon(foldback)).isFalse();
    }

    @Test
    void comfortScoreService_handlesNonFiniteValuesAndPopulatesCoverage() {
        ComfortScoreService svc = new ComfortScoreService(mock(RoomRepository.class));
        TelemetrySanitizerService.SanitizedMetrics sanitized = TelemetrySanitizerService.SanitizedMetrics.builder()
                .environment(EnvironmentMetrics.builder().temperature(24.0).humidity(Double.NaN).co2(600.0).build())
                .acoustics(AcousticMetrics.builder().noiseAvg(40.0).build())
                .airQuality(AirQualityMetrics.builder().pm2_5(Double.POSITIVE_INFINITY).build())
                .build();
        ComfortScoreRecord score = svc.calculate(sanitized, RoomType.STUDY_ROOM);
        assertThat(score).isNotNull();
        assertThat(score.getOverall()).isNotNull();
        assertThat(Double.isFinite(score.getOverall())).isTrue();
        assertThat(score.getMetricCoverageCount()).isEqualTo(2);
        assertThat(score.getMetricCoverageRatio()).isEqualTo(0.5);
    }

    @Test
    void deviceService_enforcesAntiEnumerationRoomZoneConsistencyStatusAndLastSeen404() {
        DeviceRepository deviceRepo = mock(DeviceRepository.class);
        PasswordEncoder encoder = mock(PasswordEncoder.class);
        AuthenticationService authSvc = mock(AuthenticationService.class);
        UserRepository userRepo = mock(UserRepository.class);
        DiscoveredDeviceService discoveredSvc = mock(DiscoveredDeviceService.class);
        DeviceMetadataCache metaCache = mock(DeviceMetadataCache.class);
        AlertService alertSvc = mock(AlertService.class);
        RoomRepository roomRepo = mock(RoomRepository.class);

        DeviceService deviceService = new DeviceService(
                deviceRepo, encoder, authSvc, userRepo, discoveredSvc, metaCache, alertSvc, null, roomRepo
        );

        when(deviceRepo.findByHardwareId("UNKNOWN_HW")).thenReturn(Optional.empty());
        assertThatThrownBy(() -> deviceService.authenticateDevice(
                DeviceAuthRequest.builder().hardwareId("UNKNOWN_HW").apiKey("secret").build()))
                .isInstanceOf(AppException.class)
                .extracting(e -> ((AppException) e).getErrorCode())
                .isEqualTo(ErrorCode.INVALID_API_KEY);
        verify(encoder).matches(eq("secret"), anyString());

        when(deviceRepo.findById("missing-dev")).thenReturn(Optional.empty());
        assertThatThrownBy(() -> deviceService.updateLastSeen("missing-dev"))
                .isInstanceOf(AppException.class)
                .extracting(e -> ((AppException) e).getErrorCode())
                .isEqualTo(ErrorCode.DEVICE_NOT_EXISTED);

        assertThatThrownBy(() -> deviceService.getAll(PageRequest.of(0, 10), null, null, null, "bogus-status"))
                .isInstanceOf(AppException.class)
                .extracting(e -> ((AppException) e).getErrorCode())
                .isEqualTo(ErrorCode.INVALID_PARAMETER);

        Room zoneBRoom = Room.builder().id("room-b").zoneId("ZONE_B").build();
        when(deviceRepo.findByHardwareId("ESP32_TQB_MISMATCH")).thenReturn(Optional.empty());
        when(roomRepo.findById("room-b")).thenReturn(Optional.of(zoneBRoom));
        DeviceRegistrationRequest mismatchReq = DeviceRegistrationRequest.builder()
                .name("Node Mismatch")
                .hardwareId("ESP32_TQB_MISMATCH")
                .zoneId("ZONE_A")
                .roomId("room-b")
                .deviceType("ESP32_S3")
                .build();
        assertThatThrownBy(() -> deviceService.register(mismatchReq))
                .isInstanceOf(AppException.class)
                .extracting(e -> ((AppException) e).getErrorCode())
                .isEqualTo(ErrorCode.INVALID_PARAMETER);
        verify(deviceRepo, never()).save(any());
    }

    @Test
    void telemetrySanitizer_oobIncomingValueDoesNotForwardFill() {
        Instant t0 = Instant.parse("2026-12-10T10:00:00Z");
        TelemetrySanitizerService sanitizer = new TelemetrySanitizerService(Clock.fixed(t0, ZoneOffset.UTC));
        var validData = TelemetryPayload.TelemetryData.builder()
                .environment(TelemetryPayload.EnvironmentData.builder().temperature(24.5).humidity(50.0).build())
                .build();
        var validRes = sanitizer.sanitize("ESP32_TQB_S1", validData);
        assertThat(validRes.getEnvironment().getTemperature()).isEqualTo(24.5);

        var oobData = TelemetryPayload.TelemetryData.builder()
                .environment(TelemetryPayload.EnvironmentData.builder().temperature(125.0).humidity(50.0).build())
                .build();
        var oobRes = sanitizer.sanitize("ESP32_TQB_S1", oobData);
        assertThat(oobRes.isHasOutOfBoundsSensor()).isTrue();
        assertThat(oobRes.getEnvironment().getTemperature()).isNull();
    }

    @Test
    void latestTelemetryCache_warmUpSkipsOfflineDevices() {
        DeviceRepository deviceRepo = mock(DeviceRepository.class);
        MongoTemplate mongoTemplate = mock(MongoTemplate.class);
        LatestTelemetryCacheImpl cache = new LatestTelemetryCacheImpl(null, null, deviceRepo, null);
        cache.setMongoTemplate(mongoTemplate);

        Device offline = Device.builder().id("d-off").roomId("r-1").isActive(true).connectionState("OFFLINE").build();
        when(deviceRepo.findAll()).thenReturn(List.of(offline));

        cache.warmUpFromDatabase();

        verify(mongoTemplate, never()).aggregate(any(Aggregation.class), anyString(), eq(TelemetryRecord.class));
        assertThat(cache.getAllRoomLatest()).isEmpty();
    }

    @Test
    void telemetryService_truncationSliceAlignedBucketLimitAndRecentRollupGapBackfill() {
        TelemetryRepository telRepo = mock(TelemetryRepository.class);
        DeviceRepository deviceRepo = mock(DeviceRepository.class);
        UserRepository userRepo = mock(UserRepository.class);
        MongoTemplate mongoTemplate = mock(MongoTemplate.class);
        TelemetryService svc = new TelemetryService(telRepo, deviceRepo, userRepo, mongoTemplate, null);

        List<TelemetryRecord> probeList = new ArrayList<>();
        Instant base = Instant.parse("2026-12-10T10:00:00Z");
        for (int i = 0; i < TelemetryService.MAX_HISTORY_RECORDS + 1; i++) {
            probeList.add(TelemetryRecord.builder().id("rec-" + i).timestamp(base.minusSeconds(i)).build());
        }
        when(telRepo.findByMetadataRoomIdAndTimestampBetweenOrderByTimestampDesc(
                eq("r-1"), any(Instant.class), any(Instant.class), any(org.springframework.data.domain.Pageable.class)))
                .thenReturn(probeList);

        TelemetryService.HistorySlice slice = svc.getHistoryByRoomIdWithMeta(
                "r-1", base.minus(2, ChronoUnit.HOURS), base);
        assertThat(slice.truncated()).isTrue();
        assertThat(slice.records()).hasSize(TelemetryService.MAX_HISTORY_RECORDS);

        Instant s = Instant.parse("2026-12-01T00:01:00Z");
        Instant e = s.plus(15000, ChronoUnit.MINUTES);
        assertThatThrownBy(() -> svc.getBucketsByRoomId("r-1", "15m", s, e))
                .isInstanceOf(AppException.class)
                .extracting(ex -> ((AppException) ex).getErrorCode())
                .isEqualTo(ErrorCode.TOO_MANY_BUCKETS);

        Instant now = Instant.now().truncatedTo(ChronoUnit.DAYS);
        Instant recentStart = now.minus(10, ChronoUnit.DAYS);
        Instant recentEnd = now.minus(1, ChronoUnit.DAYS);
        TelemetryDailyRecord rollupDay = TelemetryDailyRecord.builder()
                .bucketTime(now.minus(5, ChronoUnit.DAYS))
                .tempAvg(24.0)
                .sampleCount(100L)
                .build();
        when(mongoTemplate.find(any(Query.class), eq(TelemetryDailyRecord.class))).thenReturn(List.of(rollupDay));
        when(mongoTemplate.aggregate(any(Aggregation.class), eq("telemetry_records"), eq(org.bson.Document.class)))
                .thenReturn(new AggregationResults<>(List.of(), new org.bson.Document()));

        TelemetryBucketResponse buckets = svc.getBucketsByRoomId("r-1", "1d", recentStart, recentEnd);
        assertThat(buckets.getDataPoints()).hasSize(1);
        verify(mongoTemplate, org.mockito.Mockito.atLeastOnce())
                .aggregate(any(Aggregation.class), eq("telemetry_records"), eq(org.bson.Document.class));
    }

    @Test
    void telemetryControllerAndPublicController_overviewCountsDbRoomsAndPublicFlagsStaleAndStripsMeta() {
        TelemetryService telemetryService = mock(TelemetryService.class);
        RoomRepository roomRepo = mock(RoomRepository.class);
        RoomFurnitureLayoutRepository layoutRepo = mock(RoomFurnitureLayoutRepository.class);
        LatestTelemetryCacheImpl cache = new LatestTelemetryCacheImpl();

        Room storage = Room.builder().id("r-store").code("TQB_401").name("Kho sách").type(RoomType.BOOK_STORAGE)
                .zoneId("ZONE_A").targetComfortScore(75.0)
                .thresholds(RoomThresholdConfig.builder().humidityMin(45.0).humidityMax(55.0).build())
                .build();
        Room silentRoom = Room.builder().id("r-silent").code("TQB_101").name("Phòng đọc").type(RoomType.STUDY_ROOM)
                .zoneId("ZONE_A").publicVisible(true).build();
        when(roomRepo.findAll()).thenReturn(List.of(storage, silentRoom));

        cache.putRoomTelemetry("r-store", TelemetryResponse.builder()
                .id("t-1")
                .timestamp(Instant.parse("2026-12-10T10:00:00Z"))
                .environment(EnvironmentMetrics.builder().temperature(22.0).humidity(72.0).build())
                .comfortScore(ComfortScoreRecord.builder().overall(55.0).grade("Bronze").build())
                .build());

        TelemetryController telCtrl = new TelemetryController(telemetryService);
        telCtrl.setLatestTelemetryCache(cache);
        telCtrl.setRoomRepository(roomRepo);

        ApiResponse<TelemetrySummaryResponse> summaryResp = telCtrl.getOverviewSummary();
        assertThat(summaryResp.getResult().getTotalRooms()).isEqualTo(2);
        assertThat(summaryResp.getResult().getAttentionRoom().getBottleneckReason()).contains("Humidity");

        Instant fixedNow = Instant.parse("2026-12-10T12:00:00Z");
        LatestTelemetryCache publicCache = mock(LatestTelemetryCache.class);
        when(publicCache.getRoomTelemetry("r-silent")).thenReturn(Optional.of(
                TelemetryResponse.builder()
                        .id("t-old")
                        .timestamp(fixedNow.minus(25, ChronoUnit.MINUTES))
                        .environment(EnvironmentMetrics.builder().temperature(24.0).humidity(50.0).build())
                        .build()
        ));
        PublicController pubCtrl = new PublicController(roomRepo, telemetryService, layoutRepo, publicCache);
        pubCtrl.setClock(Clock.fixed(fixedNow, ZoneOffset.UTC));

        ApiResponse<List<PublicRoomStatusResponse>> pubRooms = pubCtrl.getPublicRooms(null);
        assertThat(pubRooms.getResult()).hasSize(1);
        assertThat(pubRooms.getResult().get(0).getStale()).isTrue();
        assertThat(pubRooms.getResult().get(0).getStructuralColumns()).isNotEmpty();

        when(roomRepo.findById("r-silent")).thenReturn(Optional.of(silentRoom));
        when(layoutRepo.findByRoomId("r-silent")).thenReturn(Optional.of(
                RoomFurnitureLayout.builder()
                        .roomId("r-silent")
                        .version(5L)
                        .updatedAt(fixedNow)
                        .items(List.of(
                                FurnitureItemDoc.builder().id("d1").typeId("DESK").x(0.4).y(0.4).widthM(1.0).depthM(0.6).build(),
                                FurnitureItemDoc.builder().id("s1").typeId("IOT_NODE").x(0.5).y(0.5).widthM(0.4).depthM(0.4).build()
                        ))
                        .build()
        ));
        ApiResponse<RoomFurnitureResponse> pubFurniture = pubCtrl.getPublicRoomFurniture("r-silent");
        assertThat(pubFurniture.getResult().getVersion()).isNull();
        assertThat(pubFurniture.getResult().getUpdatedAt()).isNull();
        assertThat(pubFurniture.getResult().getItems()).extracting(FurnitureItemDoc::getId).containsExactly("d1");
    }

    @Test
    void tqb411ColumnsAndLibraryFurnitureLayoutPassGeometryValidator() throws Exception {
        List<Point2D> cols411 = TqbPresetColumnsRegistry.getColumnsForRoomCode("TQB_411");
        assertThat(cols411).hasSize(6);
        assertThat(TqbPresetColumnsRegistry.getColumnsForRoomCode("TQB_601")).hasSize(6);
        assertThat(TqbPresetColumnsRegistry.getColumnsForRoomCode("TQB_906")).hasSize(6);

        java.nio.file.Path layoutPath = java.nio.file.Path.of("tools/iot-simulator/config/tqb-411-furniture.json");
        com.fasterxml.jackson.databind.ObjectMapper mapper = new com.fasterxml.jackson.databind.ObjectMapper();
        com.fasterxml.jackson.databind.JsonNode root = mapper.readTree(layoutPath.toFile());
        List<FurnitureItemDoc> items = mapper.convertValue(
                root.get("items"),
                new com.fasterxml.jackson.core.type.TypeReference<List<FurnitureItemDoc>>() {}
        );
        assertThat(items).hasSize(61);

        List<Point2D> poly411 = List.of(
                new Point2D(0.301, 0.008),
                new Point2D(0.699, 0.008),
                new Point2D(0.699, 0.320),
                new Point2D(0.301, 0.320)
        );
        for (FurnitureItemDoc item : items) {
            assertThat(FurnitureGeometryValidator.isFurnitureInsideRoom(item, poly411))
                    .as("Item %s must lie inside TQB_411", item.getId())
                    .isTrue();
            assertThat(FurnitureGeometryValidator.doesFurnitureOverlapColumn(item, cols411))
                    .as("Item %s must not overlap columns", item.getId())
                    .isFalse();
        }
        for (int i = 0; i < items.size(); i++) {
            for (int j = i + 1; j < items.size(); j++) {
                assertThat(FurnitureGeometryValidator.doFurnitureItemsOverlap(items.get(i), items.get(j)))
                        .as("Items %s and %s must not overlap", items.get(i).getId(), items.get(j).getId())
                        .isFalse();
            }
        }
    }

    @Test
    void roomCaches_allowConcurrentColdCacheDbLookupsWithoutHoldingSyncLock() throws Exception {
        Room room411 = Room.builder()
                .id("room-411")
                .code("TQB_411")
                .name("Phòng Đọc 411")
                .type(RoomType.STUDY_ROOM)
                .publicVisible(true)
                .build();

        java.util.concurrent.CountDownLatch comfortLatch = new java.util.concurrent.CountDownLatch(2);
        RoomRepository comfortRepo = mock(RoomRepository.class);
        when(comfortRepo.findById("room-411")).thenAnswer(inv -> {
            comfortLatch.countDown();
            assertThat(comfortLatch.await(2, java.util.concurrent.TimeUnit.SECONDS)).isTrue();
            return Optional.of(room411);
        });
        ComfortScoreService comfortSvc = new ComfortScoreService(comfortRepo);
        try (var exec = java.util.concurrent.Executors.newVirtualThreadPerTaskExecutor()) {
            var f1 = exec.submit(() -> comfortSvc.resolveRoomType("room-411"));
            var f2 = exec.submit(() -> comfortSvc.resolveRoomType("room-411"));
            assertThat(f1.get(3, java.util.concurrent.TimeUnit.SECONDS)).isEqualTo(RoomType.STUDY_ROOM);
            assertThat(f2.get(3, java.util.concurrent.TimeUnit.SECONDS)).isEqualTo(RoomType.STUDY_ROOM);
        }

        java.util.concurrent.CountDownLatch ruleLatch = new java.util.concurrent.CountDownLatch(2);
        RoomRepository ruleRepo = mock(RoomRepository.class);
        when(ruleRepo.findById("room-411")).thenAnswer(inv -> {
            ruleLatch.countDown();
            assertThat(ruleLatch.await(2, java.util.concurrent.TimeUnit.SECONDS)).isTrue();
            return Optional.of(room411);
        });
        AlertRuleEngine ruleEngine = new AlertRuleEngine(
                mock(com.example.AIoTLibTQB.repository.AlertRepository.class),
                mock(RealtimePublisher.class),
                Clock.systemUTC(),
                ruleRepo,
                null,
                null,
                null
        );
        try (var exec = java.util.concurrent.Executors.newVirtualThreadPerTaskExecutor()) {
            var f1 = exec.submit(() -> ruleEngine.resolveRoomContext("room-411"));
            var f2 = exec.submit(() -> ruleEngine.resolveRoomContext("room-411"));
            assertThat(f1.get(3, java.util.concurrent.TimeUnit.SECONDS).roomType()).isEqualTo(RoomType.STUDY_ROOM);
            assertThat(f2.get(3, java.util.concurrent.TimeUnit.SECONDS).roomType()).isEqualTo(RoomType.STUDY_ROOM);
        }

        java.util.concurrent.CountDownLatch pubLatch = new java.util.concurrent.CountDownLatch(2);
        RoomRepository pubRepo = mock(RoomRepository.class);
        when(pubRepo.findById("room-411")).thenAnswer(inv -> {
            pubLatch.countDown();
            assertThat(pubLatch.await(2, java.util.concurrent.TimeUnit.SECONDS)).isTrue();
            return Optional.of(room411);
        });
        org.springframework.messaging.simp.SimpMessagingTemplate stomp =
                mock(org.springframework.messaging.simp.SimpMessagingTemplate.class);
        RealtimePublisherImpl publisher = new RealtimePublisherImpl(stomp, pubRepo);
        TelemetryResponse tel = TelemetryResponse.builder()
                .id("t-411")
                .timestamp(Instant.parse("2026-12-10T10:00:00Z"))
                .build();
        try (var exec = java.util.concurrent.Executors.newVirtualThreadPerTaskExecutor()) {
            var f1 = exec.submit(() -> publisher.publishRoomTelemetry("room-411", tel));
            var f2 = exec.submit(() -> publisher.publishRoomTelemetry("room-411", tel));
            f1.get(3, java.util.concurrent.TimeUnit.SECONDS);
            f2.get(3, java.util.concurrent.TimeUnit.SECONDS);
        }
        verify(stomp, org.mockito.Mockito.times(2))
                .convertAndSend(eq("/topic/public/rooms/room-411/telemetry"), any(Object.class));
    }
}
