package com.example.AIoTLibTQB.configuration;

import jakarta.servlet.FilterChain;
import org.junit.jupiter.api.Test;
import org.slf4j.MDC;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;

class TraceIdFilterTest {

    @Test
    void doFilterInternal_propagatesValidRequestIdAndCleansMdc() throws Exception {
        TraceIdFilter filter = new TraceIdFilter();
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/v1/rooms");
        request.addHeader(TraceIdFilter.REQUEST_ID_HEADER, "req-abc_123.45");
        MockHttpServletResponse response = new MockHttpServletResponse();
        AtomicReference<String> observedMdc = new AtomicReference<>();

        FilterChain chain = (req, res) -> observedMdc.set(MDC.get(TraceIdFilter.TRACE_ID_MDC_KEY));
        filter.doFilter(request, response, chain);

        assertThat(observedMdc.get()).isEqualTo("req-abc_123.45");
        assertThat(response.getHeader(TraceIdFilter.REQUEST_ID_HEADER)).isEqualTo("req-abc_123.45");
        assertThat(MDC.get(TraceIdFilter.TRACE_ID_MDC_KEY)).isNull();
    }

    @Test
    void doFilterInternal_generatesTraceIdWhenHeaderMissingOrUnsafe() throws Exception {
        TraceIdFilter filter = new TraceIdFilter();
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/v1/rooms");
        request.addHeader(TraceIdFilter.REQUEST_ID_HEADER, "bad\r\nid!");
        MockHttpServletResponse response = new MockHttpServletResponse();
        AtomicReference<String> observedMdc = new AtomicReference<>();

        FilterChain chain = (req, res) -> observedMdc.set(MDC.get(TraceIdFilter.TRACE_ID_MDC_KEY));
        filter.doFilter(request, response, chain);

        assertThat(observedMdc.get()).isNotBlank().hasSize(12);
        assertThat(response.getHeader(TraceIdFilter.REQUEST_ID_HEADER)).isEqualTo(observedMdc.get());
        assertThat(MDC.get(TraceIdFilter.TRACE_ID_MDC_KEY)).isNull();
    }
}
