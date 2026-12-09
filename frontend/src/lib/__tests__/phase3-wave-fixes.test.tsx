import '@testing-library/jest-dom/vitest';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ToastProvider } from '@/components/ui/primitives';
import { OneTimeKeyDialog } from '@/features/devices/components/OneTimeKeyDialog';
import { roomsApi } from '@/features/rooms/api';
import { telemetryApi } from '@/features/telemetry/api';
import { MinMaxAvgChart } from '@/features/telemetry/components/MinMaxAvgChart';
import { useLocaleStore } from '@/i18n';
import { bucketPointToTelemetryResponse } from '@/lib/floorplan/timeAnalysis';
import { escapeCsvCell } from '@/lib/format/metrics';
import { httpClient } from '@/lib/http/client';
import { buildCapabilities } from '@/lib/rbac/capabilities';
import { parseScopeString } from '@/lib/rbac/scope-parser';
import type { BucketDataPoint, TelemetryResponse } from '@/types/api';

describe('Phase 3 T3.3 Frontend Optimizations & Hygiene', () => {
  beforeEach(() => {
    useLocaleStore.setState({ locale: 'vi', hydrated: true });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('calls batch /telemetry/rooms/latest in a single HTTP request', async () => {
    const mockMap: Record<string, TelemetryResponse | null> = {
      'r-1': {
        id: 't-1',
        timestamp: '2026-12-09T10:00:00Z',
        metadata: { deviceId: 'd-1', hardwareId: 'HW-1', roomId: 'r-1' },
        wifiRssi: -60,
      },
      'r-2': null,
    };
    const getSpy = vi.spyOn(httpClient, 'get').mockResolvedValue(mockMap);
    const controller = new AbortController();

    const result = await telemetryApi.getRoomsLatest(['r-1', 'r-2'], {
      signal: controller.signal,
    });

    expect(getSpy).toHaveBeenCalledTimes(1);
    expect(getSpy).toHaveBeenCalledWith(
      '/telemetry/rooms/latest?roomIds=r-1%2Cr-2',
      { signal: controller.signal }
    );
    expect(result).toEqual(mockMap);
  });

  it('passes skipAuth: true for public room endpoints', async () => {
    const getSpy = vi.spyOn(httpClient, 'get').mockResolvedValue([]);

    await roomsApi.listPublic(3);
    await roomsApi.getPublicFurniture('r-301');

    expect(getSpy).toHaveBeenNthCalledWith(1, '/public/rooms?floor=3', {
      skipAuth: true,
    });
    expect(getSpy).toHaveBeenNthCalledWith(
      2,
      '/public/rooms/r-301/furniture',
      { skipAuth: true }
    );
  });

  it('separates canManageAlertConfig and keeps canViewDevices strictly tied to VIEW_DEVICE_STATUS', () => {
    const manageOnly = buildCapabilities(parseScopeString('MANAGE_DEVICES'));
    expect(manageOnly.canManageDevices).toBe(true);
    expect(manageOnly.canViewDevices).toBe(false);
    expect(manageOnly.canManageAlertConfig).toBe(false);

    const alertCfg = buildCapabilities(
      parseScopeString('MANAGE_ALERT_CONFIG VIEW_DEVICE_STATUS')
    );
    expect(alertCfg.canManageAlertConfig).toBe(true);
    expect(alertCfg.canViewDevices).toBe(true);
  });

  it('neutralizes leading-whitespace formula triggers, pipes, and non-finite numbers in escapeCsvCell', () => {
    expect(escapeCsvCell(Number.NaN)).toBe('');
    expect(escapeCsvCell(Number.POSITIVE_INFINITY)).toBe('');
    expect(escapeCsvCell('  =SUM(A1:A2)')).toBe("'  =SUM(A1:A2)");
    expect(escapeCsvCell('|cmd /c calc')).toBe("'|cmd /c calc");
    expect(escapeCsvCell(-42.5)).toBe('-42.5');
  });

  it('does not leak live fallbackTelemetry metrics into missing historical bucket fields', () => {
    const dp: BucketDataPoint = {
      bucketTime: '2026-12-08T08:00:00Z',
      tempAvg: 24.5,
    };
    const liveFallback: TelemetryResponse = {
      id: 'live-1',
      timestamp: '2026-12-09T10:00:00Z',
      metadata: { deviceId: 'd-301', hardwareId: 'HW-301', roomId: 'r-301' },
      environment: { temperature: 29.0, humidity: 65, co2: 999, lux: 450 },
      acoustics: { noiseAvg: 68.0, noisePeak: 79.0 },
      airQuality: { pm1_0: null, pm2_5: 35.0, pm4_0: null, pm10: null },
      comfortScore: {
        overall: 55,
        grade: 'Bronze',
        acousticScore: 55,
        airScore: 55,
        thermalScore: 55,
        lightScore: 55,
      },
      wifiRssi: -60,
    };

    const hist = bucketPointToTelemetryResponse(
      { id: 'r-301', code: 'TQB_301' },
      dp,
      liveFallback
    );

    expect(hist.environment?.temperature).toBe(24.5);
    expect(hist.environment?.humidity).toBeNull();
    expect(hist.environment?.co2).toBeNull();
    expect(hist.acoustics?.noiseAvg).toBeNull();
    expect(hist.airQuality?.pm2_5).toBeNull();
    expect(hist.comfortScore?.overall).toBeNull();
    expect(hist.wifiRssi).toBeNull();
  });

  it('formats dd/MM date axis labels on MinMaxAvgChart for multi-day daily intervals', () => {
    const points: BucketDataPoint[] = [
      { bucketTime: '2026-12-01T00:00:00Z', comfortScoreAvg: 82, comfortScoreMin: 78, comfortScoreMax: 88 },
      { bucketTime: '2026-12-03T00:00:00Z', comfortScoreAvg: 85, comfortScoreMin: 80, comfortScoreMax: 90 },
      { bucketTime: '2026-12-07T00:00:00Z', comfortScoreAvg: 80, comfortScoreMin: 75, comfortScoreMax: 86 },
    ];
    render(<MinMaxAvgChart dataPoints={points} interval="1d" />);

    expect(screen.getByText('01/12')).toBeInTheDocument();
    expect(screen.getByText('07/12')).toBeInTheDocument();
  });

  it('clears clipboard on unmount when OneTimeKeyDialog copied an API key', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    const { unmount } = render(
      <ToastProvider>
        <OneTimeKeyDialog
          open={true}
          deviceName="ESP32 Node"
          hardwareId="ESP32_TQB_301"
          rawApiKey="secret-key-once"
          onClose={vi.fn()}
        />
      </ToastProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: /sao chép/i }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith('secret-key-once');
      expect(
        screen.getByRole('button', { name: /đã sao chép/i })
      ).toBeInTheDocument();
    });

    unmount();
    expect(writeText).toHaveBeenLastCalledWith('');
  });
});
