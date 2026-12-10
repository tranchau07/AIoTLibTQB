import { createRequire } from 'node:module';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../..');
const require = createRequire(import.meta.url);
const { Client } = require(path.resolve(REPO_ROOT, 'frontend/node_modules/@stomp/stompjs'));

if (typeof globalThis.WebSocket === 'undefined') {
  const WebSocketImpl = require(path.resolve(REPO_ROOT, 'frontend/node_modules/ws'));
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

function stripQuotes(raw) {
  const val = raw.trim();
  if (val.length >= 2 && ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'")))) {
    return val.slice(1, -1);
  }
  return val;
}

function readAdminPassword() {
  if (process.env.INITIAL_ADMIN_PASSWORD) {
    return process.env.INITIAL_ADMIN_PASSWORD;
  }
  const envPath = path.resolve(REPO_ROOT, '.env');
  if (fs.existsSync(envPath)) {
    for (const line of fs.readFileSync(envPath, 'utf-8').split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#') || !trimmed.includes('=')) continue;
      const idx = trimmed.indexOf('=');
      const key = trimmed.slice(0, idx).trim();
      const val = stripQuotes(trimmed.slice(idx + 1));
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

function subscribeOnce(token, destination, expectAllow, extraHeaders = {}) {
  return new Promise((resolve) => {
    let settled = false;
    let fallbackTimer = null;
    const finish = (ok, detail) => {
      if (settled) return;
      settled = true;
      if (fallbackTimer) clearTimeout(fallbackTimer);
      try {
        void client.deactivate();
      } catch {
      }
      resolve({ ok, detail });
    };

    const receiptId = `rcpt-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
    const client = new Client({
      brokerURL: WS_URL,
      reconnectDelay: 0,
      connectHeaders: token ? { Authorization: `Bearer ${token}`, ...extraHeaders } : { ...extraHeaders },
      onConnect: () => {
        client.watchForReceipt(receiptId, () => {
          finish(expectAllow, expectAllow ? 'receipt confirmed' : 'unexpectedly confirmed receipt');
        });
        client.subscribe(destination, () => {}, { receipt: receiptId });
        fallbackTimer = setTimeout(() => {
          finish(expectAllow, expectAllow ? 'subscribed cleanly (no error frame)' : 'unexpectedly allowed without STOMP ERROR');
        }, 900);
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

function publishBlockedCheck(token, destination) {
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
      connectHeaders: token ? { Authorization: `Bearer ${token}` } : {},
      onConnect: () => {
        client.publish({
          destination,
          body: JSON.stringify({ spoof: true }),
          headers: { receipt: `send-${Date.now()}` },
        });
        setTimeout(() => {
          finish(false, 'SEND to broker topic was not rejected');
        }, 900);
      },
      onStompError: (frame) => {
        finish(true, `broker rejected SEND: ${frame.headers?.message || 'STOMP ERROR'}`);
      },
      onWebSocketClose: () => {
        finish(true, 'connection closed after forbidden SEND');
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

  const devsRes = await api('GET', '/devices?page=0&size=200', adminToken);
  const devices = devsRes.json?.result?.content || [];
  let zoneADev = devices.find((d) => d.zoneId === 'ZONE_A' && d.roomId);
  let zoneBDev = devices.find((d) => d.zoneId === 'ZONE_B' && d.roomId);

  const roomsRes = await api('GET', '/rooms?page=0&size=200', adminToken);
  const allRooms = roomsRes.json?.result?.content || [];
  let publicRoom = allRooms.find((r) => r.type !== 'BOOK_STORAGE' && r.publicVisible !== false);
  let privateStorageRoom = allRooms.find((r) => r.type === 'BOOK_STORAGE' || r.publicVisible === false);

  const tempUsers = [
    { username: 'qa_stomp_lib', role: 'LIBRARIAN', zones: [] },
    { username: 'qa_stomp_zm', role: 'ZONE_MANAGER', zones: ['ZONE_A'] },
  ];
  const createdIds = [];
  const createdDeviceIds = [];
  const createdRoomIds = [];
  const results = [];

  try {
    if (!zoneADev) {
      const rA = await api('POST', '/rooms', adminToken, {
        code: `QA_STOMP_ZA_${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
        name: 'QA STOMP Zone A Fixture',
        floor: 4,
        capacity: 30,
        type: 'STUDY_ROOM',
        zoneId: 'ZONE_A',
        publicVisible: true,
      });
      if (rA.json?.result?.id) {
        createdRoomIds.push(rA.json.result.id);
        zoneADev = { roomId: rA.json.result.id, zoneId: 'ZONE_A' };
        if (!publicRoom) publicRoom = rA.json.result;
      }
    }
    if (!zoneBDev) {
      const rB = await api('POST', '/rooms', adminToken, {
        code: `QA_STOMP_ZB_${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
        name: 'QA STOMP Zone B Fixture',
        floor: 5,
        capacity: 30,
        type: 'STUDY_ROOM',
        zoneId: 'ZONE_B',
        publicVisible: true,
      });
      if (rB.json?.result?.id) {
        createdRoomIds.push(rB.json.result.id);
        zoneBDev = { roomId: rB.json.result.id, zoneId: 'ZONE_B' };
      }
    }
    if (!privateStorageRoom) {
      const rS = await api('POST', '/rooms', adminToken, {
        code: `QA_STOMP_STO_${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
        name: 'QA STOMP Book Storage Fixture',
        floor: 1,
        capacity: 15,
        type: 'BOOK_STORAGE',
        zoneId: 'ZONE_C',
        publicVisible: false,
      });
      if (rS.json?.result?.id) {
        createdRoomIds.push(rS.json.result.id);
        privateStorageRoom = rS.json.result;
      }
    }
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
      ['ANONYMOUS without X-Public-Kiosk rejected', await subscribeOnce(null, '/topic/alerts', false)],
      ['PUBLIC kiosk /topic/alerts rejected', await subscribeOnce(null, '/topic/alerts', false, { 'X-Public-Kiosk': 'true' })],
      ['CLIENT SEND /topic/alerts blocked', await publishBlockedCheck(libToken, '/topic/alerts')],
    ];

    if (publicRoom) {
      checks.push([
        `PUBLIC kiosk /topic/public/rooms/${publicRoom.code}/telemetry allowed`,
        await subscribeOnce(null, `/topic/public/rooms/${publicRoom.id}/telemetry`, true, { 'X-Public-Kiosk': 'true' }),
      ]);
    }
    if (privateStorageRoom) {
      checks.push([
        `PUBLIC kiosk /topic/public/rooms/${privateStorageRoom.code} (BOOK_STORAGE) rejected`,
        await subscribeOnce(null, `/topic/public/rooms/${privateStorageRoom.id}/telemetry`, false, { 'X-Public-Kiosk': 'true' }),
      ]);
    }

    if (zoneADev && zoneBDev) {
      checks.push([
        'ZONE_MANAGER /topic/rooms/{zoneA}/telemetry allowed',
        await subscribeOnce(zmToken, `/topic/rooms/${zoneADev.roomId}/telemetry`, true),
      ]);
      checks.push([
        'ZONE_MANAGER /topic/rooms/{zoneB}/telemetry rejected',
        await subscribeOnce(zmToken, `/topic/rooms/${zoneBDev.roomId}/telemetry`, false),
      ]);
    }

    const qaHwId = `QA_STOMP_DEV_${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const regDev = await api('POST', '/devices/register', adminToken, {
      hardwareId: qaHwId,
      name: 'QA STOMP Temp Device',
      zoneId: 'ZONE_A',
      roomId: zoneADev?.roomId || null,
      deviceType: 'SENSOR_NODE',
    });
    if ((regDev.status === 200 || regDev.status === 201) && regDev.json?.result?.id) {
      createdDeviceIds.push(regDev.json.result.id);
      const authDev = await api('POST', '/devices/authenticate', null, {
        hardwareId: qaHwId,
        apiKey: regDev.json.result.rawApiKey,
      });
      const devToken = authDev.json?.result?.token;
      if (devToken) {
        checks.push([
          'DEVICE token /topic/alerts rejected',
          await subscribeOnce(devToken, '/topic/alerts', false),
        ]);
      }
    }

    for (const [label, r] of checks) {
      results.push({ label, ...r });
      console.log(`[${r.ok ? 'PASS' : 'FAIL'}] ${label} :: ${r.detail}`);
    }
  } finally {
    for (const id of createdDeviceIds) {
      await api('DELETE', `/devices/${id}`, adminToken);
    }
    for (const id of createdRoomIds) {
      await api('DELETE', `/rooms/${id}`, adminToken);
    }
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
