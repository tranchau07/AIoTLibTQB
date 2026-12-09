import { createRequire } from 'node:module';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { Client } = require(path.resolve('frontend/node_modules/@stomp/stompjs'));
const WebSocketImpl = require(path.resolve('frontend/node_modules/ws'));

if (typeof globalThis.WebSocket === 'undefined') {
  globalThis.WebSocket = WebSocketImpl;
}

const API_BASE = process.env.API_BASE || 'http://localhost:8080/api/v1';
const WS_URL = process.env.WS_URL || 'ws://localhost:8080/ws-aiot';
const DEMO_PW = `${crypto.randomBytes(12).toString('base64url')}!A1a`;

function assertLocalTarget() {
  const host = new URL(API_BASE).hostname;
  if (!['localhost', '127.0.0.1', '::1'].includes(host) && process.env.ALLOW_NON_LOCAL_QA !== 'true') {
    throw new Error(`Refusing to run STOMP QA script against non-local host '${host}' without ALLOW_NON_LOCAL_QA=true`);
  }
}

function readAdminPassword() {
  if (process.env.INITIAL_ADMIN_PASSWORD) {
    return process.env.INITIAL_ADMIN_PASSWORD;
  }
  const envPath = path.resolve('.env');
  if (fs.existsSync(envPath)) {
    for (const line of fs.readFileSync(envPath, 'utf-8').split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#') || !trimmed.includes('=')) continue;
      const idx = trimmed.indexOf('=');
      const key = trimmed.slice(0, idx).trim();
      const val = trimmed.slice(idx + 1).trim();
      if (key === 'INITIAL_ADMIN_PASSWORD' && val) return val;
    }
  }
  throw new Error('INITIAL_ADMIN_PASSWORD must be set in environment or .env');
}

async function api(method, urlPath, token, body) {
  const res = await fetch(`${API_BASE}${urlPath}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

async function login(username, password) {
  for (let i = 0; i < 16; i++) {
    const { status, json } = await api('POST', '/auth/login', null, { username, password });
    if (status === 200 && json?.result?.token) return json.result.token;
    if (status === 429) {
      await new Promise((r) => setTimeout(r, 8000));
      continue;
    }
    throw new Error(`Login failed for ${username}: status=${status} code=${json?.code}`);
  }
  throw new Error(`Login rate-limited for ${username}`);
}

function subscribeOnce(token, destination, expectAllow) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok, detail) => {
      if (settled) return;
      settled = true;
      try {
        void client.deactivate();
      } catch {
      }
      resolve({ ok, detail });
    };

    const client = new Client({
      brokerURL: WS_URL,
      reconnectDelay: 0,
      connectHeaders: { Authorization: `Bearer ${token}` },
      onConnect: () => {
        client.subscribe(destination, () => {}, { receipt: `rcpt-${Date.now()}` });
        setTimeout(() => {
          finish(expectAllow, expectAllow ? 'subscribed cleanly' : 'unexpectedly allowed without STOMP ERROR');
        }, 700);
      },
      onStompError: (frame) => {
        const msg = frame.headers?.message || 'STOMP ERROR';
        finish(!expectAllow, `broker error: ${msg}`);
      },
      onWebSocketError: () => {
        finish(false, 'websocket transport error');
      },
    });

    setTimeout(() => finish(false, 'timeout'), 5000);
    client.activate();
  });
}

async function main() {
  assertLocalTarget();
  const adminToken = await login('admin', readAdminPassword());
  const listRes = await api('GET', '/users?page=0&size=200', adminToken);
  const existing = (listRes.json?.result?.content || []).reduce((m, u) => {
    m[u.username] = u.id;
    return m;
  }, {});

  const tempUsers = [
    { username: 'qa_stomp_lib', role: 'LIBRARIAN', zones: [] },
    { username: 'qa_stomp_zm', role: 'ZONE_MANAGER', zones: ['ZONE_A'] },
  ];
  const createdIds = [];
  const results = [];

  try {
    for (const u of tempUsers) {
      if (existing[u.username]) {
        await api('DELETE', `/users/${existing[u.username]}`, adminToken);
      }
      const created = await api('POST', '/users', adminToken, {
        username: u.username,
        password: DEMO_PW,
        email: `${u.username}@example.invalid`,
        phone: '0900000002',
        roles: [u.role],
        assignedZones: u.zones,
      });
      if (created.status !== 200 && created.status !== 201) {
        throw new Error(`Failed creating ${u.username}: ${created.status}`);
      }
      createdIds.push(created.json.result.id);
    }

    const libToken = await login('qa_stomp_lib', DEMO_PW);
    const zmToken = await login('qa_stomp_zm', DEMO_PW);

    const checks = [
      ['LIBRARIAN /topic/alerts allowed', await subscribeOnce(libToken, '/topic/alerts', true)],
      ['ZONE_MANAGER /topic/alerts rejected', await subscribeOnce(zmToken, '/topic/alerts', false)],
      ['ZONE_MANAGER /topic/zones/ZONE_A/alerts allowed', await subscribeOnce(zmToken, '/topic/zones/ZONE_A/alerts', true)],
      ['ZONE_MANAGER /topic/zones/ZONE_B/alerts rejected', await subscribeOnce(zmToken, '/topic/zones/ZONE_B/alerts', false)],
    ];

    for (const [label, r] of checks) {
      results.push({ label, ...r });
      console.log(`[${r.ok ? 'PASS' : 'FAIL'}] ${label} :: ${r.detail}`);
    }
  } finally {
    for (const id of createdIds) {
      await api('DELETE', `/users/${id}`, adminToken);
    }
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`Summary: ${results.length - failed.length}/${results.length} STOMP checks passed`);
  if (failed.length > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
