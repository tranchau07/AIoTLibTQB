package com.example.AIoTLibTQB.configuration;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.FilterChain;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;

class RateLimitFilterTest {

    private RateLimitFilter rateLimitFilter;

    @BeforeEach
    void setUp() {
        rateLimitFilter = new RateLimitFilter(new ObjectMapper());
    }

    @Test
    @DisplayName("Gửi 10 request login trong 1 phút → đều thành công đi qua filter")
    void login_tenRequests_allSucceed() throws Exception {
        FilterChain filterChain = mock(FilterChain.class);

        for (int i = 0; i < 10; i++) {
            MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/v1/auth/login");
            request.setServletPath("/api/v1/auth/login");
            request.setRemoteAddr("192.168.1.50");
            MockHttpServletResponse response = new MockHttpServletResponse();

            rateLimitFilter.doFilterInternal(request, response, filterChain);

            assertThat(response.getStatus()).isEqualTo(200);
        }

        verify(filterChain, times(10)).doFilter(any(), any());
    }

    @Test
    @DisplayName("Request thứ 11 vào /api/v1/auth/login → bị chặn với HTTP 429 Too Many Requests")
    void login_eleventhRequest_blockedWith429() throws Exception {
        FilterChain filterChain = mock(FilterChain.class);

        for (int i = 0; i < 10; i++) {
            MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/v1/auth/login");
            request.setServletPath("/api/v1/auth/login");
            request.setRemoteAddr("10.0.0.99");
            MockHttpServletResponse response = new MockHttpServletResponse();

            rateLimitFilter.doFilterInternal(request, response, filterChain);
        }

        MockHttpServletRequest request11 = new MockHttpServletRequest("POST", "/api/v1/auth/login");
        request11.setServletPath("/api/v1/auth/login");
        request11.setRemoteAddr("10.0.0.99");
        MockHttpServletResponse response11 = new MockHttpServletResponse();

        rateLimitFilter.doFilterInternal(request11, response11, filterChain);

        assertThat(response11.getStatus()).isEqualTo(429);
        assertThat(response11.getHeader("Retry-After")).isNotNull();
        assertThat(response11.getContentAsString()).contains("4029");

        verify(filterChain, times(10)).doFilter(any(), any());
    }

    @Test
    @DisplayName("Endpoint login có dấu gạch chéo cuối (/api/v1/auth/login/) vẫn bị áp dụng rate limit")
    void login_withTrailingSlash_isRateLimited() throws Exception {
        FilterChain filterChain = mock(FilterChain.class);

        for (int i = 0; i < 10; i++) {
            MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/v1/auth/login/");
            request.setServletPath("/api/v1/auth/login/");
            request.setRemoteAddr("10.0.0.88");
            MockHttpServletResponse response = new MockHttpServletResponse();

            rateLimitFilter.doFilterInternal(request, response, filterChain);
        }

        MockHttpServletRequest request11 = new MockHttpServletRequest("POST", "/api/v1/auth/login/");
        request11.setServletPath("/api/v1/auth/login/");
        request11.setRemoteAddr("10.0.0.88");
        MockHttpServletResponse response11 = new MockHttpServletResponse();

        rateLimitFilter.doFilterInternal(request11, response11, filterChain);

        assertThat(response11.getStatus()).isEqualTo(429);
        verify(filterChain, times(10)).doFilter(any(), any());
    }

    @Test
    @DisplayName("Hai địa chỉ IP khác nhau có xô hạn ngạch độc lập")
    void login_differentIps_haveSeparateBuckets() throws Exception {
        FilterChain filterChain = mock(FilterChain.class);

        for (int i = 0; i < 10; i++) {
            MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/v1/auth/login");
            request.setServletPath("/api/v1/auth/login");
            request.setRemoteAddr("192.168.1.101");
            MockHttpServletResponse response = new MockHttpServletResponse();
            rateLimitFilter.doFilterInternal(request, response, filterChain);
        }

        MockHttpServletRequest requestIp2 = new MockHttpServletRequest("POST", "/api/v1/auth/login");
        requestIp2.setServletPath("/api/v1/auth/login");
        requestIp2.setRemoteAddr("192.168.1.102");
        MockHttpServletResponse responseIp2 = new MockHttpServletResponse();

        rateLimitFilter.doFilterInternal(requestIp2, responseIp2, filterChain);

        assertThat(responseIp2.getStatus()).isEqualTo(200);
        verify(filterChain, times(11)).doFilter(any(), any());
    }

    @Test
    @DisplayName("Không tin cậy header X-Forwarded-For nếu IP gửi trực tiếp là public untrusted")
    void login_untrustedProxy_ignoresXForwardedFor() throws Exception {
        FilterChain filterChain = mock(FilterChain.class);

        for (int i = 0; i < 10; i++) {
            MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/v1/auth/login");
            request.setServletPath("/api/v1/auth/login");
            request.setRemoteAddr("203.0.113.5");
            request.addHeader("X-Forwarded-For", "1.2.3." + i);
            MockHttpServletResponse response = new MockHttpServletResponse();

            rateLimitFilter.doFilterInternal(request, response, filterChain);
        }

        MockHttpServletRequest request11 = new MockHttpServletRequest("POST", "/api/v1/auth/login");
        request11.setServletPath("/api/v1/auth/login");
        request11.setRemoteAddr("203.0.113.5");
        request11.addHeader("X-Forwarded-For", "9.9.9.9");
        MockHttpServletResponse response11 = new MockHttpServletResponse();

        rateLimitFilter.doFilterInternal(request11, response11, filterChain);

        assertThat(response11.getStatus()).isEqualTo(429);
    }

    @Test
    @DisplayName("Endpoint khác (GET /api/v1/users) không bị áp rate limit")
    void otherEndpoints_notRateLimited() throws Exception {
        FilterChain filterChain = mock(FilterChain.class);

        for (int i = 0; i < 15; i++) {
            MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/v1/users");
            request.setServletPath("/api/v1/users");
            request.setRemoteAddr("192.168.1.50");
            MockHttpServletResponse response = new MockHttpServletResponse();

            rateLimitFilter.doFilterInternal(request, response, filterChain);

            assertThat(response.getStatus()).isEqualTo(200);
        }

        verify(filterChain, times(15)).doFilter(any(), any());
    }

    @Test
    @DisplayName("Endpoint công khai (/api/v1/public/rooms) giới hạn 60 req/phút/IP: request thứ 61 bị chặn HTTP 429")
    void publicApi_sixtyRequestsSucceed_sixtyFirstBlockedWith429() throws Exception {
        FilterChain filterChain = mock(FilterChain.class);

        for (int i = 0; i < 60; i++) {
            MockHttpServletRequest req = new MockHttpServletRequest("GET", "/api/v1/public/rooms");
            req.setServletPath("/api/v1/public/rooms");
            req.setRemoteAddr("192.168.1.200");
            MockHttpServletResponse res = new MockHttpServletResponse();
            rateLimitFilter.doFilterInternal(req, res, filterChain);
            assertThat(res.getStatus()).isEqualTo(200);
        }

        MockHttpServletRequest req61 = new MockHttpServletRequest("GET", "/api/v1/public/rooms");
        req61.setServletPath("/api/v1/public/rooms");
        req61.setRemoteAddr("192.168.1.200");
        MockHttpServletResponse res61 = new MockHttpServletResponse();
        rateLimitFilter.doFilterInternal(req61, res61, filterChain);

        assertThat(res61.getStatus()).isEqualTo(429);
        assertThat(res61.getContentAsString()).contains("4029");
    }

    @Test
    @DisplayName("Trusted proxy CIDR (172.28.0.0/24) đọc hop cuối từ phải sang trái để chống giả mạo X-Forwarded-For")
    void login_trustedCidrProxy_usesRightmostUntrustedXffHop() throws Exception {
        ReflectionTestUtils.setField(rateLimitFilter, "trustedProxies", List.of("172.28.0.0/24"));
        FilterChain filterChain = mock(FilterChain.class);

        for (int i = 0; i < 10; i++) {
            MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/v1/auth/login");
            request.setServletPath("/api/v1/auth/login");
            request.setRemoteAddr("172.28.0.10");
            request.addHeader("X-Forwarded-For", "spoofed-" + i + ", 198.51.100.42");
            MockHttpServletResponse response = new MockHttpServletResponse();
            rateLimitFilter.doFilterInternal(request, response, filterChain);
            assertThat(response.getStatus()).isEqualTo(200);
        }

        MockHttpServletRequest request11 = new MockHttpServletRequest("POST", "/api/v1/auth/login");
        request11.setServletPath("/api/v1/auth/login");
        request11.setRemoteAddr("172.28.0.10");
        request11.addHeader("X-Forwarded-For", "spoofed-new, 198.51.100.42");
        MockHttpServletResponse response11 = new MockHttpServletResponse();

        rateLimitFilter.doFilterInternal(request11, response11, filterChain);
        assertThat(response11.getStatus()).isEqualTo(429);
    }

    @Test
    @DisplayName("RateLimitProperties binds trustedProxies and separates client buckets behind Caddy 172.28.0.10")
    void login_rateLimitPropertiesConstructor_trustsConfiguredCidr() throws Exception {
        RateLimitProperties properties = new RateLimitProperties();
        properties.setTrustedProxies(List.of("172.28.0.10/32"));
        RateLimitFilter configuredFilter = new RateLimitFilter(new ObjectMapper(), properties);
        FilterChain filterChain = mock(FilterChain.class);

        for (int i = 0; i < 10; i++) {
            MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/v1/auth/login");
            req.setServletPath("/api/v1/auth/login");
            req.setRemoteAddr("172.28.0.10");
            req.addHeader("X-Forwarded-For", "198.51.100.10");
            MockHttpServletResponse res = new MockHttpServletResponse();
            configuredFilter.doFilterInternal(req, res, filterChain);
            assertThat(res.getStatus()).isEqualTo(200);
        }

        MockHttpServletRequest blocked = new MockHttpServletRequest("POST", "/api/v1/auth/login");
        blocked.setServletPath("/api/v1/auth/login");
        blocked.setRemoteAddr("172.28.0.10");
        blocked.addHeader("X-Forwarded-For", "198.51.100.10");
        MockHttpServletResponse blockedRes = new MockHttpServletResponse();
        configuredFilter.doFilterInternal(blocked, blockedRes, filterChain);
        assertThat(blockedRes.getStatus()).isEqualTo(429);

        MockHttpServletRequest otherUser = new MockHttpServletRequest("POST", "/api/v1/auth/login");
        otherUser.setServletPath("/api/v1/auth/login");
        otherUser.setRemoteAddr("172.28.0.10");
        otherUser.addHeader("X-Forwarded-For", "198.51.100.11");
        MockHttpServletResponse otherRes = new MockHttpServletResponse();
        configuredFilter.doFilterInternal(otherUser, otherRes, filterChain);
        assertThat(otherRes.getStatus()).isEqualTo(200);
    }

    @Test
    @DisplayName("Endpoint POST /api/v1/devices/{id}/heartbeat giới hạn 30 req/phút: request thứ 31 bị chặn HTTP 429")
    void heartbeatEndpoint_thirtyRequestsSucceed_thirtyFirstBlockedWith429() throws Exception {
        FilterChain filterChain = mock(FilterChain.class);

        for (int i = 0; i < 30; i++) {
            MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/v1/devices/dev-001/heartbeat");
            req.setServletPath("/api/v1/devices/dev-001/heartbeat");
            req.setRemoteAddr("10.10.0.5");
            MockHttpServletResponse res = new MockHttpServletResponse();
            rateLimitFilter.doFilterInternal(req, res, filterChain);
            assertThat(res.getStatus()).isEqualTo(200);
        }

        MockHttpServletRequest req31 = new MockHttpServletRequest("POST", "/api/v1/devices/dev-001/heartbeat");
        req31.setServletPath("/api/v1/devices/dev-001/heartbeat");
        req31.setRemoteAddr("10.10.0.5");
        MockHttpServletResponse res31 = new MockHttpServletResponse();
        rateLimitFilter.doFilterInternal(req31, res31, filterChain);

        assertThat(res31.getStatus()).isEqualTo(429);
        verify(filterChain, times(30)).doFilter(any(), any());
    }
}
