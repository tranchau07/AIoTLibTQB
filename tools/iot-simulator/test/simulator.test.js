import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { roomsConfig } from '../src/config.js';
import { assertSafeTarget } from '../src/safety.js';
import { buildStatusPayload, generateDeviceTelemetry } from '../src/signalModel.js';
import { SCENARIOS, generateBadPayloadSample, getScenarioModifiers } from '../src/scenarios.js';
import { parseCliArgs, IoTCircuitSimulator, normalizeBrokerUrl } from '../src/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

test('[SIM-01] bin/cli.js --help executes runCli() exactly once without double execution', () => {
  const cliPath = path.resolve(__dirname, '..', 'bin', 'cli.js');
  const output = execFileSync(process.execPath, [cliPath, '--help'], { encoding: 'utf-8' });
  const usageMatches = output.match(/Usage:\s+iot-sim \[options\]/g) || [];
  assert.equal(usageMatches.length, 1, 'Expected Usage block to be printed exactly once');
});

test('[SIM-02] parseCliArgs preserves environment variable defaults and supports --ca-cert', () => {
  const customEnv = {
    defaultScenario: 'noise-spike',
    simSpeed: 4,
    simIntervalMs: 1200,
    forceRemote: true,
    mqttBrokerUrl: 'mqtt://mosquitto:1883',
    mqttTlsCaCertPath: '/certs/mqtt/ca.crt'
  };

  const parsed = parseCliArgs([], customEnv);
  assert.equal(parsed.scenario, 'noise-spike');
  assert.equal(parsed.speed, 4);
  assert.equal(parsed.intervalMs, 1200);
  assert.equal(parsed.forceRemote, true);
  assert.equal(parsed.brokerUrl, 'mqtt://mosquitto:1883');
  assert.equal(parsed.tlsCaCertPath, '/certs/mqtt/ca.crt');

  const withCa = parseCliArgs(['--ca-cert', '/tmp/custom-ca.crt'], customEnv);
  assert.equal(withCa.tlsCaCertPath, '/tmp/custom-ca.crt');

  assert.throws(() => parseCliArgs(['--speed', '-2'], customEnv), /Invalid --speed/);
  assert.throws(() => parseCliArgs(['--interval', 'abc'], customEnv), /Invalid --interval/);
  assert.throws(() => parseCliArgs(['--devices', '0'], customEnv), /Invalid --devices/);
});

test('[SIM-05] assertSafeTarget supports TLS schemes and normalizeBrokerUrl maps ssl:// to mqtts://', () => {
  assert.equal(assertSafeTarget('https://localhost:8080', false, 'Backend REST API'), true);
  assert.equal(assertSafeTarget('mqtts://localhost:8883', false, 'MQTT Broker'), true);
  assert.equal(assertSafeTarget('wss://127.0.0.1:8080/ws-aiot', false, 'WebSocket'), true);
  assert.equal(assertSafeTarget('ssl://mosquitto:8883', false, 'MQTT Broker'), true);
  assert.equal(normalizeBrokerUrl('ssl://mosquitto:8883'), 'mqtts://mosquitto:8883');

  assert.throws(
    () => assertSafeTarget('mqtt://printer-or-hub.local:1883', false, 'MQTT Broker'),
    /SAFETY GUARD VIOLATION/
  );
  assert.equal(assertSafeTarget('mqtt://printer-or-hub.local:1883', true, 'MQTT Broker'), true);
});

test('[SIM-06] generateDeviceTelemetry aligns with Firmware v1.3.0 (noise_avg/noise_peak, pm2_5 only, wireTimestamp)', () => {
  const storageDevice = {
    hardwareId: 'ESP32_STORAGE_201',
    name: 'Sensor Node Cửa Sổ 201',
    location: 'Cửa sổ hướng Đông đón nắng'
  };
  const futureVirtual = Date.now() + 3600_000;
  const nowWire = Date.now();

  for (let i = 0; i < 20; i++) {
    const packet = generateDeviceTelemetry(storageDevice, 'BOOK_STORAGE', futureVirtual, {}, nowWire);
    assert.equal(packet.timestamp, nowWire);
    assert.ok(packet.data.environment.temperature >= 18.0 && packet.data.environment.temperature <= 22.0);
    assert.ok(packet.data.environment.humidity >= 45.0 && packet.data.environment.humidity <= 52.0);
    assert.equal(typeof packet.data.acoustics.noise_avg, 'number');
    assert.equal(typeof packet.data.acoustics.noise_peak, 'number');
    assert.ok(packet.data.acoustics.noise_peak >= packet.data.acoustics.noise_avg);
    assert.equal(packet.data.acoustics.noise, undefined);
    assert.equal(typeof packet.data.air_quality.pm2_5, 'number');
    assert.equal(packet.data.air_quality.pm1_0, undefined);
    assert.equal(packet.data.air_quality.pm4_0, undefined);
    assert.equal(packet.data.air_quality.pm10, undefined);
  }
});

test('[SIM-06] getScenarioModifiers for SCENARIOS.DEMO returns dynamic noiseAvgOffset modifiers', () => {
  const dev = { hardwareId: 'ESP32_ROOM_102', zoneId: 'ZONE_B' };
  const mods = getScenarioModifiers(SCENARIOS.DEMO, dev, 9, 45);
  assert.ok(Object.keys(mods).length > 0);
  assert.equal(typeof mods.noiseAvgOffset, 'number');
  assert.ok(mods.noiseAvgOffset > 0);
});

test('[MQTT-01 & SIM-03] stop() publishes offline status without firmware_version before graceful end(false)', async () => {
  const sim = new IoTCircuitSimulator({ perDeviceAuth: true, devicePassword: '***' });
  assert.equal(sim.perDeviceAuth, true);

  const callOrder = [];
  let publishedOfflineBody = null;
  const fakeClient = {
    connected: true,
    publish(topic, payload, opts, cb) {
      callOrder.push(`publish:${topic}:${opts.qos}`);
      publishedOfflineBody = JSON.parse(payload);
      setImmediate(() => cb && cb(null));
    },
    end(force, opts, cb) {
      callOrder.push(`end:force=${force}`);
      if (typeof opts === 'function') opts();
      else if (typeof cb === 'function') cb();
    }
  };

  sim.isRunning = true;
  sim.startTime = Date.now() - 5000;
  sim.clients.set('ESP32_ROOM_101', fakeClient);

  await sim.stop();
  assert.deepEqual(callOrder, [
    'publish:devices/ESP32_ROOM_101/status:1',
    'end:force=false'
  ]);
  assert.equal(publishedOfflineBody.status, 'offline');
  assert.equal(publishedOfflineBody.firmware_version, undefined);
});

test('SCENARIOS.NOISE_SPIKE emits noise_avg/noise_peak spikes >= 85 dBA', () => {
  const parsed = parseCliArgs([], {});
  assert.equal(parsed.intervalMs, 500);

  const dev = { hardwareId: 'ESP32_ROOM_101', zoneId: 'ZONE_A' };
  const peaks = [];
  for (let step = 1; step <= 6; step++) {
    const mods = getScenarioModifiers(SCENARIOS.NOISE_SPIKE, dev, step, step * 0.5);
    const pkt = generateDeviceTelemetry(dev, 'STUDY_ROOM', Date.now(), mods);
    peaks.push(pkt.data.acoustics.noise_peak);
    assert.ok(pkt.data.acoustics.noise_peak >= pkt.data.acoustics.noise_avg);
    assert.equal(pkt.data.acoustics.noise, undefined);
  }
  assert.ok(Math.max(...peaks) >= 85.0);
});

test('[LED-01] handleCommandMessage enforces whitelist, hardware_id match, and ignores malformed JSON', () => {
  const sim = new IoTCircuitSimulator({ perDeviceAuth: true, devicePassword: '***' });

  sim.handleCommandMessage(
    'ESP32_ROOM_301_NW',
    Buffer.from(
      JSON.stringify({
        command: 'SET_LED_STATE',
        hardware_id: 'ESP32_ROOM_301_NW',
        led_state: 'WARN_PULSE',
        reason: 'NOISE_EXCEEDED',
        measured_value: 76.2,
        threshold_value: 75.0
      })
    )
  );
  assert.equal(sim.deviceLedStates.get('ESP32_ROOM_301_NW'), 'WARN_PULSE');

  sim.handleCommandMessage(
    'ESP32_ROOM_301_NW',
    Buffer.from(
      JSON.stringify({
        command: 'SET_LED_STATE',
        hardware_id: 'OTHER_DEVICE',
        led_state: 'CRITICAL_BLINK'
      })
    )
  );
  assert.equal(sim.deviceLedStates.get('ESP32_ROOM_301_NW'), 'WARN_PULSE');

  sim.handleCommandMessage(
    'ESP32_ROOM_301_NW',
    Buffer.from(
      JSON.stringify({
        command: 'SET_LED_STATE',
        led_state: 'OFF_NORMAL'
      })
    )
  );
  assert.equal(sim.deviceLedStates.get('ESP32_ROOM_301_NW'), 'WARN_PULSE');

  sim.handleCommandMessage(
    'ESP32_ROOM_301_NW',
    Buffer.from(
      JSON.stringify({
        command: 'SET_LED_STATE',
        led_state: 'NORMAL',
        reason: 'ALERT_RESOLVED'
      })
    )
  );
  assert.equal(sim.deviceLedStates.get('ESP32_ROOM_301_NW'), 'NORMAL');

  sim.handleCommandMessage(
    'ESP32_ROOM_301_NW',
    Buffer.from(
      JSON.stringify({
        command: 'SET_LED_STATE',
        led_state: 'STAFF_DISPATCHED',
        reason: 'STAFF_CLAIM'
      })
    )
  );
  assert.equal(sim.deviceLedStates.get('ESP32_ROOM_301_NW'), 'STAFF_DISPATCHED');

  sim.handleCommandMessage('ESP32_ROOM_301_NW', Buffer.from('{bad-json'));
  assert.equal(sim.deviceLedStates.get('ESP32_ROOM_301_NW'), 'STAFF_DISPATCHED');
});

test('buildStatusPayload defaults to v1.3.0 when online and omits firmware_version when offline', () => {
  const online = buildStatusPayload('ESP32_ROOM_101', 'online', 'power_on', 0);
  assert.equal(online.firmware_version, '1.3.0');
  const offline = buildStatusPayload('ESP32_ROOM_101', 'offline', 'lwt', 120);
  assert.equal(offline.firmware_version, undefined);
});

test('parseCliArgs handles --create-only and --provision-strict and rejects unknown or incomplete flags', () => {
  const parsed = parseCliArgs(['--provision', '--create-only', '--provision-strict'], {});
  assert.equal(parsed.provision, true);
  assert.equal(parsed.createOnly, true);
  assert.equal(parsed.provisionStrict, true);

  assert.throws(() => parseCliArgs(['--scenario', 'does-not-exist'], {}), /Unknown --scenario/);
  assert.throws(() => parseCliArgs(['--unknown-flag'], {}), /Unknown CLI argument/);
  assert.throws(() => parseCliArgs(['--broker'], {}), /Missing value for --broker/);
  assert.throws(() => parseCliArgs(['--interval', '0.005'], {}), /Invalid --interval/);
});

test('[SIM-01] rooms.json seeds only demo room TQB_411 with 8 optimal sensors and valid library furniture layout', () => {
  assert.equal(roomsConfig.rooms.length, 1);
  const demoRoom = roomsConfig.rooms[0];
  assert.equal(demoRoom.code, 'TQB_411');
  assert.equal(demoRoom.floor, 4);
  assert.equal(demoRoom.zoneId, 'ZONE_A');
  assert.equal(demoRoom.publicVisible, true);
  assert.equal(demoRoom.furnitureFile, 'tqb-411-furniture.json');

  assert.equal(roomsConfig.devices.length, 8);
  for (const dev of roomsConfig.devices) {
    assert.equal(dev.roomCode, 'TQB_411');
    assert.equal(dev.zoneId, demoRoom.zoneId, `Zone mismatch for ${dev.hardwareId}`);
    assert.ok(dev.posX > 0.301 && dev.posX < 0.699, `Device ${dev.hardwareId} X out of room bounds`);
    assert.ok(dev.posY > 0.008 && dev.posY < 0.320, `Device ${dev.hardwareId} Y out of room bounds`);
  }

  const furniturePath = path.resolve(__dirname, '../config', demoRoom.furnitureFile);
  const furniture = JSON.parse(fs.readFileSync(furniturePath, 'utf-8'));
  assert.ok(Array.isArray(furniture.items) && furniture.items.length >= 50);
  const iotNodes = furniture.items.filter((i) => i.typeId === 'IOT_NODE');
  assert.equal(iotNodes.length, roomsConfig.devices.length);
  const doors = furniture.items.filter((i) => i.typeId === 'DOOR');
  assert.ok(doors.length >= 2);
  const counters = furniture.items.filter((i) => i.typeId === 'COUNTER');
  assert.ok(counters.length >= 1);
  const shelves = furniture.items.filter((i) => i.typeId === 'BOOKSHELF');
  assert.ok(shelves.length >= 4);

  const surgeDev = roomsConfig.devices.find((d) => d.demoSurge === true);
  assert.ok(surgeDev, 'Expected at least one demoSurge sensor in TQB_411');
  const demoSurgeMod = getScenarioModifiers(SCENARIOS.DEMO, surgeDev, 10, 40);
  assert.ok(demoSurgeMod.noiseAvgOffset >= 24.0);
});

test('[SIM-02..08] normalizeBrokerUrl, mold-risk, bad-payload 0..7, demo 180s cycle, quiet priority & distributed burst', async () => {
  assert.equal(normalizeBrokerUrl('tls://mosquitto:8883'), 'mqtts://mosquitto:8883');
  assert.equal(normalizeBrokerUrl('tcps://mosquitto:8883'), 'mqtts://mosquitto:8883');
  assert.equal(normalizeBrokerUrl('tcp://mosquitto:1883'), 'mqtt://mosquitto:1883');

  const mold = getScenarioModifiers(SCENARIOS.MOLD_RISK, { hardwareId: 'D1', zoneId: 'ZONE_A' }, 1, 10);
  assert.equal(mold.humidityOverride, 78.0);
  assert.equal(mold.tempOverride, 22.5);

  const devB = { hardwareId: 'ESP32_TQB_506_GRP', zoneId: 'ZONE_B', roomCode: 'TQB_506' };
  const demoCalm = getScenarioModifiers(SCENARIOS.DEMO, devB, 1, 10);
  const demoSurge = getScenarioModifiers(SCENARIOS.DEMO, devB, 10, 40);
  const demoCrit = getScenarioModifiers(SCENARIOS.DEMO, devB, 20, 60);
  const demoRecover = getScenarioModifiers(SCENARIOS.DEMO, devB, 40, 120);
  assert.ok(demoSurge.noiseAvgOffset >= 24.0);
  assert.equal(demoCrit.noisePeakOverride, 88.5);
  assert.ok(demoCalm.noiseAvgOffset < 5.0);
  assert.ok(demoRecover.noiseAvgOffset < 5.0);

  const bad4 = generateBadPayloadSample(devB, 4);
  const bad5 = generateBadPayloadSample(devB, 5);
  const bad6 = generateBadPayloadSample(devB, 6);
  const bad7 = generateBadPayloadSample(devB, 7);
  assert.equal(bad4.hardware_id, undefined);
  assert.equal(bad5.timestamp, 1000);
  assert.ok(bad6.timestamp > Date.now() + 20 * 24 * 3600_000);
  assert.equal(bad7.is_replay, true);
  assert.equal(bad7.timestamp, undefined);

  const clamped = generateDeviceTelemetry(
    { hardwareId: 'D_CLAMP', location: 'Góc yên tĩnh sát cửa sổ Đông' },
    'BOOK_STORAGE',
    Date.UTC(2026, 5, 1, 7, 0, 0),
    { tempOverride: 500, humidityOverride: 250, pm25Override: -50, co2Override: 9999 }
  );
  assert.equal(clamped.data.environment.temperature, 80.0);
  assert.equal(clamped.data.environment.humidity, 100.0);
  assert.equal(clamped.data.air_quality.pm2_5, 0.0);
  assert.equal(clamped.data.environment.co2, 5000);

  const sim = new IoTCircuitSimulator({ duration: 5 });
  sim.devices = [
    { hardwareId: 'DEV_1', roomCode: 'TQB_301' },
    { hardwareId: 'DEV_2', roomCode: 'TQB_103' }
  ];
  const counts = new Map();
  for (const d of sim.devices) {
    sim.clients.set(d.hardwareId, {
      connected: true,
      publish(_topic, _payload, _opts, cb) {
        counts.set(d.hardwareId, (counts.get(d.hardwareId) || 0) + 1);
        cb && cb(null);
      }
    });
  }
  await sim.runBurstScenario();
  assert.equal(counts.get('DEV_1'), 50);
  assert.equal(counts.get('DEV_2'), 50);
});
