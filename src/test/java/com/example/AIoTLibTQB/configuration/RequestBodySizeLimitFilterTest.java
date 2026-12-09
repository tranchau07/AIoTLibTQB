package com.example.AIoTLibTQB.configuration;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.FilterChain;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.nio.charset.StandardCharsets;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class RequestBodySizeLimitFilterTest {

    @Test
    @DisplayName("Từ chối HTTP 413 khi Content-Length vượt 1MB")
    void contentLengthExceedingLimit_returns413() throws Exception {
        RequestBodySizeLimitFilter filter = new RequestBodySizeLimitFilter(new ObjectMapper(), 1024);
        FilterChain chain = mock(FilterChain.class);

        MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/v1/rooms");
        req.setContent(new byte[2048]);
        MockHttpServletResponse res = new MockHttpServletResponse();

        filter.doFilterInternal(req, res, chain);

        assertThat(res.getStatus()).isEqualTo(413);
        assertThat(res.getContentAsString()).contains("4130");
        verify(chain, never()).doFilter(any(), any());
    }

    @Test
    @DisplayName("Từ chối HTTP 413 khi stream đọc vượt giới hạn mà không gửi Content-Length (chunked)")
    void chunkedStreamExceedingLimit_returns413() throws Exception {
        RequestBodySizeLimitFilter filter = new RequestBodySizeLimitFilter(new ObjectMapper(), 128);
        FilterChain chain = (request, response) -> {
            byte[] buf = new byte[256];
            while (request.getInputStream().read(buf) != -1) {
            }
        };

        MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/v1/rooms") {
            @Override
            public long getContentLengthLong() {
                return -1L;
            }
        };
        req.setContent("x".repeat(300).getBytes(StandardCharsets.UTF_8));
        MockHttpServletResponse res = new MockHttpServletResponse();

        filter.doFilterInternal(req, res, chain);

        assertThat(res.getStatus()).isEqualTo(413);
        assertThat(res.getContentAsString()).contains("4130");
    }

    @Test
    @DisplayName("Cho phép request nhỏ hơn giới hạn 1MB đi qua bình thường")
    void smallPayload_passesThrough() throws Exception {
        RequestBodySizeLimitFilter filter = new RequestBodySizeLimitFilter(new ObjectMapper(), 1024);
        FilterChain chain = mock(FilterChain.class);

        MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/v1/rooms");
        req.setContent("{\"name\":\"P101\"}".getBytes(StandardCharsets.UTF_8));
        MockHttpServletResponse res = new MockHttpServletResponse();

        filter.doFilterInternal(req, res, chain);

        assertThat(res.getStatus()).isEqualTo(200);
        verify(chain, times(1)).doFilter(any(), any());
    }
}
