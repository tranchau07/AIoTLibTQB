import fs from 'fs';
import mqtt from 'mqtt';
import { env, roomsConfig } from './config.js';
import { assertSafeTarget } from './safety.js';
import { generateDeviceTelemetry, buildStatusPayload } from './signalModel.js';
import { SCENARIOS, getScenarioModifiers, generateBadPayloadSample } from './scenarios.js';
import { provisionInfrastructure } from './provision.js';

const ALLOWED_LED_STATES = new Set([
  'NORMAL',
  'WARN_PULSE',
  'CRITICAL_BLINK',
  'STAFF_DISPATCHED'
]);

export function normalizeBrokerUrl(rawUrl) {
  if (typeof rawUrl !== 'string') {
    return rawUrl;
  }
  if (/^(ssl|tls|tcps):\/\//i.test(rawUrl)) {
    return rawUrl.replace(/^(ssl|tls|tcps):\/\//i, 'mqtts://');
  }
  if (/^tcp:\/\//i.test(rawUrl)) {
    return rawUrl.replace(/^tcp:\/\//i, 'mqtt://');
  }
  return rawUrl;
}

function isPermanentAuthError(err) {
  if (!err) return false;
  if (err.code === 4 || err.code === 5) return true;
  const msg = String(err.message || '');
  return /not authorized|bad username|bad password|connection refused: not authorized|connection refused: bad user name/i.test(msg);
}

function resolveRoomType(device) {
  const room = roomsConfig.rooms.find(r => r.code === device?.roomCode);
  return room?.type || 'STUDY_ROOM';
}

export class IoTCircuitSimulator {
  constructor(options = {}) {
    this.brokerUrl = normalizeBrokerUrl(options.brokerUrl || env.mqttBrokerUrl);
    this.tlsCaCertPath = options.tlsCaCertPath ?? env.mqttTlsCaCertPath;
    this.tlsRejectUnauthorized = options.tlsRejectUnauthorized ?? env.mqttTlsRejectUnauthorized;
    this.perDeviceAuth = options.perDeviceAuth ?? env.mqttPerDeviceAuth;
    this.username = options.username ?? env.mqttUsername;
    this.password = options.password ?? env.mqttPassword;
    this.devicePassword = options.devicePassword ?? env.mqttDevicePassword;
    this.clientPrefix = options.clientPrefix || env.mqttClientPrefix;
    this.keepalive = options.keepalive || env.mqttKeepalive;
    this.connectTimeoutMs = options.connectTimeoutMs || 10000;

    this.scenario = options.scenario || env.defaultScenario || SCENARIOS.NORMAL;

    const parsedSpeed = parseFloat(options.speed ?? env.simSpeed ?? 1);
    this.speed = Number.isFinite(parsedSpeed) && parsedSpeed > 0 ? parsedSpeed : 1;

    const parsedInterval = parseInt(options.intervalMs ?? env.simIntervalMs ?? 500, 10);
    this.intervalMs = Number.isFinite(parsedInterval) && parsedInterval > 0 ? parsedInterval : 500;

    const parsedDuration = options.duration !== undefined ? parseInt(options.duration, 10) : 0;
    this.durationSec = Number.isFinite(parsedDuration) && parsedDuration > 0 ? parsedDuration : 0;

    const parsedDevices = options.devices !== undefined && options.devices !== null
      ? parseInt(options.devices, 10)
      : null;
    this.deviceCountLimit = Number.isFinite(parsedDevices) && parsedDevices > 0 ? parsedDevices : null;

    this.forceRemote = options.forceRemote ?? env.forceRemote;
    this.autoProvision = options.provision ?? false;
    this.createOnly = options.createOnly ?? false;
    this.provisionStrict = options.provisionStrict ?? false;

    this.isRunning = false;
    this.devices = [];
    this.clients = new Map();
    this.deviceLedStates = new Map();
    this.timer = null;
    this.durationTimer = null;
    this.startTime = 0;
    this.virtualSimTime = Date.now();
    this.stepCount = 0;
    this.metricsCount = 0;
  }

  async start() {
    assertSafeTarget(this.brokerUrl, this.forceRemote, 'MQTT Broker');

    if (this.autoProvision) {
      console.log('[SIM] Running infrastructure pre-provisioning...');
      try {
        await provisionInfrastructure({
          forceRemote: this.forceRemote,
          createOnly: this.createOnly,
          provisionStrict: this.provisionStrict
        });
      } catch (err) {
        if (this.provisionStrict) {
          throw err;
        }
        console.warn(`[SIM] Pre-provisioning had warnings/errors: ${err.message}. Continuing with simulator...`);
      }
    }

    let targetDevices = [...roomsConfig.devices];
    if (this.deviceCountLimit && this.deviceCountLimit > 0) {
      targetDevices = targetDevices.slice(0, this.deviceCountLimit);
    }
    this.devices = targetDevices;

    if (this.devices.length === 0) {
      throw new Error('No devices configured to simulate.');
    }

    console.log('========================================================================');
    console.log(' AIoTLibTQB IoT Circuit Simulator Engine');
    console.log(` Broker:      ${this.brokerUrl}`);
    console.log(` Auth Mode:   ${this.perDeviceAuth ? 'Per-Device ACL (%u = hardwareId)' : `Shared User (${this.username || 'anonymous'})`}`);
    console.log(` Scenario:    ${this.scenario}`);
    console.log(` Speed:       ${this.speed}x`);
    console.log(` Interval:    ${this.intervalMs} ms`);
    console.log(` Duration:    ${this.durationSec > 0 ? this.durationSec + ' s' : 'Infinite (Ctrl+C to stop)'}`);
    console.log(` Devices:     ${this.devices.length} (${this.devices.map(d => d.hardwareId).join(', ')})`);
    console.log('========================================================================');

    this.isRunning = true;
    this.startTime = Date.now();
    this.virtualSimTime = Date.now();

    if (this.durationSec > 0) {
      this.durationTimer = setTimeout(async () => {
        console.log(`[SIM] Duration of ${this.durationSec}s reached. Gracefully stopping simulator...`);
        await this.stop();
      }, this.durationSec * 1000);
    }

    try {
      for (const dev of this.devices) {
        await this.connectDevice(dev);
      }
    } catch (err) {
      await this.stop();
      throw err;
    }

    if (this.scenario === SCENARIOS.LWT) {
      await this.runLwtScenario();
      return;
    }

    if (this.scenario === SCENARIOS.BURST) {
      await this.runBurstScenario();
      return;
    }

    if (this.scenario === SCENARIOS.FLAP) {
      this.runFlapScenario();
      return;
    }

    this.timer = setInterval(() => {
      this.tick();
    }, this.intervalMs);

    this.tick();
  }

  handleCommandMessage(hardwareId, rawPayload) {
    try {
      const cmd = JSON.parse(rawPayload.toString('utf-8'));
      if (cmd?.hardware_id && cmd.hardware_id !== hardwareId) {
        console.warn(`[LED] Ignoring command with mismatched hardware_id=${cmd.hardware_id} on topic for ${hardwareId}`);
        return;
      }
      const cmdName = cmd?.command || cmd?.action || cmd?.cmd;
      if (cmd && cmdName === 'SET_LED_STATE' && cmd.led_state && ALLOWED_LED_STATES.has(cmd.led_state)) {
        this.deviceLedStates.set(hardwareId, cmd.led_state);
        const valueNote =
          cmd.measured_value !== undefined && cmd.threshold_value !== undefined
            ? ` [${cmd.measured_value}/${cmd.threshold_value}]`
            : '';
        console.log(
          `[LED] Device [${hardwareId}] LED -> ${cmd.led_state}` +
            (cmd.reason ? ` (${cmd.reason})` : '') +
            valueNote
        );
      }
    } catch (err) {
      console.warn(`[LED] Malformed command payload on devices/${hardwareId}/command: ${err.message}`);
    }
  }

  async connectDevice(device) {
    return new Promise((resolve, reject) => {
      const clientId = `${this.clientPrefix}${device.hardwareId}_${Math.random().toString(16).substring(2, 6)}`;
      const statusTopic = `devices/${device.hardwareId}/status`;
      const commandTopic = `devices/${device.hardwareId}/command`;
      this.deviceLedStates.set(device.hardwareId, 'NORMAL');

      const mqttUsername = this.perDeviceAuth
        ? (device.mqttUsername || device.hardwareId)
        : this.username;
      const mqttPassword = this.perDeviceAuth
        ? (device.mqttPassword || this.devicePassword || this.password)
        : this.password;

      const willPayload = JSON.stringify({
        hardware_id: device.hardwareId,
        status: 'offline',
        reason: 'lwt'
      });

      let settled = false;
      const timeoutHandle = setTimeout(() => {
        if (!settled) {
          settled = true;
          client.end(true);
          reject(new Error(`Timeout (${this.connectTimeoutMs}ms) connecting device [${device.hardwareId}] to ${this.brokerUrl}`));
        }
      }, this.connectTimeoutMs);

      const connectOptions = {
        clientId: clientId,
        username: mqttUsername || undefined,
        password: mqttPassword || undefined,
        clean: true,
        keepalive: this.keepalive,
        reconnectPeriod: 2000 + Math.floor(Math.random() * 1500),
        connectTimeout: this.connectTimeoutMs,
        will: {
          topic: statusTopic,
          payload: willPayload,
          qos: 1,
          retain: false
        }
      };

      if (this.brokerUrl.toLowerCase().startsWith('mqtts://')) {
        connectOptions.rejectUnauthorized = this.tlsRejectUnauthorized;
        if (this.tlsCaCertPath) {
          if (!fs.existsSync(this.tlsCaCertPath)) {
            settled = true;
            clearTimeout(timeoutHandle);
            reject(new Error(`MQTT TLS CA certificate not found at "${this.tlsCaCertPath}"`));
            return;
          }
          connectOptions.ca = fs.readFileSync(this.tlsCaCertPath);
        }
      }

      const client = mqtt.connect(this.brokerUrl, connectOptions);

      client.on('connect', () => {
        if (!settled) {
          settled = true;
          clearTimeout(timeoutHandle);
        }
        console.log(`[MQTT] [CONNECTED] Device [${device.hardwareId}] connected as "${mqttUsername || 'anonymous'}" (clientId: ${clientId})`);

        if (typeof client.subscribe === 'function') {
          client.subscribe(commandTopic, { qos: 1 }, (err) => {
            if (err) {
              console.warn(`[MQTT] Failed to subscribe to ${commandTopic}:`, err.message || err);
            }
          });
        }

        const onlinePayload = buildStatusPayload(device.hardwareId, 'online', 'power_on', 0, device.firmwareVersion);
        client.publish(statusTopic, JSON.stringify(onlinePayload), { qos: 1 }, (err) => {
          if (err) console.error(`[MQTT] Failed to publish online status for ${device.hardwareId}:`, err);
        });

        resolve();
      });

      client.on('message', (topic, payload) => {
        if (topic === commandTopic) {
          this.handleCommandMessage(device.hardwareId, payload);
        }
      });

      client.on('error', (err) => {
        console.error(`[MQTT] [ERROR] Device [${device.hardwareId}]: ${err.message}`);
        if (isPermanentAuthError(err)) {
          if (client.options) {
            client.options.reconnectPeriod = 0;
          }
          client.end(true);
        }
        if (!settled) {
          settled = true;
          clearTimeout(timeoutHandle);
          client.end(true);
          reject(err);
        }
      });

      this.clients.set(device.hardwareId, client);
    });
  }

  tick() {
    if (!this.isRunning) return;

    this.stepCount++;
    const elapsedSec = Math.floor((Date.now() - this.startTime) / 1000);

    this.virtualSimTime += Math.round(this.intervalMs * this.speed);

    for (const dev of this.devices) {
      const client = this.clients.get(dev.hardwareId);
      if (!client || !client.connected) continue;

      if (this.scenario === SCENARIOS.DEVICE_DROPOUT && this.stepCount > 2) {
        if (dev.hardwareId === this.devices[0].hardwareId) {
          if (this.stepCount === 3) {
            console.warn(`[SIM] [SCENARIO: device-dropout] Device [${dev.hardwareId}] ceasing transmission. Watchdog should mark OFFLINE after 2 minutes.`);
          }
          continue;
        }
      }

      if (this.scenario === SCENARIOS.BAD_PAYLOAD) {
        const topic = `devices/${dev.hardwareId}/telemetry`;
        if (this.stepCount % 9 === 0) {
          const malformedRaw = '{malformed-json';
          client.publish(topic, malformedRaw, { qos: 1 });
          this.metricsCount++;
          console.log(`[SIM] [PUBLISH: bad-payload] [${dev.hardwareId}] -> ${topic}: ${malformedRaw}`);
          continue;
        }
        const badPayload = generateBadPayloadSample(dev, this.stepCount);
        client.publish(topic, JSON.stringify(badPayload), { qos: 1 });
        this.metricsCount++;
        console.log(`[SIM] [PUBLISH: bad-payload] [${dev.hardwareId}] -> ${topic}: ${JSON.stringify(badPayload)}`);
        continue;
      }

      const room = roomsConfig.rooms.find(r => r.code === dev.roomCode);
      const roomType = room?.type || 'STUDY_ROOM';

      const scaledElapsedSec = Math.floor(elapsedSec * this.speed);
      const modifiers = getScenarioModifiers(this.scenario, dev, this.stepCount, scaledElapsedSec);
      const telemetry = generateDeviceTelemetry(dev, roomType, this.virtualSimTime, modifiers, Date.now());

      const topic = `devices/${dev.hardwareId}/telemetry`;
      const payloadStr = JSON.stringify(telemetry);

      client.publish(topic, payloadStr, { qos: 1 }, (err) => {
        if (err) {
          console.error(`[SIM] Failed to publish telemetry for [${dev.hardwareId}]:`, err);
        }
      });

      this.metricsCount++;
      const metricsSummary =
        `T=${telemetry.data.environment.temperature}°C, ` +
        `H=${telemetry.data.environment.humidity}%, ` +
        `Noise=${telemetry.data.acoustics.noise_avg}/${telemetry.data.acoustics.noise_peak}dBA, ` +
        `PM2.5=${telemetry.data.air_quality.pm2_5}µg/m³, ` +
        `Lux=${telemetry.data.environment.lux}`;

      console.log(`[SIM] [STEP ${this.stepCount} | +${elapsedSec}s] [${dev.hardwareId} | ${room?.name || dev.roomCode}] -> ${metricsSummary}`);
    }
  }

  async runLwtScenario() {
    if (!this.devices || this.devices.length === 0) return;
    console.log('[SIM] [SCENARIO: lwt] Demonstrating Last Will and Testament...');
    const dev = this.devices[0];
    const client = this.clients.get(dev.hardwareId);
    if (!client) return;

    await new Promise(r => setTimeout(r, 1000));

    const t = generateDeviceTelemetry(dev, resolveRoomType(dev), Date.now());
    client.publish(`devices/${dev.hardwareId}/telemetry`, JSON.stringify(t), { qos: 1 });
    this.metricsCount++;
    console.log(`[SIM] Sent pre-dropout telemetry for [${dev.hardwareId}]. Now forcefully destroying socket without MQTT DISCONNECT...`);

    setTimeout(() => {
      if (client.options) {
        client.options.reconnectPeriod = 0;
      }
      client.reconnecting = false;

      if (client.stream) {
        client.stream.destroy();
      } else {
        client.end(true);
      }
      console.log(`[SIM] [LWT TRIGGERED] Socket terminated for [${dev.hardwareId}] (auto-reconnect disabled). Broker will dispatch LWT offline status to devices/${dev.hardwareId}/status.`);
      if (this.durationSec === 0) {
        setTimeout(() => {
          void this.stop();
        }, 1500);
      }
    }, 1500);
  }

  async runBurstScenario() {
    if (!this.devices || this.devices.length === 0) return;
    const connectedTargets = this.devices
      .map(dev => ({ dev, client: this.clients.get(dev.hardwareId) }))
      .filter(entry => entry.client && entry.client.connected);
    if (connectedTargets.length === 0) return;

    const perDeviceCount = Math.max(20, Math.ceil(100 / connectedTargets.length));
    const totalBurst = perDeviceCount * connectedTargets.length;
    console.log(`[SIM] [SCENARIO: burst] Executing rapid burst of ${totalBurst} messages across ${connectedTargets.length} device(s) (${perDeviceCount}/device)...`);

    await new Promise(r => setTimeout(r, 1000));

    let sent = 0;
    const publishPromises = [];
    const burstBaseMs = Date.now() - perDeviceCount * 10;
    for (const { dev, client } of connectedTargets) {
      const roomType = resolveRoomType(dev);
      for (let i = 0; i < perDeviceCount; i++) {
        const ts = burstBaseMs + i * 10;
        const t = generateDeviceTelemetry(dev, roomType, ts, {}, ts);
        publishPromises.push(
          new Promise((resolve) => {
            client.publish(`devices/${dev.hardwareId}/telemetry`, JSON.stringify(t), { qos: 1 }, () => resolve());
          })
        );
        sent++;
        this.metricsCount++;
      }
    }
    await Promise.allSettled(publishPromises);
    console.log(`[SIM] [BURST COMPLETE] Dispatched and acknowledged ${sent} telemetry messages across ${connectedTargets.length} device(s).`);

    if (this.durationSec === 0) {
      await this.stop();
    }
  }

  runFlapScenario() {
    if (!this.devices || this.devices.length === 0) return;
    console.log('[SIM] [SCENARIO: flap] Rapid connection flapping simulation active...');
    let state = true;
    const dev = this.devices[0];
    const client = this.clients.get(dev.hardwareId);
    if (!client) return;

    this.timer = setInterval(() => {
      if (!client.connected) return;
      state = !state;
      const status = state ? 'online' : 'offline';
      const reason = state ? 'reconnected' : 'network_flap';
      const p = buildStatusPayload(dev.hardwareId, status, reason, 10, dev.firmwareVersion);
      client.publish(`devices/${dev.hardwareId}/status`, JSON.stringify(p), { qos: 1 });
      this.metricsCount++;
      console.log(`[SIM] [FLAP] Device [${dev.hardwareId}] toggled connectionState -> ${status.toUpperCase()} (${reason})`);
    }, 2500);
  }

  async stop() {
    if (!this.isRunning) return;
    this.isRunning = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.durationTimer) {
      clearTimeout(this.durationTimer);
      this.durationTimer = null;
    }

    console.log('[SIM] Shutting down simulator clients...');

    const uptimeSec = Math.floor((Date.now() - this.startTime) / 1000);
    const closePromises = [];

    for (const [hwId, client] of this.clients.entries()) {
      closePromises.push(
        new Promise((resolve) => {
          const forceTimeout = setTimeout(() => {
            try {
              client.end(true);
            } catch {

            }
            resolve();
          }, 1500);

          if (!client.connected) {
            clearTimeout(forceTimeout);
            try {
              client.end(true);
            } catch {

            }
            resolve();
            return;
          }

          try {
            const offlinePayload = buildStatusPayload(hwId, 'offline', 'graceful_shutdown', uptimeSec, null);
            client.publish(`devices/${hwId}/status`, JSON.stringify(offlinePayload), { qos: 1 }, () => {
              client.end(false, {}, () => {
                clearTimeout(forceTimeout);
                resolve();
              });
            });
          } catch {
            clearTimeout(forceTimeout);
            client.end(true);
            resolve();
          }
        })
      );
    }

    await Promise.allSettled(closePromises);
    this.clients.clear();
    console.log(`[SIM] [STOPPED] Total published messages: ${this.metricsCount}. Virtual duration: ${this.stepCount} steps.`);
    process.exitCode = 0;
  }
}

export function parseCliArgs(argv = process.argv.slice(2), baseEnv = env) {
  const validScenarios = new Set(Object.values(SCENARIOS));
  const args = {
    scenario: baseEnv.defaultScenario || 'normal',
    speed: baseEnv.simSpeed || 1,
    intervalMs: baseEnv.simIntervalMs || 500,
    duration: 0,
    devices: null,
    forceRemote: Boolean(baseEnv.forceRemote),
    provision: false,
    createOnly: false,
    provisionStrict: false,
    brokerUrl: baseEnv.mqttBrokerUrl || null,
    tlsCaCertPath: baseEnv.mqttTlsCaCertPath || '',
    help: false
  };

  const requireOptionValue = (flag, idx) => {
    const next = argv[idx + 1];
    if (next === undefined || next.startsWith('--')) {
      throw new Error(`Missing value for ${flag}.`);
    }
    return next;
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--scenario') {
      const val = requireOptionValue(a, i++);
      if (!validScenarios.has(val)) {
        throw new Error(`Unknown --scenario "${val}". Valid scenarios: ${Array.from(validScenarios).join(', ')}`);
      }
      args.scenario = val;
    } else if (a === '--speed') {
      const val = parseFloat(requireOptionValue(a, i++));
      if (!Number.isFinite(val) || val <= 0) {
        throw new Error(`Invalid --speed value. Must be a positive number.`);
      }
      args.speed = val;
    } else if (a === '--interval') {
      const val = parseFloat(requireOptionValue(a, i++));
      const ms = Math.round(val * 1000);
      if (!Number.isFinite(val) || val <= 0 || ms < 10) {
        throw new Error(`Invalid --interval value. Must be at least 0.01 seconds (10ms).`);
      }
      args.intervalMs = ms;
    } else if (a === '--duration') {
      const val = parseInt(requireOptionValue(a, i++), 10);
      if (!Number.isFinite(val) || val < 0) {
        throw new Error(`Invalid --duration value. Must be a non-negative integer.`);
      }
      args.duration = val;
    } else if (a === '--devices') {
      const val = parseInt(requireOptionValue(a, i++), 10);
      if (!Number.isFinite(val) || val <= 0) {
        throw new Error(`Invalid --devices value. Must be a positive integer.`);
      }
      args.devices = val;
    } else if (a === '--broker') {
      args.brokerUrl = requireOptionValue(a, i++);
    } else if (a === '--ca-cert') {
      args.tlsCaCertPath = requireOptionValue(a, i++);
    } else if (a === '--force-remote') {
      args.forceRemote = true;
    } else if (a === '--provision') {
      args.provision = true;
    } else if (a === '--create-only') {
      args.createOnly = true;
    } else if (a === '--provision-strict') {
      args.provisionStrict = true;
    } else if (a === '--help' || a === '-h') {
      args.help = true;
    } else {
      throw new Error(`Unknown CLI argument: ${a}`);
    }
  }

  return args;
}

export function runCli(argv = process.argv.slice(2)) {
  let args;
  try {
    args = parseCliArgs(argv, env);
  } catch (err) {
    console.error(`[SIM] Argument error: ${err.message}`);
    process.exitCode = 1;
    return null;
  }

  if (args.help) {
    console.log(`
Usage: iot-sim [options]

Options:
  --scenario <name>     Scenario to simulate:
                        normal | noise-spike | pm25-high | heat/humid | mold-risk |
                        device-dropout | flap | lwt | bad-payload | burst | demo
                        (default: DEFAULT_SCENARIO or normal)
  --speed <number>      Time acceleration multiplier (default: SIM_SPEED or 1)
  --interval <seconds>  Interval between telemetry broadcasts per device (default: SIM_INTERVAL_MS or 0.5s)
  --duration <seconds>  Total duration in seconds to run before auto-stop (default: 0 = infinite)
  --devices <count>     Limit number of devices simulated (default: all in config)
  --broker <url>        MQTT broker URL (default: MQTT_BROKER_URL or mqtt://localhost:1883)
  --ca-cert <path>      TLS CA certificate PEM path for mqtts:// connections
  --provision           Automatically run idempotent REST provisioning first
  --provision-strict    Fail startup if any room/device provisioning request fails
  --create-only         Do not overwrite existing rooms or devices when provisioning
  --force-remote        Allow connecting to external/non-localhost MQTT broker
  --help, -h            Show this help manual
    `);
    return null;
  }

  const sim = new IoTCircuitSimulator(args);

  process.once('SIGINT', async () => {
    console.log('\n[SIM] Caught SIGINT. Exiting...');
    await sim.stop();
  });
  process.once('SIGTERM', async () => {
    console.log('\n[SIM] Caught SIGTERM. Exiting...');
    await sim.stop();
  });

  sim.start().catch((err) => {
    console.error('[SIM] Fatal error starting simulator:', err);
    process.exitCode = 1;
  });

  return sim;
}

if (process.argv[1] && process.argv[1].endsWith('index.js')) {
  runCli();
}
