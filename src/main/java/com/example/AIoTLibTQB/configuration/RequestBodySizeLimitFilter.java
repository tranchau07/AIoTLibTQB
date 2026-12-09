package com.example.AIoTLibTQB.configuration;

import com.example.AIoTLibTQB.dto.response.ApiResponse;
import com.example.AIoTLibTQB.enums.ErrorCode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ReadListener;
import jakarta.servlet.ServletException;
import jakarta.servlet.ServletInputStream;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;
import jakarta.servlet.http.HttpServletResponse;
import lombok.AccessLevel;
import lombok.experimental.FieldDefaults;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;

@Slf4j
@FieldDefaults(level = AccessLevel.PRIVATE, makeFinal = true)
public class RequestBodySizeLimitFilter extends OncePerRequestFilter {

    public static final long DEFAULT_MAX_BYTES = 1024L * 1024L;

    ObjectMapper objectMapper;
    long maxBytes;

    public RequestBodySizeLimitFilter(ObjectMapper objectMapper) {
        this(objectMapper, DEFAULT_MAX_BYTES);
    }

    public RequestBodySizeLimitFilter(ObjectMapper objectMapper, long maxBytes) {
        this.objectMapper = objectMapper;
        this.maxBytes = maxBytes > 0 ? maxBytes : DEFAULT_MAX_BYTES;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain filterChain)
            throws ServletException, IOException {
        long contentLength = request.getContentLengthLong();
        if (contentLength > maxBytes) {
            writePayloadTooLarge(response);
            return;
        }

        LimitedSizeRequestWrapper wrapped = new LimitedSizeRequestWrapper(request, maxBytes);
        try {
            filterChain.doFilter(wrapped, response);
        } catch (PayloadTooLargeException ex) {
            if (!response.isCommitted()) {
                writePayloadTooLarge(response);
            }
        } catch (ServletException ex) {
            if (isPayloadTooLargeCause(ex) && !response.isCommitted()) {
                writePayloadTooLarge(response);
            } else {
                throw ex;
            }
        }
    }

    private boolean isPayloadTooLargeCause(Throwable t) {
        Throwable cursor = t;
        while (cursor != null) {
            if (cursor instanceof PayloadTooLargeException) {
                return true;
            }
            cursor = cursor.getCause();
        }
        return false;
    }

    private void writePayloadTooLarge(HttpServletResponse response) throws IOException {
        log.warn("Rejected HTTP request exceeding max body limit of {} bytes", maxBytes);
        response.setStatus(HttpStatus.PAYLOAD_TOO_LARGE.value());
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        response.setCharacterEncoding(StandardCharsets.UTF_8.name());
        ApiResponse<Void> api = ApiResponse.<Void>builder()
                .code(ErrorCode.PAYLOAD_TOO_LARGE.getCode())
                .message(ErrorCode.PAYLOAD_TOO_LARGE.getMessage())
                .build();
        response.getWriter().write(objectMapper.writeValueAsString(api));
    }

    static final class PayloadTooLargeException extends RuntimeException {
        PayloadTooLargeException() {
            super("Request payload exceeds maximum allowed size");
        }
    }

    static final class LimitedSizeRequestWrapper extends HttpServletRequestWrapper {
        private final long maxBytes;

        LimitedSizeRequestWrapper(HttpServletRequest request, long maxBytes) {
            super(request);
            this.maxBytes = maxBytes;
        }

        @Override
        public ServletInputStream getInputStream() throws IOException {
            return new LimitedServletInputStream(super.getInputStream(), maxBytes);
        }

        @Override
        public BufferedReader getReader() throws IOException {
            String encoding = getCharacterEncoding() != null ? getCharacterEncoding() : StandardCharsets.UTF_8.name();
            return new BufferedReader(new InputStreamReader(getInputStream(), encoding));
        }
    }

    static final class LimitedServletInputStream extends ServletInputStream {
        private final ServletInputStream delegate;
        private final long maxBytes;
        private long bytesRead = 0L;

        LimitedServletInputStream(ServletInputStream delegate, long maxBytes) {
            this.delegate = delegate;
            this.maxBytes = maxBytes;
        }

        private void countBytes(int n) {
            if (n > 0) {
                bytesRead += n;
                if (bytesRead > maxBytes) {
                    throw new PayloadTooLargeException();
                }
            }
        }

        @Override
        public int read() throws IOException {
            int data = delegate.read();
            if (data != -1) {
                countBytes(1);
            }
            return data;
        }

        @Override
        public int read(byte[] b, int off, int len) throws IOException {
            int n = delegate.read(b, off, len);
            countBytes(n);
            return n;
        }

        @Override
        public boolean isFinished() {
            return delegate.isFinished();
        }

        @Override
        public boolean isReady() {
            return delegate.isReady();
        }

        @Override
        public void setReadListener(ReadListener readListener) {
            delegate.setReadListener(readListener);
        }
    }
}
