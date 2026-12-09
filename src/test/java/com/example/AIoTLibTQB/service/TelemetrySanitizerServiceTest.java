package com.example.AIoTLibTQB.service;

import com.example.AIoTLibTQB.dto.mqtt.TelemetryPayload;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class TelemetrySanitizerServiceTest {

    TelemetrySanitizerService sanitizer;

    @BeforeEach
    void setUp() {
        sanitizer = new TelemetrySanitizerService();
    }

    @Test
    @DisplayName("sanitize() - Giữ nguyên các giá trị đo hợp lệ")
    void sanitize_validMetrics() {
        TelemetryPayload.TelemetryData data = TelemetryPayload.TelemetryData.builder()
                .acoustics(TelemetryPayload.AcousticsData.builder().noiseAvg(45.5).noisePeak(62.0).build())
                .airQuality(TelemetryPayload.AirQualityData.builder().pm1_0(8.5).pm2_5(15.2).pm4_0(20.0).pm10(25.0).build())
                .environment(TelemetryPayload.EnvironmentData.builder().temperature(24.5).humidity(55.0).lux(450.0).build())
                .build();

        TelemetrySanitizerService.SanitizedMetrics result = sanitizer.sanitize("device-1", data);

        assertThat(result.getAcoustics().getNoiseAvg()).isEqualTo(45.5);
        assertThat(result.getAirQuality().getPm2_5()).isEqualTo(15.2);
        assertThat(result.getEnvironment().getTemperature()).isEqualTo(24.5);
    }

    @Test
    @DisplayName("sanitize() - Lọc bỏ giá trị ngoại lai out-of-bounds")
    void sanitize_outOfBounds() {
        TelemetryPayload.TelemetryData data = TelemetryPayload.TelemetryData.builder()
                .acoustics(TelemetryPayload.AcousticsData.builder().noiseAvg(150.0).noisePeak(180.0).build())
                .environment(TelemetryPayload.EnvironmentData.builder().temperature(95.0).humidity(150.0).build())
                .build();

        TelemetrySanitizerService.SanitizedMetrics result = sanitizer.sanitize("device-1", data);

        assertThat(result.getAcoustics()).isNull();
        assertThat(result.getEnvironment()).isNull();
    }

    @Test
    @DisplayName("sanitize() - Áp dụng cơ chế Forward-Fill khi cảm biến bị null tạm thời trong 30s")
    void sanitize_forwardFill() {

        TelemetryPayload.TelemetryData data1 = TelemetryPayload.TelemetryData.builder()
                .environment(TelemetryPayload.EnvironmentData.builder().temperature(25.0).humidity(50.0).lux(400.0).build())
                .build();
        sanitizer.sanitize("device-1", data1);

        TelemetryPayload.TelemetryData data2 = TelemetryPayload.TelemetryData.builder()
                .environment(TelemetryPayload.EnvironmentData.builder().temperature(null).humidity(null).lux(500.0).build())
                .build();
        TelemetrySanitizerService.SanitizedMetrics result2 = sanitizer.sanitize("device-1", data2);

        assertThat(result2.getEnvironment().getTemperature()).isEqualTo(25.0);
        assertThat(result2.getEnvironment().getHumidity()).isEqualTo(50.0);
        assertThat(result2.getEnvironment().getLux()).isEqualTo(500.0);
    }

    @Test
    @DisplayName("sanitize() - Ngừng Forward-Fill và trả về null khi cảm biến chết quá 30s")
    void sanitize_forwardFill_expiresAfter30s() {

        TelemetryPayload.TelemetryData data1 = TelemetryPayload.TelemetryData.builder()
                .environment(TelemetryPayload.EnvironmentData.builder().temperature(25.0).humidity(50.0).lux(400.0).build())
                .build();
        sanitizer.sanitize("device-1", data1);

        sanitizer.putCacheEntry("device-1", "env.temperature",
                new TelemetrySanitizerService.TimestampedValue(25.0, java.time.Instant.now().minusSeconds(35)));

        TelemetryPayload.TelemetryData data2 = TelemetryPayload.TelemetryData.builder()
                .environment(TelemetryPayload.EnvironmentData.builder().temperature(null).humidity(52.0).lux(400.0).build())
                .build();
        TelemetrySanitizerService.SanitizedMetrics result2 = sanitizer.sanitize("device-1", data2);

        assertThat(result2.getEnvironment().getTemperature()).isNull();

        assertThat(result2.getEnvironment().getHumidity()).isEqualTo(52.0);
    }

    @Test
    @DisplayName("sanitize() - R2 Peak Acoustic: noisePeak TUYỆT ĐỐI KHÔNG được forward-fill khi null")
    void sanitize_noisePeak_notForwardFilledWhenNull() {

        TelemetryPayload.TelemetryData data1 = TelemetryPayload.TelemetryData.builder()
                .acoustics(TelemetryPayload.AcousticsData.builder().noiseAvg(45.0).noisePeak(85.0).build())
                .build();
        TelemetrySanitizerService.SanitizedMetrics result1 = sanitizer.sanitize("device-1", data1);
        assertThat(result1.getAcoustics().getNoiseAvg()).isEqualTo(45.0);
        assertThat(result1.getAcoustics().getNoisePeak()).isEqualTo(85.0);

        TelemetryPayload.TelemetryData data2 = TelemetryPayload.TelemetryData.builder()
                .acoustics(TelemetryPayload.AcousticsData.builder().noiseAvg(null).noisePeak(null).build())
                .environment(TelemetryPayload.EnvironmentData.builder().temperature(25.0).build())
                .build();
        TelemetrySanitizerService.SanitizedMetrics result2 = sanitizer.sanitize("device-1", data2);

        assertThat(result2.getAcoustics().getNoiseAvg()).isEqualTo(45.0);
        assertThat(result2.getAcoustics().getNoisePeak()).isNull();
    }

    @Test
    @DisplayName("Caffeine Cache - Kiểm tra bộ đệm giới hạn dung lượng và truy xuất key phẳng")
    void caffeineCache_boundedMemoryAndLookup() {
        TelemetryPayload.TelemetryData data = TelemetryPayload.TelemetryData.builder()
                .environment(TelemetryPayload.EnvironmentData.builder().temperature(26.0).build())
                .build();
        sanitizer.sanitize("test-node-101", data);

        TelemetrySanitizerService.TimestampedValue cached =
                sanitizer.getCacheEntry("test-node-101", "env.temperature");

        assertThat(cached).isNotNull();
        assertThat(cached.value()).isEqualTo(26.0);
        assertThat(sanitizer.fieldCache.estimatedSize()).isGreaterThanOrEqualTo(1);
    }

    @Test
    @DisplayName("sanitize() - Tự tính noiseAvg (cửa sổ trượt 30s) và noisePeak từ giá trị đo tức thời acoustics.noise")
    void sanitize_rawNoise_computesSlidingAverageAndPeak() {
        var mutableClock = new MutableClock(java.time.Instant.parse("2026-11-16T08:00:00Z"));
        var timedSanitizer = new TelemetrySanitizerService(mutableClock);

        var r1 = timedSanitizer.sanitize("dev-noise-1", noiseOnlyData(40.0));
        assertThat(r1.getAcoustics().getNoiseAvg()).isEqualTo(40.0);
        assertThat(r1.getAcoustics().getNoisePeak()).isEqualTo(40.0);

        mutableClock.advance(java.time.Duration.ofMillis(500));
        var r2 = timedSanitizer.sanitize("dev-noise-1", noiseOnlyData(42.0));
        assertThat(r2.getAcoustics().getNoiseAvg()).isEqualTo(41.0);
        assertThat(r2.getAcoustics().getNoisePeak()).isEqualTo(42.0);

        mutableClock.advance(java.time.Duration.ofMillis(500));
        var r3 = timedSanitizer.sanitize("dev-noise-1", noiseOnlyData(44.0));
        assertThat(r3.getAcoustics().getNoiseAvg()).isEqualTo(42.0);
        assertThat(r3.getAcoustics().getNoisePeak()).isEqualTo(44.0);

        mutableClock.advance(java.time.Duration.ofMillis(500));
        var r4 = timedSanitizer.sanitize("dev-noise-1", noiseOnlyData(86.0));
        assertThat(r4.getAcoustics().getNoiseAvg()).isEqualTo(53.0);
        assertThat(r4.getAcoustics().getNoisePeak()).isEqualTo(86.0);

        mutableClock.advance(java.time.Duration.ofSeconds(31));
        var r5 = timedSanitizer.sanitize("dev-noise-1", noiseOnlyData(45.0));
        assertThat(r5.getAcoustics().getNoiseAvg()).isEqualTo(45.0);
        assertThat(r5.getAcoustics().getNoisePeak()).isEqualTo(45.0);
    }

    @Test
    @DisplayName("sanitize() - Khi acoustics.noise bị null hoặc ngoài dải, giữ noiseAvg từ cửa sổ 30s và trả noisePeak=null")
    void sanitize_rawNoise_nullAndOutOfBoundsHandling() {
        var mutableClock = new MutableClock(java.time.Instant.parse("2026-11-16T08:00:00Z"));
        var timedSanitizer = new TelemetrySanitizerService(mutableClock);

        var rInvalidInitial = timedSanitizer.sanitize("dev-noise-2", noiseOnlyData(999.0));
        assertThat(rInvalidInitial.getAcoustics()).isNull();

        var rValid = timedSanitizer.sanitize("dev-noise-2", noiseOnlyData(50.0));
        assertThat(rValid.getAcoustics().getNoiseAvg()).isEqualTo(50.0);
        assertThat(rValid.getAcoustics().getNoisePeak()).isEqualTo(50.0);

        mutableClock.advance(java.time.Duration.ofSeconds(5));
        var rNull = timedSanitizer.sanitize("dev-noise-2", TelemetryPayload.TelemetryData.builder()
                .acoustics(TelemetryPayload.AcousticsData.builder().noise(null).build())
                .environment(TelemetryPayload.EnvironmentData.builder().temperature(25.0).build())
                .build());
        assertThat(rNull.getAcoustics().getNoiseAvg()).isEqualTo(50.0);
        assertThat(rNull.getAcoustics().getNoisePeak()).isNull();

        mutableClock.advance(java.time.Duration.ofSeconds(5));
        var rOutOfBounds = timedSanitizer.sanitize("dev-noise-2", TelemetryPayload.TelemetryData.builder()
                .acoustics(TelemetryPayload.AcousticsData.builder().noise(999.0).build())
                .environment(TelemetryPayload.EnvironmentData.builder().temperature(25.0).build())
                .build());
        assertThat(rOutOfBounds.getAcoustics().getNoiseAvg()).isEqualTo(50.0);
        assertThat(rOutOfBounds.getAcoustics().getNoisePeak()).isNull();

        mutableClock.advance(java.time.Duration.ofSeconds(31));
        var rExpired = timedSanitizer.sanitize("dev-noise-2", noiseOnlyData(null));
        assertThat(rExpired.getAcoustics()).isNull();
    }

    private static TelemetryPayload.TelemetryData noiseOnlyData(Double noise) {
        return TelemetryPayload.TelemetryData.builder()
                .acoustics(TelemetryPayload.AcousticsData.builder().noise(noise).build())
                .build();
    }

    private static final class MutableClock extends java.time.Clock {
        private java.time.Instant now;

        MutableClock(java.time.Instant initial) {
            this.now = initial;
        }

        void advance(java.time.Duration delta) {
            this.now = this.now.plus(delta);
        }

        @Override
        public java.time.ZoneId getZone() {
            return java.time.ZoneOffset.UTC;
        }

        @Override
        public java.time.Clock withZone(java.time.ZoneId zone) {
            return this;
        }

        @Override
        public java.time.Instant instant() {
            return now;
        }
    }

    @Test
    @DisplayName("Hạng mục 9: Ghi nhận đầy đủ hasOutOfBoundsSensor, malfunctioningSensors và allValidReadings trên các ca hợp lệ, hỏng cảm biến, trộn kênh & forward-fill rỗng")
    void sanitize_sensorHealthTrackingFlags() {
        var mutableClock = new MutableClock(java.time.Instant.parse("2026-11-17T09:00:00Z"));
        var timedSanitizer = new TelemetrySanitizerService(mutableClock);

        var validData = TelemetryPayload.TelemetryData.builder()
                .acoustics(TelemetryPayload.AcousticsData.builder().noise(46.0).build())
                .airQuality(TelemetryPayload.AirQualityData.builder().pm2_5(18.0).build())
                .environment(TelemetryPayload.EnvironmentData.builder().temperature(25.0).humidity(55.0).lux(350.0).build())
                .build();
        var validResult = timedSanitizer.sanitize("dev-health-1", validData);
        assertThat(validResult.isHasOutOfBoundsSensor()).isFalse();
        assertThat(validResult.isAllValidReadings()).isTrue();
        assertThat(validResult.getMalfunctioningSensors()).isEmpty();

        mutableClock.advance(java.time.Duration.ofSeconds(5));
        var brokenData = TelemetryPayload.TelemetryData.builder()
                .acoustics(TelemetryPayload.AcousticsData.builder().noise(150.0).build())
                .airQuality(TelemetryPayload.AirQualityData.builder().pm2_5(-10.0).build())
                .environment(TelemetryPayload.EnvironmentData.builder().temperature(-99.0).humidity(150.0).build())
                .build();
        var brokenResult = timedSanitizer.sanitize("dev-health-1", brokenData);
        assertThat(brokenResult.isHasOutOfBoundsSensor()).isTrue();
        assertThat(brokenResult.isAllValidReadings()).isFalse();
        assertThat(brokenResult.getMalfunctioningSensors())
                .containsExactlyInAnyOrder("acoustics.noise", "airQuality.pm2_5", "env.temperature", "env.humidity");

        mutableClock.advance(java.time.Duration.ofSeconds(5));
        var mixedData = TelemetryPayload.TelemetryData.builder()
                .acoustics(TelemetryPayload.AcousticsData.builder().noise(44.0).build())
                .environment(TelemetryPayload.EnvironmentData.builder().temperature(-40.0).humidity(52.0).build())
                .build();
        var mixedResult = timedSanitizer.sanitize("dev-health-1", mixedData);
        assertThat(mixedResult.isHasOutOfBoundsSensor()).isTrue();
        assertThat(mixedResult.isAllValidReadings()).isFalse();
        assertThat(mixedResult.getMalfunctioningSensors()).containsExactly("env.temperature");
        assertThat(mixedResult.getEnvironment().getHumidity()).isEqualTo(52.0);
        assertThat(mixedResult.getAcoustics().getNoiseAvg()).isNotNull();

        mutableClock.advance(java.time.Duration.ofSeconds(5));
        var emptyForwardFill = TelemetryPayload.TelemetryData.builder().build();
        var forwardFillOnlyResult = timedSanitizer.sanitize("dev-health-1", emptyForwardFill);
        assertThat(forwardFillOnlyResult.getEnvironment()).isNull();
        assertThat(forwardFillOnlyResult.getAcoustics()).isNull();
        assertThat(forwardFillOnlyResult.getAirQuality()).isNull();
        assertThat(forwardFillOnlyResult.isHasValidRawReading()).isFalse();
        assertThat(forwardFillOnlyResult.isHasOutOfBoundsSensor()).isFalse();
        assertThat(forwardFillOnlyResult.isAllValidReadings()).isFalse();
        assertThat(forwardFillOnlyResult.getMalfunctioningSensors()).isEmpty();

        var nullResult = timedSanitizer.sanitize("dev-health-1", null);
        assertThat(nullResult.isHasOutOfBoundsSensor()).isFalse();
        assertThat(nullResult.isAllValidReadings()).isFalse();
        assertThat(nullResult.getMalfunctioningSensors()).isEmpty();
    }

    @Test
    @DisplayName("sanitize() - Lưu giá trị CO2 hợp lệ và bỏ qua âm thầm ngoài dải [300, 5000] không kích hoạt SENSOR_MALFUNCTION")
    void sanitize_co2_validAndSilentWarmupOutOfBounds() {
        var validData = TelemetryPayload.TelemetryData.builder()
                .environment(TelemetryPayload.EnvironmentData.builder()
                        .temperature(25.0)
                        .humidity(55.0)
                        .lux(420.0)
                        .co2(580.0)
                        .build())
                .build();
        var validResult = sanitizer.sanitize("dev-co2-1", validData);
        assertThat(validResult.getEnvironment()).isNotNull();
        assertThat(validResult.getEnvironment().getCo2()).isEqualTo(580.0);
        assertThat(validResult.isHasOutOfBoundsSensor()).isFalse();
        assertThat(validResult.getMalfunctioningSensors()).isEmpty();

        var warmupData = TelemetryPayload.TelemetryData.builder()
                .environment(TelemetryPayload.EnvironmentData.builder()
                        .temperature(25.0)
                        .co2(0.0)
                        .build())
                .build();
        var warmupResult = sanitizer.sanitize("dev-co2-2", warmupData);
        assertThat(warmupResult.getEnvironment()).isNotNull();
        assertThat(warmupResult.getEnvironment().getCo2()).isNull();
        assertThat(warmupResult.isHasOutOfBoundsSensor()).isFalse();
        assertThat(warmupResult.getMalfunctioningSensors()).isEmpty();

        var overMaxData = TelemetryPayload.TelemetryData.builder()
                .environment(TelemetryPayload.EnvironmentData.builder()
                        .co2(6500.0)
                        .build())
                .build();
        var overMaxResult = sanitizer.sanitize("dev-co2-3", overMaxData);
        assertThat(overMaxResult.getEnvironment()).isNull();
        assertThat(overMaxResult.isHasOutOfBoundsSensor()).isFalse();
        assertThat(overMaxResult.getMalfunctioningSensors()).isEmpty();
    }

    @Test
    @DisplayName("sanitize(..., false) - Gói quá khứ không ghi đè fieldCache/noiseWindowCache và không forward-fill từ luồng Live")
    void sanitize_updateLiveCachesFalse_doesNotPolluteOrForwardFillLiveCaches() {
        var mutableClock = new MutableClock(java.time.Instant.parse("2026-12-07T08:00:00Z"));
        var timedSanitizer = new TelemetrySanitizerService(mutableClock);

        var liveData = TelemetryPayload.TelemetryData.builder()
                .acoustics(TelemetryPayload.AcousticsData.builder().noise(42.0).build())
                .environment(TelemetryPayload.EnvironmentData.builder().temperature(25.0).co2(540.0).build())
                .build();
        timedSanitizer.sanitize("dev-live-iso", liveData);

        mutableClock.advance(java.time.Duration.ofSeconds(2));
        var historicalData = TelemetryPayload.TelemetryData.builder()
                .acoustics(TelemetryPayload.AcousticsData.builder().noise(88.0).build())
                .environment(TelemetryPayload.EnvironmentData.builder().temperature(null).humidity(65.0).co2(980.0).build())
                .build();
        var historicalResult = timedSanitizer.sanitize("dev-live-iso", historicalData, false);

        assertThat(historicalResult.getEnvironment().getTemperature()).isNull();
        assertThat(historicalResult.getEnvironment().getHumidity()).isEqualTo(65.0);
        assertThat(historicalResult.getEnvironment().getCo2()).isEqualTo(980.0);
        assertThat(historicalResult.getAcoustics().getNoiseAvg()).isEqualTo(88.0);

        mutableClock.advance(java.time.Duration.ofSeconds(2));
        var nextLive = TelemetryPayload.TelemetryData.builder()
                .acoustics(TelemetryPayload.AcousticsData.builder().noise(44.0).build())
                .environment(TelemetryPayload.EnvironmentData.builder().temperature(null).humidity(null).build())
                .build();
        var nextLiveResult = timedSanitizer.sanitize("dev-live-iso", nextLive);

        assertThat(nextLiveResult.getEnvironment().getTemperature()).isEqualTo(25.0);
        assertThat(nextLiveResult.getEnvironment().getHumidity()).isNull();
        assertThat(nextLiveResult.getEnvironment().getCo2()).isEqualTo(540.0);
        assertThat(nextLiveResult.getAcoustics().getNoiseAvg()).isEqualTo(43.0);
    }

    @Test
    @DisplayName("sanitize() - Ưu tiên noise_avg/noise_peak trước acoustics.noise và giữ noisePeak >= noiseAvg")
    void sanitize_prefersEdgeNoiseAvgAndPeakOverSingleNoise() {
        var data = TelemetryPayload.TelemetryData.builder()
                .acoustics(TelemetryPayload.AcousticsData.builder()
                        .noise(41.0)
                        .noiseAvg(52.5)
                        .noisePeak(78.4)
                        .build())
                .build();

        var result = sanitizer.sanitize("dev-edge-1", data);

        assertThat(result.isHasValidRawReading()).isTrue();
        assertThat(result.getAcoustics()).isNotNull();
        assertThat(result.getAcoustics().getNoiseAvg()).isEqualTo(52.5);
        assertThat(result.getAcoustics().getNoisePeak()).isEqualTo(78.4);

        var invertedPeak = TelemetryPayload.TelemetryData.builder()
                .acoustics(TelemetryPayload.AcousticsData.builder()
                        .noiseAvg(60.0)
                        .noisePeak(55.0)
                        .build())
                .build();
        var normalized = sanitizer.sanitize("dev-edge-2", invertedPeak);
        assertThat(normalized.getAcoustics().getNoiseAvg()).isEqualTo(60.0);
        assertThat(normalized.getAcoustics().getNoisePeak()).isEqualTo(60.0);
    }

    @Test
    @DisplayName("sanitize() - Gói 100% OOB không forward-fill dữ liệu cũ nhưng vẫn giữ cờ malfunctioningSensors")
    void sanitize_allOutOfBounds_blocksForwardFillButPreservesFaults() {
        var mutableClock = new MutableClock(java.time.Instant.parse("2026-12-09T09:00:00Z"));
        var timedSanitizer = new TelemetrySanitizerService(mutableClock);

        timedSanitizer.sanitize("dev-oob-1", TelemetryPayload.TelemetryData.builder()
                .environment(TelemetryPayload.EnvironmentData.builder().temperature(24.0).humidity(50.0).build())
                .build());

        mutableClock.advance(java.time.Duration.ofSeconds(5));
        var allBroken = timedSanitizer.sanitize("dev-oob-1", TelemetryPayload.TelemetryData.builder()
                .environment(TelemetryPayload.EnvironmentData.builder().temperature(-99.0).humidity(150.0).build())
                .build());

        assertThat(allBroken.isHasValidRawReading()).isFalse();
        assertThat(allBroken.getEnvironment()).isNull();
        assertThat(allBroken.getAcoustics()).isNull();
        assertThat(allBroken.getAirQuality()).isNull();
        assertThat(allBroken.isHasOutOfBoundsSensor()).isTrue();
        assertThat(allBroken.getMalfunctioningSensors())
                .containsExactlyInAnyOrder("env.temperature", "env.humidity");
    }
}
