import { generateDeviceTelemetry } from './signalModel.js';

export const SCENARIOS = {
  NORMAL: 'normal',
  NOISE_SPIKE: 'noise-spike',
  PM25_HIGH: 'pm25-high',
  HEAT_HUMID: 'heat/humid',
  MOLD_RISK: 'mold-risk',
  DEVICE_DROPOUT: 'device-dropout',
  FLAP: 'flap',
  LWT: 'lwt',
  BAD_PAYLOAD: 'bad-payload',
  BURST: 'burst',
  DEMO: 'demo'
};

export function getScenarioModifiers(scenarioName, device, stepIndex = 1, elapsedSeconds = 0) {
  switch (scenarioName) {
    case SCENARIOS.NORMAL:
      return {};

    case SCENARIOS.NOISE_SPIKE: {
      let noiseAvgOverride = 68.5 + (stepIndex % 3) * 1.5;
      let noisePeakOverride = 76.0 + (stepIndex % 3) * 1.5;
      if (stepIndex % 6 === 0) {
        noiseAvgOverride = 74.0;
        noisePeakOverride = 88.0;
      } else if (stepIndex % 2 === 0) {
        noiseAvgOverride = 71.0 + (stepIndex % 4);
        noisePeakOverride = 80.0 + (stepIndex % 4);
      }
      return { noiseAvgOverride, noisePeakOverride };
    }

    case SCENARIOS.PM25_HIGH:
      return {
        pm25Override: 68.0 + (stepIndex % 5) * 3.0
      };

    case SCENARIOS.HEAT_HUMID:
      return {
        tempOverride: 35.5 + (stepIndex % 3) * 0.5,
        humidityOverride: 85.0 + (stepIndex % 4) * 1.0
      };

    case SCENARIOS.MOLD_RISK:
      return {
        tempOverride: 22.5,
        humidityOverride: 78.0
      };

    case SCENARIOS.DEMO: {
      const effectiveSec = elapsedSeconds > 0 ? elapsedSeconds : stepIndex * 5;
      const cycleSec = ((effectiveSec % 180) + 180) % 180;
      const wave = Math.sin((cycleSec / 30) * Math.PI);
      const isCollaborativeZone =
        device?.zoneId === 'ZONE_B' ||
        device?.zoneId === 'ZONE_HALL' ||
        device?.demoSurge === true;
      const surgeActive = isCollaborativeZone && cycleSec >= 25 && cycleSec < 95;
      const criticalSpike = surgeActive && cycleSec >= 55 && cycleSec < 70;

      if (surgeActive) {
        const result = {
          tempOffset: Number((wave * 1.2 + 1.5).toFixed(2)),
          humidityOffset: Number((wave * 3.0).toFixed(2)),
          noiseAvgOffset: Number((24.0 + Math.max(0, wave * 4.0) + (criticalSpike ? 4.0 : 0)).toFixed(2)),
          noisePeakOffset: criticalSpike ? 14.0 : 5.0,
          pm25Offset: Number((Math.max(0, wave * 3.0) + 5.0).toFixed(2)),
          co2Offset: 160
        };
        if (criticalSpike) {
          result.noisePeakOverride = 88.5;
        }
        return result;
      }

      return {
        tempOffset: Number((wave * 1.0).toFixed(2)),
        humidityOffset: Number((wave * 2.5).toFixed(2)),
        noiseAvgOffset: Number(Math.max(0, wave * 3.5).toFixed(2)),
        noisePeakOffset: 0,
        pm25Offset: Number(Math.max(0, wave * 2.5).toFixed(2))
      };
    }

    default:
      return {};
  }
}

export function generateBadPayloadSample(device, variation = 0) {
  const base = generateDeviceTelemetry(device, 'STUDY_ROOM', Date.now());

  switch (variation % 8) {
    case 0:
      return {
        hardware_id: device.hardwareId,
        timestamp: Date.now(),
        wifi_rssi: -60,
        data: {
          acoustics: { noise_avg: 999.0, noise_peak: 999.0 },
          air_quality: { pm2_5: -100.0 },
          environment: { temperature: 250.0, humidity: 150.0, lux: -10.0 }
        }
      };

    case 1:
      return {
        hardware_id: device.hardwareId,
        timestamp: Date.now(),
        wifi_rssi: -65,
        data: {}
      };

    case 2:
      return {
        hardware_id: device.hardwareId,
        timestamp: Date.now(),
        wifi_rssi: -50,
        data: {
          acoustics: { noise_avg: null, noise_peak: null },
          environment: { temperature: null, humidity: null, lux: null }
        }
      };

    case 3:
      return {
        hardware_id: 'SPOOFED_ID_UNKNOWN',
        timestamp: Date.now(),
        wifi_rssi: -55,
        data: base.data
      };

    case 4:
      return {
        timestamp: Date.now(),
        wifi_rssi: -58,
        data: base.data
      };

    case 5:
      return {
        hardware_id: device.hardwareId,
        timestamp: 1000,
        wifi_rssi: -62,
        data: base.data
      };

    case 6:
      return {
        hardware_id: device.hardwareId,
        timestamp: Date.now() + 30 * 24 * 3600_000,
        wifi_rssi: -61,
        data: base.data
      };

    case 7:
      return {
        hardware_id: device.hardwareId,
        is_replay: true,
        wifi_rssi: -60,
        data: base.data
      };

    default:
      return base;
  }
}
