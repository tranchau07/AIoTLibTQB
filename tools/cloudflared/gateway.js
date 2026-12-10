const http = require('http');
const net = require('net');

const GATEWAY_PORT = Number(process.env.GATEWAY_PORT || 4000);
const FRONTEND_PORT = Number(process.env.FRONTEND_PORT || 3000);
const BACKEND_PORT = Number(process.env.BACKEND_PORT || 8080);
const UPSTREAM_TIMEOUT_MS = Number(process.env.GATEWAY_UPSTREAM_TIMEOUT_MS || 30000);
const TRUST_CF_HEADERS = process.env.TRUST_CF_HEADERS === 'true';

function isBackendRoute(url) {
  return (
    typeof url === 'string' &&
    (url.startsWith('/api/') || url.startsWith('/ws-'))
  );
}

function resolveClientIp(req) {
  const remoteIp = req.socket.remoteAddress || '127.0.0.1';
  if (TRUST_CF_HEADERS) {
    const rawCfIp = req.headers['cf-connecting-ip'];
    const candidate = typeof rawCfIp === 'string' ? rawCfIp.trim() : '';
    if (candidate && net.isIP(candidate) !== 0) {
      return candidate;
    }
  }
  const existingXff = req.headers['x-forwarded-for'];
  if (typeof existingXff === 'string' && existingXff.trim()) {
    return `${existingXff.trim()}, ${remoteIp}`;
  }
  return remoteIp;
}

function resolveClientProto(req) {
  if (TRUST_CF_HEADERS) {
    const rawProto = req.headers['x-forwarded-proto'];
    if (typeof rawProto === 'string' && (rawProto === 'https' || rawProto === 'http')) {
      return rawProto;
    }
  }
  return 'http';
}

const server = http.createServer((req, res) => {
  const targetPort = isBackendRoute(req.url) ? BACKEND_PORT : FRONTEND_PORT;
  const clientIp = resolveClientIp(req);
  const clientProto = resolveClientProto(req);
  const originalHost = req.headers.host || `127.0.0.1:${GATEWAY_PORT}`;

  const options = {
    hostname: '127.0.0.1',
    port: targetPort,
    path: req.url,
    method: req.method,
    timeout: UPSTREAM_TIMEOUT_MS,
    headers: {
      ...req.headers,
      host: `127.0.0.1:${targetPort}`,
      'x-forwarded-for': clientIp,
      'x-forwarded-proto': clientProto,
      'x-forwarded-host': originalHost,
    },
  };

  const proxyReq = http.request(options, (proxyRes) => {
    if (!res.headersSent) {
      res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
    }
    proxyRes.pipe(res, { end: true });
  });

  proxyReq.setTimeout(UPSTREAM_TIMEOUT_MS, () => {
    proxyReq.destroy(new Error(`Upstream request timed out after ${UPSTREAM_TIMEOUT_MS}ms`));
  });

  proxyReq.on('error', (err) => {
    if (res.writableEnded) {
      return;
    }
    if (!res.headersSent) {
      res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          code: 9999,
          message: `Gateway failed to reach port ${targetPort}: ${err.message}`,
        })
      );
    } else {
      res.destroy();
    }
  });

  req.on('aborted', () => {
    proxyReq.destroy();
  });

  res.on('close', () => {
    if (!res.writableEnded) {
      proxyReq.destroy();
    }
  });

  req.pipe(proxyReq, { end: true });
});

server.on('upgrade', (req, clientSocket, head) => {
  const targetPort = isBackendRoute(req.url) ? BACKEND_PORT : FRONTEND_PORT;
  const clientIp = resolveClientIp(req);
  const clientProto = resolveClientProto(req);
  const originalHost = req.headers.host || `127.0.0.1:${GATEWAY_PORT}`;
  let upstreamConnected = false;

  const targetSocket = net.connect(targetPort, '127.0.0.1', () => {
    upstreamConnected = true;
    const filteredHeaders = [];
    for (let i = 0; i < req.rawHeaders.length; i += 2) {
      const key = req.rawHeaders[i];
      const lower = key.toLowerCase();
      let val = req.rawHeaders[i + 1];
      if (lower === 'x-forwarded-for' || lower === 'x-forwarded-proto' || lower === 'x-forwarded-host') {
        continue;
      }
      if (lower === 'host') {
        val = `127.0.0.1:${targetPort}`;
      }
      filteredHeaders.push(`${key}: ${val}`);
    }
    filteredHeaders.push(`X-Forwarded-For: ${clientIp}`);
    filteredHeaders.push(`X-Forwarded-Proto: ${clientProto}`);
    filteredHeaders.push(`X-Forwarded-Host: ${originalHost}`);

    const rawRequest = `${req.method} ${req.url} HTTP/${req.httpVersion}\r\n${filteredHeaders.join('\r\n')}\r\n\r\n`;
    targetSocket.write(rawRequest);
    if (head && head.length > 0) {
      targetSocket.write(head);
    }
    clientSocket.pipe(targetSocket);
    targetSocket.pipe(clientSocket);
  });

  targetSocket.setTimeout(UPSTREAM_TIMEOUT_MS);
  targetSocket.on('timeout', () => {
    targetSocket.destroy(new Error('Upstream WebSocket upgrade timed out'));
  });

  targetSocket.on('error', () => {
    if (!upstreamConnected && !clientSocket.destroyed && clientSocket.writable) {
      clientSocket.write('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    }
    clientSocket.destroy();
  });

  clientSocket.on('error', () => {
    targetSocket.destroy();
  });
});

server.listen(GATEWAY_PORT, '127.0.0.1', () => {
  console.log(`[AIoT Gateway] Listening on http://127.0.0.1:${GATEWAY_PORT} (trustCfHeaders=${TRUST_CF_HEADERS})`);
  console.log(`[AIoT Gateway] -> Frontend: http://127.0.0.1:${FRONTEND_PORT}`);
  console.log(`[AIoT Gateway] -> Backend:  http://127.0.0.1:${BACKEND_PORT}`);
});
