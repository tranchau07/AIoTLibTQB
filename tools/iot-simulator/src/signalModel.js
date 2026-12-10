import { profilesConfig } from './config.js';

function randomGaussian(mean = 0, std = 1) {
  let u1 = 0;
  let u2 = 0;
  while (u1 === 0) u1 = Math.random();
  while (u2 === 0) u2 = Math.random();
  const z0 = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
  return mean + z0 * std;
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function roundTo(num, decimals = 1) {
  const factor = 10 ** decimals;
  return Math.round(num * factor) / factor;
}

export function generateDeviceTelemetry(
  device,
  roomType = 'STUDY_ROOM',
  virtualTimestamp = Date.now(),
  modifiers = {},
  wireTimestamp = Date.now()
) {
  const profile = profilesConfig[roomType] || profilesConfig.STUDY_ROOM;

  const vnDate = new Date(virtualTimestamp + 7 * 3600_000);
  const hour = vnDate.getUTCHours() + vnDate.getUTCMinutes() / 60 + vnDate.getUTCSeconds() / 3600;

  const diurnalRad = ((hour - 4) / 24) * 2 * Math.PI;
  const diurnalFactor = Math.sin(diurnalRad);

  let crowdFactor = 0;
  if ((hour >= 10 && hour <= 12) || (hour >= 14 && hour <= 17)) {
    crowdFactor = 0.6 + 0.4 * Math.random();
  } else if (hour >= 21 || hour < 7) {
    crowdFactor = -0.3;
  }

  let locTempOffset = 0;
  let locHumOffset = 0;
  let locNoiseOffset = 0;
  let locPmOffset = 0;
  let locLuxOffset = 0;

  const loc = ((device.location || '') + ' ' + (device.name || '')).toLowerCase();
  if (loc.includes('yên tĩnh') || loc.includes('sách cổ') || loc.includes('bản thảo')) {
    locNoiseOffset -= 4.0;
    locTempOffset -= 0.5;
    locLuxOffset -= 50.0;
  } else if (loc.includes('cửa sổ') || loc.includes('hướng đông') || loc.includes('window') || loc.includes('nắng')) {
    locTempOffset += 1.8 + Math.max(0, diurnalFactor) * 1.2;
    locHumOffset -= 5.0;
    locLuxOffset += 180.0;
    locNoiseOffset += 3.0;
  } else if (loc.includes('điều hòa') || loc.includes('mát') || loc.includes('khử ẩm')) {
    locTempOffset -= 2.2;
    locHumOffset -= 8.0;
    locPmOffset -= 3.0;
  } else if (loc.includes('cửa ra vào') || loc.includes('hành lang') || loc.includes('cửa xoay') || loc.includes('door') || loc.includes('tiếp đón')) {
    locNoiseOffset += 6.0 + Math.random() * 3.0;
    locPmOffset += 4.5;
    locTempOffset += 0.8;
  } else if (loc.includes('tranh biện') || loc.includes('thảo luận') || loc.includes('thuyết trình') || loc.includes('máy tính')) {
    locNoiseOffset += 8.5 + Math.random() * 5.0;
    locTempOffset += 0.6;
  }

  const tempNoise = randomGaussian(0, profile.temperature.noiseStd);
  const tempBase = profile.temperature.baseline + profile.temperature.diurnalAmplitude * diurnalFactor + crowdFactor * 0.8;
  const tempProfileMin = profile.temperature.min ?? 0.0;
  const tempProfileMax = profile.temperature.max ?? 60.0;
  const tempNormal = clamp(tempBase + tempNoise + locTempOffset, tempProfileMin, tempProfileMax);
  let temp = clamp(tempNormal + (modifiers.tempOffset || 0), 0.0, 60.0);
  if (modifiers.tempOverride !== undefined) temp = clamp(modifiers.tempOverride, -20.0, 80.0);

  const humNoise = randomGaussian(0, profile.humidity.noiseStd);
  const humBase = profile.humidity.baseline - profile.humidity.diurnalAmplitude * diurnalFactor + crowdFactor * 1.5;
  const humProfileMin = profile.humidity.min ?? 0.0;
  const humProfileMax = profile.humidity.max ?? 100.0;
  const humNormal = clamp(humBase + humNoise + locHumOffset, humProfileMin, humProfileMax);
  let hum = clamp(humNormal + (modifiers.humidityOffset || 0), 0.0, 100.0);
  if (modifiers.humidityOverride !== undefined) hum = clamp(modifiers.humidityOverride, 0.0, 100.0);

  const noiseJitter = randomGaussian(0, profile.acoustics.noiseStd);
  const noiseBase = profile.acoustics.baselineAvg + Math.max(0, profile.acoustics.diurnalAmplitude * diurnalFactor) + crowdFactor * 5.0;
  const noiseProfileMin = profile.acoustics.minAvg ?? 30.0;
  const noiseProfileMax = profile.acoustics.maxAvg ?? 110.0;
  const noiseNormal = clamp(noiseBase + noiseJitter + locNoiseOffset, noiseProfileMin, noiseProfileMax);
  const noiseOffset = modifiers.noiseAvgOffset ?? modifiers.noiseOffset ?? 0;
  let noiseAvg = clamp(noiseNormal + noiseOffset, 30.0, 110.0);
  if (modifiers.noiseAvgOverride !== undefined) {
    noiseAvg = clamp(modifiers.noiseAvgOverride, 30.0, 110.0);
  } else if (modifiers.noiseOverride !== undefined) {
    noiseAvg = clamp(modifiers.noiseOverride, 30.0, 110.0);
  }
  const peakOffsetBase = profile.acoustics.peakOffset ?? 8.0;
  const peakJitter = Math.abs(randomGaussian(0, profile.acoustics.noiseStd));
  let noisePeak = clamp(
    noiseAvg + peakOffsetBase + peakJitter + (modifiers.noisePeakOffset ?? 0),
    noiseAvg,
    130.0
  );
  if (modifiers.noisePeakOverride !== undefined) {
    noisePeak = clamp(Math.max(noiseAvg, modifiers.noisePeakOverride), 30.0, 130.0);
  }

  const pmNoise = randomGaussian(0, profile.airQuality.noiseStd);
  const pm25Base = profile.airQuality.baselinePm25 + Math.max(0, profile.airQuality.diurnalAmplitude * diurnalFactor) + crowdFactor * 3.5;
  let pm2_5 = clamp(pm25Base + pmNoise + locPmOffset + (modifiers.pm25Offset || 0), 0.0, 1000.0);
  if (modifiers.pm25Override !== undefined) pm2_5 = clamp(modifiers.pm25Override, 0.0, 1000.0);

  const luxProfileMin = profile.lux.min ?? 0.0;
  const luxProfileMax = profile.lux.max ?? 65535.0;
  let luxNormal;
  if (hour >= 6 && hour <= 19) {
    const luxBase = profile.lux.baseline + profile.lux.diurnalAmplitude * Math.max(0, diurnalFactor);
    const luxNoise = randomGaussian(0, profile.lux.noiseStd);
    luxNormal = clamp(luxBase + luxNoise + locLuxOffset, luxProfileMin, luxProfileMax);
  } else {
    luxNormal = clamp(15.0 + Math.random() * 20.0, 0.0, luxProfileMax);
  }
  let lux = clamp(luxNormal + (modifiers.luxOffset || 0), 0.0, 65535.0);
  if (modifiers.luxOverride !== undefined) lux = clamp(modifiers.luxOverride, 0.0, 65535.0);

  const wifiRssi = Math.round(clamp(-58 + randomGaussian(0, 3) + (modifiers.rssiOffset || 0), -85, -35));

  const co2Base = roomType === 'BOOK_STORAGE' ? 410 : roomType === 'CIRCULATION_HALL' ? 460 : 440;
  const co2Crowd = roomType === 'BOOK_STORAGE' ? crowdFactor * 40 : crowdFactor * 220;
  let co2 = Math.round(clamp(co2Base + co2Crowd + randomGaussian(0, 25) + (modifiers.co2Offset || 0), 380, 5000));
  if (modifiers.co2Override !== undefined) {
    co2 = Math.round(clamp(modifiers.co2Override, 380, 5000));
  }

  const roundedNoiseAvg = roundTo(noiseAvg, 1);
  const roundedNoisePeak = Math.max(roundedNoiseAvg, roundTo(noisePeak, 1));

  return {
    hardware_id: device.hardwareId,
    timestamp: wireTimestamp,
    wifi_rssi: wifiRssi,
    data: {
      acoustics: {
        noise_avg: roundedNoiseAvg,
        noise_peak: roundedNoisePeak
      },
      air_quality: {
        pm2_5: roundTo(pm2_5, 1)
      },
      environment: {
        temperature: roundTo(temp, 1),
        humidity: roundTo(hum, 1),
        lux: roundTo(lux, 1),
        co2
      }
    }
  };
}

export function buildStatusPayload(hardwareId, status = 'online', reason = 'power_on', uptimeSeconds = 0, firmwareVersion = '1.3.0') {
  const payload = {
    hardware_id: hardwareId,
    status: status,
    reason: reason,
    uptime_seconds: uptimeSeconds,
    timestamp: Date.now()
  };
  if (status !== 'offline' && firmwareVersion) {
    payload.firmware_version = firmwareVersion;
  }
  return payload;
}
