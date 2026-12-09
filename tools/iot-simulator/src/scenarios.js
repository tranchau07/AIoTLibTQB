import { generateDeviceTelemetry } from './signalModel.js';

export const SCENARIOS = {
  NORMAL: 'normal',
  NOISE_SPIKE: 'noise-spike',
  PM25_HIGH: 'pm25-high',
  HEAT_HUMID: 'heat/humid',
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

    case SCENARIOS.DEMO: {

      const wave = Math.sin((stepIndex / 6) * Math.PI);
      const isCollaborativeZone = device?.zoneId === 'ZONE_B' || device?.zoneId === 'ZONE_HALL';
      const surgeActive = stepIndex % 12 >= 8 && isCollaborativeZone;
      const spikeBurst = surgeActive && stepIndex % 4 === 0 ? 12.0 : 0;

      return {
        tempOffset: Number((wave * 1.2 + (surgeActive ? 1.5 : 0)).toFixed(2)),
        humidityOffset: Number((wave * 3.0).toFixed(2)),
        noiseAvgOffset: Number((Math.max(0, wave * 4.5) + (surgeActive ? 9.0 : 0) + spikeBurst).toFixed(2)),
        noisePeakOffset: Number((surgeActive ? 4.0 : 0) + spikeBurst),
        pm25Offset: Number((Math.max(0, wave * 3.0) + (surgeActive ? 5.0 : 0)).toFixed(2))
      };
    }

    default:
      return {};
  }
}

export function generateBadPayloadSample(device, variation = 0) {
  const base = generateDeviceTelemetry(device, 'STUDY_ROOM', Date.now());

  switch (variation % 4) {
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

    default:
      return base;
  }
}
