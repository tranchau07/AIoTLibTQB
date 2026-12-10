import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env, roomsConfig } from './config.js';
import { assertSafeTarget } from './safety.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CONFIG_DIR = path.resolve(__dirname, '../config');
const FETCH_TIMEOUT_MS = 10000;

function loadFurnitureItems(furnitureFile) {
  if (!furnitureFile) {
    return null;
  }
  const filePath = path.resolve(CONFIG_DIR, furnitureFile);
  if (!fs.existsSync(filePath)) {
    throw new Error(`Furniture config not found: ${furnitureFile}`);
  }
  const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
  return Array.isArray(raw?.items) ? raw.items : Array.isArray(raw) ? raw : [];
}

async function fetchWithTimeout(url, options = {}, timeoutMs = FETCH_TIMEOUT_MS) {
  return fetch(url, {
    ...options,
    signal: AbortSignal.timeout(timeoutMs)
  });
}

async function fetchAllPages(baseUrl, path, authHeaders) {
  const items = [];
  let page = 0;
  let totalPages = 1;

  while (page < totalPages && page < 50) {
    const res = await fetchWithTimeout(`${baseUrl}${path}?page=${page}&size=100`, {
      headers: authHeaders
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const body = await res.json();
    const content = body?.result?.content || [];
    items.push(...content);
    totalPages = typeof body?.result?.totalPages === 'number' ? body.result.totalPages : 1;
    page++;
  }

  return items;
}

export async function provisionInfrastructure(options = {}) {
  const baseUrl = options.apiBaseUrl || env.apiBaseUrl;
  const adminUser = options.adminUsername || env.adminUsername;
  const adminPass = options.adminPassword || env.adminPassword;
  const forceRemote = options.forceRemote ?? env.forceRemote;
  const createOnly = options.createOnly ?? (process.env.PROVISION_CREATE_ONLY === 'true' || process.argv.includes('--create-only'));
  const provisionStrict = options.provisionStrict ?? (process.env.PROVISION_STRICT === 'true' || process.argv.includes('--provision-strict'));
  const failures = [];

  assertSafeTarget(baseUrl, forceRemote, 'Backend REST API');

  console.log(`[PROVISION] Connecting to backend at ${baseUrl}...`);

  let token = null;
  try {
    const loginRes = await fetchWithTimeout(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: adminUser, password: adminPass })
    });

    if (!loginRes.ok) {
      throw new Error(`Admin login failed (HTTP ${loginRes.status})`);
    }

    const loginData = await loginRes.json();
    token = loginData?.result?.token;
    if (!token) {
      throw new Error('No JWT access token returned in login response');
    }
    console.log(`[PROVISION] [SUCCESS] Authenticated as admin user: "${adminUser}".`);
  } catch (err) {
    console.error(`[PROVISION] [FAILED] Authentication error: ${err.message}`);
    throw err;
  }

  const authHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`
  };

  const roomMap = new Map();
  try {
    const existingRooms = await fetchAllPages(baseUrl, '/api/v1/rooms', authHeaders);
    for (const r of existingRooms) {
      if (r.code) roomMap.set(r.code, r);
    }
    console.log(`[PROVISION] Found ${roomMap.size} existing room(s) in backend.`);
  } catch (err) {
    console.warn(`[PROVISION] Error querying rooms: ${err.message}`);
  }

  for (const r of roomsConfig.rooms) {
    if (roomMap.has(r.code)) {
      const existingRoom = roomMap.get(r.code);
      const existingPoly = Array.isArray(existingRoom.boundaryPolygon) ? existingRoom.boundaryPolygon : [];
      const targetPoly = Array.isArray(r.boundaryPolygon) ? r.boundaryPolygon : [];
      const polyChanged =
        targetPoly.length >= 3 &&
        (existingPoly.length !== targetPoly.length ||
          existingPoly.some(
            (pt, idx) =>
              Math.abs((pt?.x ?? 0) - (targetPoly[idx]?.x ?? 0)) > 1e-4 ||
              Math.abs((pt?.y ?? 0) - (targetPoly[idx]?.y ?? 0)) > 1e-4
          ));
      const metaChanged =
        existingRoom.floor !== r.floor ||
        existingRoom.name !== r.name ||
        existingRoom.type !== r.type ||
        existingRoom.capacity !== r.capacity ||
        (r.zoneId !== undefined && existingRoom.zoneId !== r.zoneId) ||
        (r.publicVisible !== undefined && existingRoom.publicVisible !== r.publicVisible);

      if (!createOnly && (polyChanged || metaChanged)) {
        try {
          const updatePayload = {
            name: r.name,
            floor: r.floor,
            capacity: r.capacity,
            description: r.description,
            targetComfortScore: r.targetComfortScore,
            type: r.type,
            zoneId: r.zoneId,
            publicVisible: r.publicVisible,
            boundaryPolygon: r.boundaryPolygon
          };
          if (Array.isArray(r.structuralColumns)) {
            updatePayload.structuralColumns = r.structuralColumns;
          }
          const updateRes = await fetchWithTimeout(`${baseUrl}/api/v1/rooms/${existingRoom.id}`, {
            method: 'PUT',
            headers: authHeaders,
            body: JSON.stringify(updatePayload)
          });
          if (updateRes.ok) {
            const updatedData = await updateRes.json();
            if (updatedData?.result) {
              roomMap.set(r.code, updatedData.result);
            }
            console.log(`[PROVISION] [UPDATED] Room [${r.code}] metadata & boundaryPolygon synchronized (floor=${r.floor}).`);
          } else {
            const errText = await updateRes.text();
            const msg = `Failed to update room [${r.code}]: HTTP ${updateRes.status} - ${errText}`;
            console.error(`[PROVISION] ${msg}`);
            failures.push(msg);
          }
        } catch (err) {
          const msg = `Could not update room [${r.code}]: ${err.message}`;
          console.warn(`[PROVISION] ${msg}`);
          failures.push(msg);
        }
      } else {
        console.log(`[PROVISION] Room [${r.code}] "${r.name}" already up-to-date (id: ${existingRoom.id}).`);
      }
      continue;
    }

    try {
      const payload = {
        code: r.code,
        name: r.name,
        floor: r.floor,
        capacity: r.capacity,
        description: r.description,
        targetComfortScore: r.targetComfortScore,
        type: r.type,
        zoneId: r.zoneId,
        publicVisible: r.publicVisible,
        boundaryPolygon: r.boundaryPolygon || null
      };
      if (Array.isArray(r.structuralColumns)) {
        payload.structuralColumns = r.structuralColumns;
      }

      const createRes = await fetchWithTimeout(`${baseUrl}/api/v1/rooms`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify(payload)
      });

      if (!createRes.ok) {
        const errText = await createRes.text();
        const msg = `Failed to create room [${r.code}]: HTTP ${createRes.status} - ${errText}`;
        console.error(`[PROVISION] ${msg}`);
        failures.push(msg);
        continue;
      }

      const created = await createRes.json();
      const createdRoom = created?.result;
      roomMap.set(r.code, createdRoom);
      console.log(`[PROVISION] [CREATED] Room [${r.code}] "${r.name}" created successfully (id: ${createdRoom?.id}).`);
    } catch (err) {
      const msg = `Error creating room [${r.code}]: ${err.message}`;
      console.error(`[PROVISION] ${msg}`);
      failures.push(msg);
    }
  }

  for (const r of roomsConfig.rooms) {
    if (!r.furnitureFile) {
      continue;
    }
    const targetRoom = roomMap.get(r.code);
    if (!targetRoom?.id) {
      continue;
    }
    try {
      const desiredItems = loadFurnitureItems(r.furnitureFile);
      if (!desiredItems || desiredItems.length === 0) {
        continue;
      }
      const getRes = await fetchWithTimeout(`${baseUrl}/api/v1/rooms/${targetRoom.id}/furniture`, {
        headers: authHeaders
      });
      if (!getRes.ok) {
        const errText = await getRes.text();
        const msg = `Failed to read furniture for room [${r.code}]: HTTP ${getRes.status} - ${errText}`;
        console.error(`[PROVISION] ${msg}`);
        failures.push(msg);
        continue;
      }
      const currentBody = await getRes.json();
      const currentItems = Array.isArray(currentBody?.result?.items) ? currentBody.result.items : [];
      const currentVersion = typeof currentBody?.result?.version === 'number' ? currentBody.result.version : 0;

      if (createOnly && currentItems.length > 0) {
        console.log(`[PROVISION] Furniture for room [${r.code}] already populated (${currentItems.length} item(s), v${currentVersion}).`);
        continue;
      }

      const putRes = await fetchWithTimeout(`${baseUrl}/api/v1/rooms/${targetRoom.id}/furniture`, {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({
          expectedVersion: currentVersion,
          items: desiredItems,
          changeNote: `Seed standard library furniture layout (${desiredItems.length} items)`
        })
      });
      if (!putRes.ok) {
        const errText = await putRes.text();
        const msg = `Failed to provision furniture for room [${r.code}]: HTTP ${putRes.status} - ${errText}`;
        console.error(`[PROVISION] ${msg}`);
        failures.push(msg);
        continue;
      }
      console.log(`[PROVISION] [FURNITURE] Room [${r.code}] seeded with ${desiredItems.length} standard library item(s).`);
    } catch (err) {
      const msg = `Error provisioning furniture for room [${r.code}]: ${err.message}`;
      console.error(`[PROVISION] ${msg}`);
      failures.push(msg);
    }
  }

  const deviceMap = new Map();
  try {
    const existingDevices = await fetchAllPages(baseUrl, '/api/v1/devices', authHeaders);
    for (const d of existingDevices) {
      if (d.hardwareId) deviceMap.set(d.hardwareId, d);
    }
    console.log(`[PROVISION] Found ${deviceMap.size} existing device(s) in backend.`);
  } catch (err) {
    console.warn(`[PROVISION] Error querying devices: ${err.message}`);
  }

  for (const d of roomsConfig.devices) {
    const targetRoom = roomMap.get(d.roomCode);
    const targetRoomId = targetRoom?.id || null;

    if (deviceMap.has(d.hardwareId)) {
      const existing = deviceMap.get(d.hardwareId);
      console.log(`[PROVISION] Device [${d.hardwareId}] "${d.name}" already registered (id: ${existing.id}).`);

      const expectedDeviceType = d.deviceType || existing.deviceType || 'SENSOR_NODE';
      const expectedFirmware = d.firmwareVersion || existing.firmwareVersion || '1.3.0';
      const needsUpdate =
        (targetRoomId && existing.roomId !== targetRoomId) ||
        existing.posX !== d.posX ||
        existing.posY !== d.posY ||
        existing.location !== d.location ||
        existing.name !== d.name ||
        existing.zoneId !== d.zoneId ||
        existing.deviceType !== expectedDeviceType ||
        existing.firmwareVersion !== expectedFirmware;

      if (!createOnly && needsUpdate) {
        try {
          const updatePayload = {
            name: d.name,
            zoneId: d.zoneId,
            roomId: targetRoomId || existing.roomId,
            posX: d.posX,
            posY: d.posY,
            deviceType: expectedDeviceType,
            location: d.location,
            firmwareVersion: expectedFirmware
          };
          const updateRes = await fetchWithTimeout(`${baseUrl}/api/v1/devices/${existing.id}`, {
            method: 'PUT',
            headers: authHeaders,
            body: JSON.stringify(updatePayload)
          });
          if (updateRes.ok) {
            console.log(`[PROVISION] [UPDATED] Device [${d.hardwareId}] updated with room [${d.roomCode}], pos (${d.posX}, ${d.posY}), loc "${d.location}".`);
          } else {
            const errText = await updateRes.text();
            const msg = `Failed to update device [${d.hardwareId}]: HTTP ${updateRes.status} - ${errText}`;
            console.error(`[PROVISION] ${msg}`);
            failures.push(msg);
          }
        } catch (updateErr) {
          const msg = `Could not update device [${d.hardwareId}]: ${updateErr.message}`;
          console.warn(`[PROVISION] ${msg}`);
          failures.push(msg);
        }
      }
      continue;
    }

    try {
      const regPayload = {
        name: d.name,
        hardwareId: d.hardwareId,
        zoneId: d.zoneId,
        roomId: targetRoomId,
        posX: d.posX,
        posY: d.posY,
        deviceType: d.deviceType || 'SENSOR_NODE',
        location: d.location,
        firmwareVersion: d.firmwareVersion || '1.3.0'
      };

      const regRes = await fetchWithTimeout(`${baseUrl}/api/v1/devices/register`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify(regPayload)
      });

      if (!regRes.ok) {
        const errText = await regRes.text();
        const msg = `Failed to register device [${d.hardwareId}]: HTTP ${regRes.status} - ${errText}`;
        console.error(`[PROVISION] ${msg}`);
        failures.push(msg);
        continue;
      }

      const registered = await regRes.json();
      const devInfo = registered?.result;
      deviceMap.set(d.hardwareId, devInfo);
      console.log(`[PROVISION] [REGISTERED] Device [${d.hardwareId}] "${d.name}" registered successfully (id: ${devInfo?.id}).`);
    } catch (err) {
      const msg = `Error registering device [${d.hardwareId}]: ${err.message}`;
      console.error(`[PROVISION] ${msg}`);
      failures.push(msg);
    }
  }

  if (provisionStrict && failures.length > 0) {
    throw new Error(`Strict provisioning failed with ${failures.length} error(s): ${failures[0]}`);
  }

  console.log(`[PROVISION] [COMPLETE] Provisioning finished. Configured rooms: ${roomMap.size}, devices: ${deviceMap.size}.`);
  return { roomMap, deviceMap, failures };
}

if (process.argv[1] && process.argv[1].endsWith('provision.js')) {
  provisionInfrastructure()
    .then(() => {
      process.exitCode = 0;
    })
    .catch((err) => {
      console.error('[PROVISION] Fatal error:', err);
      process.exitCode = 1;
    });
}
