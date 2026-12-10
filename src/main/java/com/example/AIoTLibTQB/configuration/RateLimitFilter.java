package com.example.AIoTLibTQB.configuration;

import com.example.AIoTLibTQB.dto.response.ApiResponse;
import com.example.AIoTLibTQB.enums.ErrorCode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import io.github.bucket4j.Bandwidth;
import io.github.bucket4j.Bucket;
import io.github.bucket4j.ConsumptionProbe;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.AccessLevel;
import lombok.experimental.FieldDefaults;
import lombok.experimental.NonFinal;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.security.web.util.matcher.IpAddressMatcher;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.regex.Pattern;

@Slf4j
@FieldDefaults(level = AccessLevel.PRIVATE, makeFinal = true)
public class RateLimitFilter extends OncePerRequestFilter {

    private static final Set<String> RATE_LIMITED_ENDPOINTS = Set.of(
            "/api/v1/auth/login",
            "/api/v1/auth/refresh",
            "/api/v1/auth/introspect",
            "/api/v1/auth/logout",
            "/api/v1/devices/authenticate",
            "/api/v1/users",
            "/api/v1/users/change-password"
    );

    private static final Pattern DEVICE_HEARTBEAT_PATTERN = Pattern.compile("^/api/v1/devices/[^/]+/heartbeat$");
    private static final Pattern TELEMETRY_BUCKETS_PATTERN = Pattern.compile("^/api/v1/telemetry/room/[^/]+/buckets$");

    @NonFinal
    List<String> trustedProxies;

    @NonFinal
    volatile List<String> cachedProxySource;

    @NonFinal
    volatile List<IpAddressMatcher> cachedProxyMatchers = List.of();

    Cache<String, Bucket> ipBuckets = Caffeine.newBuilder()
            .expireAfterAccess(Duration.ofMinutes(10))
            .maximumSize(10_000)
            .build();

    ObjectMapper objectMapper;

    public RateLimitFilter(ObjectMapper objectMapper) {
        this(objectMapper, new RateLimitProperties());
    }

    public RateLimitFilter(ObjectMapper objectMapper, RateLimitProperties rateLimitProperties) {
        this.objectMapper = objectMapper;
        this.trustedProxies = rateLimitProperties != null && rateLimitProperties.getTrustedProxies() != null
                ? new ArrayList<>(rateLimitProperties.getTrustedProxies())
                : new ArrayList<>();
    }

    private Bucket createNewBucket() {
        Bandwidth limit = Bandwidth.builder()
                .capacity(10)
                .refillGreedy(10, Duration.ofMinutes(1))
                .build();
        return Bucket.builder().addLimit(limit).build();
    }

    private Bucket createPublicApiBucket() {
        Bandwidth limit = Bandwidth.builder()
                .capacity(60)
                .refillGreedy(60, Duration.ofMinutes(1))
                .build();
        return Bucket.builder().addLimit(limit).build();
    }

    private Bucket createHeartbeatBucket() {
        Bandwidth limit = Bandwidth.builder()
                .capacity(30)
                .refillGreedy(30, Duration.ofMinutes(1))
                .build();
        return Bucket.builder().addLimit(limit).build();
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain filterChain)
            throws ServletException, IOException {

        String path = request.getServletPath();
        if (path != null) {
            int semicolon = path.indexOf(';');
            if (semicolon != -1) {
                path = path.substring(0, semicolon);
            }
            path = path.replaceAll("/+", "/");
            if (path.length() > 1 && path.endsWith("/")) {
                path = path.substring(0, path.length() - 1);
            }
        }

        String method = request.getMethod();
        boolean isAuthEndpoint = "POST".equalsIgnoreCase(method) &&
                path != null && RATE_LIMITED_ENDPOINTS.contains(path);
        boolean isHeartbeatEndpoint = "POST".equalsIgnoreCase(method) &&
                path != null && DEVICE_HEARTBEAT_PATTERN.matcher(path).matches();
        boolean isBucketsEndpoint = "GET".equalsIgnoreCase(method) &&
                path != null && TELEMETRY_BUCKETS_PATTERN.matcher(path).matches();
        boolean isPublicEndpoint = path != null &&
                (path.equals("/api/v1/public") || path.startsWith("/api/v1/public/"));
        boolean isWsEndpoint = path != null &&
                (path.equals("/ws-aiot") || path.startsWith("/ws-aiot/"));

        if (isAuthEndpoint || isHeartbeatEndpoint || isBucketsEndpoint || isPublicEndpoint || isWsEndpoint) {
            String clientIp = getClientIP(request);
            String bucketKey = isPublicEndpoint
                    ? clientIp + ":PUBLIC_API"
                    : (isWsEndpoint
                            ? clientIp + ":WS_HANDSHAKE"
                            : (isBucketsEndpoint ? clientIp + ":TELEMETRY_BUCKETS" : clientIp + ":" + path));
            Bucket bucket = ipBuckets.get(bucketKey, k -> {
                if (isPublicEndpoint || isWsEndpoint || isBucketsEndpoint) {
                    return createPublicApiBucket();
                }
                if (isHeartbeatEndpoint) {
                    return createHeartbeatBucket();
                }
                return createNewBucket();
            });

            ConsumptionProbe probe = bucket.tryConsumeAndReturnRemaining(1);
            if (!probe.isConsumed()) {
                long waitForRefillSeconds = Math.max(1L, (long) Math.ceil(probe.getNanosToWaitForRefill() / 1_000_000_000.0));

                log.warn("Rate limit exceeded (HTTP 429) for IP [{}] on path [{}] - Retry after {}s",
                        clientIp, path, waitForRefillSeconds);

                response.setStatus(HttpStatus.TOO_MANY_REQUESTS.value());
                response.setContentType(MediaType.APPLICATION_JSON_VALUE);
                response.setCharacterEncoding("UTF-8");
                response.setHeader("Retry-After", String.valueOf(waitForRefillSeconds));

                ApiResponse<Void> apiResponse = ApiResponse.<Void>builder()
                        .code(ErrorCode.TOO_MANY_REQUESTS.getCode())
                        .message(ErrorCode.TOO_MANY_REQUESTS.getMessage())
                        .build();

                response.getWriter().write(objectMapper.writeValueAsString(apiResponse));
                return;
            }
        }

        filterChain.doFilter(request, response);
    }

    private String getClientIP(HttpServletRequest request) {
        String remoteAddr = request.getRemoteAddr();
        String xf = request.getHeader("X-Forwarded-For");

        if (xf != null && !xf.isBlank() && isTrustedProxy(remoteAddr)) {
            String[] hops = xf.split(",");
            for (int i = hops.length - 1; i >= 0; i--) {
                String candidate = hops[i].trim();
                if (!candidate.isEmpty() && !isTrustedProxy(candidate)) {
                    return candidate;
                }
            }
            String firstHop = hops[0].trim();
            if (!firstHop.isEmpty()) {
                return firstHop;
            }
        }
        return remoteAddr != null ? remoteAddr : "unknown";
    }

    private boolean isTrustedProxy(String ip) {
        if (ip == null || ip.isBlank()) {
            return false;
        }
        String trimmedIp = ip.trim();
        if (trimmedIp.equals("127.0.0.1") || trimmedIp.equals("0:0:0:0:0:0:0:1") || trimmedIp.equals("::1")) {
            return true;
        }
        if (trustedProxies != null && !trustedProxies.isEmpty()) {
            List<IpAddressMatcher> matchers = resolveProxyMatchers(trustedProxies);
            for (IpAddressMatcher matcher : matchers) {
                try {
                    if (matcher.matches(trimmedIp)) {
                        return true;
                    }
                } catch (IllegalArgumentException e) {
                    log.debug("Ignoring invalid IP match for '{}': {}", trimmedIp, e.getMessage());
                }
            }
        }
        return false;
    }

    private List<IpAddressMatcher> resolveProxyMatchers(List<String> currentProxies) {
        if (cachedProxySource == currentProxies) {
            return cachedProxyMatchers;
        }
        List<IpAddressMatcher> rebuilt = new ArrayList<>();
        for (String pattern : currentProxies) {
            if (pattern == null || pattern.isBlank()) {
                continue;
            }
            String trimmedPattern = pattern.trim();
            try {
                rebuilt.add(new IpAddressMatcher(trimmedPattern));
            } catch (IllegalArgumentException e) {
                log.debug("Ignoring invalid trusted proxy pattern '{}': {}", trimmedPattern, e.getMessage());
            }
        }
        List<IpAddressMatcher> immutable = List.copyOf(rebuilt);
        cachedProxyMatchers = immutable;
        cachedProxySource = currentProxies;
        return immutable;
    }
}
