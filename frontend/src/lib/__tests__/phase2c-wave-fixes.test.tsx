import '@testing-library/jest-dom/vitest';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/components/ui/primitives';
import { TIMING_CONFIG } from '@/config/floorplan-hmi.config';
import {
  classifyWifiRssi,
  evaluateMetricStatus,
  isMetricExceedingAlertThreshold,
  resolveRoomThresholds,
} from '@/config/thresholds';
import { sanitizeRedirectTarget } from '@/features/auth/redirect';
import { authApi } from '@/features/auth/api';
import { useAuthStore } from '@/features/auth/store';
import { devicesApi } from '@/features/devices/api';
import { iamApi } from '@/features/iam/api';
import { roomsApi } from '@/features/rooms/api';
import { telemetryApi } from '@/features/telemetry/api';
import { zonesApi } from '@/features/zones/api';
import { useLocaleStore } from '@/i18n';
import {
  MAX_HEATMAP_CACHE_ENTRIES,
  clearHeatmapBitmapCache,
  getHeatmapBitmapCacheSize,
  renderWeatherDiffusionHeatmap,
} from '@/lib/floorplan/weatherPalette';
import { formatRelativeTime, isTelemetryStale } from '@/lib/format/datetime';
import { buildCapabilities } from '@/lib/rbac/capabilities';
import { parseScopeString } from '@/lib/rbac/scope-parser';
import { stompManager } from '@/lib/realtime/stomp-client';
import AdminDevicesPage from '@/app/(protected)/admin/devices/page';
import AdminUsersPage from '@/app/(protected)/admin/users/page';
import TelemetryExplorerPage from '@/app/(protected)/telemetry-explorer/page';
import KioskLobbyPage from '@/app/kiosk/page';
import type { RoomResponse, TelemetryResponse } from '@/types/api';

const mockRouterReplace = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: mockRouterReplace,
    back: vi.fn(),
  }),
  useSearchParams: () => new URLSearchParams(''),
  useParams: () => ({ id: 'room-301' }),
}));

vi.mock('@/features/floorplan/components/FloorplanCanvas', () => ({
  FloorplanCanvas: () => <div data-testid="mock-floorplan-canvas" />,
}));

function renderWithProviders(ui: React.ReactElement) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider>{ui}</ToastProvider>
    </QueryClientProvider>
  );
}

const SAMPLE_ROOM: RoomResponse = {
  id: 'room-301',
  code: 'TQB_301',
  name: 'Phòng Đọc 301',
  floor: 3,
  capacity: 80,
  type: 'STUDY_ROOM',
};

function makeRawRow(idx: number): TelemetryResponse {
  return {
    id: `tel-${idx}`,
    timestamp: new Date(Date.parse('2026-12-09T08:00:00.000Z') - idx * 1000).toISOString(),
    metadata: {
      deviceId: 'dev-1',
      hardwareId: 'ESP32-301-01',
      roomId: 'room-301',
    },
    environment: { temperature: 24.5, humidity: 52, lux: 400, co2: 520 },
    acoustics: { noiseAvg: 44.2, noisePeak: 51.0 },
    airQuality: { pm1_0: 5, pm2_5: 11.4, pm4_0: 14, pm10: 18 },
    comfortScore: {
      overall: 86,
      grade: 'Gold',
      thermalScore: 90,
      acousticScore: 85,
      airScore: 88,
      lightScore: 82,
    },
    wifiRssi: -60,
  };
}

describe('Phase 2 Wave 2C Frontend Fixes', () => {
  beforeEach(() => {
    mockRouterReplace.mockReset();
    clearHeatmapBitmapCache();
    useLocaleStore.getState().setLocale('vi', false);
    vi.spyOn(stompManager, 'activate').mockImplementation(() => {});
    vi.spyOn(stompManager, 'deactivate').mockImplementation(() => {});
    vi.spyOn(stompManager, 'isConnected').mockReturnValue(true);
    vi.spyOn(stompManager, 'onConnectionChange').mockImplementation((cb) => {
      cb(true);
      return vi.fn();
    });
    vi.spyOn(stompManager, 'subscribeRoom').mockImplementation(() => vi.fn());
  });

  afterEach(() => {
    cleanup();
    clearHeatmapBitmapCache();
    vi.restoreAllMocks();
    useAuthStore.setState({
      accessToken: null,
      refreshToken: null,
      user: null,
      capabilities: buildCapabilities(parseScopeString('')),
      hydrated: true,
      isKioskSession: false,
    });
  });

  it('unifies room thresholds for all 3 room types, custom overrides, Wi-Fi RSSI, and NaN/Infinity guards', () => {
    expect(resolveRoomThresholds('BOOK_STORAGE')).toEqual({
      noiseAvgMax: 70,
      noisePeakMax: 80,
      noisePeakImmediate: 85,
      tempMin: 18,
      tempMax: 24,
      humidityMin: 45,
      humidityMax: 60,
      pm25Max: 35,
    });
    expect(resolveRoomThresholds('CIRCULATION_HALL')).toEqual({
      noiseAvgMax: 70,
      noisePeakMax: 80,
      noisePeakImmediate: 85,
      tempMin: 20,
      tempMax: 32,
      humidityMin: 35,
      humidityMax: 70,
      pm25Max: 50,
    });
    expect(resolveRoomThresholds('STUDY_ROOM', { tempMax: 29, pm25Max: Number.NaN })).toMatchObject({
      noiseAvgMax: 65,
      tempMax: 29,
      pm25Max: 50,
    });

    expect(evaluateMetricStatus('humidity', 62, 'BOOK_STORAGE')).toBe('CRITICAL');
    expect(evaluateMetricStatus('humidity', 62, 'STUDY_ROOM')).toBe('NORMAL');
    expect(evaluateMetricStatus('temperature', Number.POSITIVE_INFINITY, 'STUDY_ROOM')).toBe('NO_DATA');
    expect(isMetricExceedingAlertThreshold('pm2_5', 36, 'BOOK_STORAGE')).toBe(true);
    expect(isMetricExceedingAlertThreshold('pm2_5', 36, 'STUDY_ROOM')).toBe(false);
    expect(isMetricExceedingAlertThreshold('temperature', Number.NaN, 'STUDY_ROOM')).toBe(false);

    expect(classifyWifiRssi(-67)).toEqual({ level: 'strong', tone: 'ok', isWeak: false });
    expect(classifyWifiRssi(-68)).toEqual({ level: 'fair', tone: 'warn', isWeak: false });
    expect(classifyWifiRssi(-75)).toEqual({ level: 'fair', tone: 'warn', isWeak: false });
    expect(classifyWifiRssi(-76)).toEqual({ level: 'weak', tone: 'danger', isWeak: true });
    expect(classifyWifiRssi(Number.NaN)).toEqual({ level: 'unknown', tone: 'empty', isWeak: false });
  });

  it('caps heatmap bitmap cache at 48, zeroes evicted backing stores, and respects skipCache', () => {
    expect(MAX_HEATMAP_CACHE_ENTRIES).toBe(48);

    const createdCanvases: HTMLCanvasElement[] = [];
    const origCreate = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation(((tagName: string) => {
      const el = origCreate(tagName);
      if (tagName.toLowerCase() === 'canvas') {
        const canvas = el as HTMLCanvasElement;
        createdCanvases.push(canvas);
        const fakeCtx = {
          save: vi.fn(),
          restore: vi.fn(),
          beginPath: vi.fn(),
          moveTo: vi.fn(),
          lineTo: vi.fn(),
          closePath: vi.fn(),
          clip: vi.fn(),
          fillRect: vi.fn(),
          drawImage: vi.fn(),
          stroke: vi.fn(),
          arc: vi.fn(),
          fill: vi.fn(),
          createImageData: (w: number, h: number) => ({
            width: w,
            height: h,
            data: new Uint8ClampedArray(w * h * 4),
          }),
          putImageData: vi.fn(),
          imageSmoothingEnabled: true,
          imageSmoothingQuality: 'high',
          filter: 'none',
        } as unknown as CanvasRenderingContext2D;
        vi.spyOn(canvas, 'getContext').mockReturnValue(fakeCtx);
      }
      return el;
    }) as typeof document.createElement);

    const mainCanvas = document.createElement('canvas');
    const ctx = mainCanvas.getContext('2d')!;
    const verts = [
      { x: 10, y: 10 },
      { x: 110, y: 10 },
      { x: 110, y: 90 },
      { x: 10, y: 90 },
    ];

    renderWeatherDiffusionHeatmap(
      ctx,
      verts,
      [{ x: 0.2, y: 0.2, value: 24, online: true }],
      'temperature',
      0,
      0,
      24
    );
    expect(getHeatmapBitmapCacheSize()).toBe(0);

    renderWeatherDiffusionHeatmap(
      ctx,
      verts,
      [{ x: 0.2, y: 0.2, value: 24, online: true }],
      'temperature',
      400,
      300,
      24,
      0.26,
      { skipCache: true }
    );
    expect(getHeatmapBitmapCacheSize()).toBe(0);

    for (let i = 0; i < 60; i++) {
      renderWeatherDiffusionHeatmap(
        ctx,
        verts,
        [{ x: 0.2 + i * 0.005, y: 0.2, value: 19 + i * 0.2, online: true }],
        'temperature',
        400,
        300,
        24
      );
    }
    expect(getHeatmapBitmapCacheSize()).toBe(48);

    const zeroedEvicted = createdCanvases.filter(
      (c) => c !== mainCanvas && c.width === 0 && c.height === 0
    );
    expect(zeroedEvicted.length).toBeGreaterThanOrEqual(12);

    clearHeatmapBitmapCache();
    expect(getHeatmapBitmapCacheSize()).toBe(0);
  });

  it('rejects open redirect payloads in sanitizeRedirectTarget and keeps safe internal paths', () => {
    expect(sanitizeRedirectTarget(null)).toBe('/dashboard');
    expect(sanitizeRedirectTarget('https://evil.com/phish')).toBe('/dashboard');
    expect(sanitizeRedirectTarget('//evil.com/phish')).toBe('/dashboard');
    expect(sanitizeRedirectTarget('/\\evil.com')).toBe('/dashboard');
    expect(sanitizeRedirectTarget('/dashboard\r\nSet-Cookie: a=1')).toBe('/dashboard');
    expect(sanitizeRedirectTarget('/floorplan?floor=3&roomId=r1#top')).toBe(
      '/floorplan?floor=3&roomId=r1#top'
    );
  });

  it('uses 2-minute stale telemetry threshold and guards non-finite nowMs', () => {
    expect(TIMING_CONFIG.staleTelemetryMs).toBe(120_000);
    const now = Date.parse('2026-12-09T10:02:00.000Z');
    expect(isTelemetryStale('2026-12-09T10:00:00.000Z', now)).toBe(false);
    expect(isTelemetryStale('2026-12-09T09:59:59.000Z', now)).toBe(true);
    expect(formatRelativeTime('2026-12-09T10:00:00.000Z', Number.NaN, 'vi')).not.toContain('NaN');
  });

  it('enforces <= 24h range, removes 7d preset, paginates 50 rows/page, and shows 2000-row cap banner in TelemetryExplorerPage', async () => {
    useAuthStore.setState({
      accessToken: 'tok-admin',
      refreshToken: 'ref-admin',
      capabilities: buildCapabilities(
        parseScopeString('ADMIN READ_SENSOR_DATA READ_SENSOR_DETAIL VIEW_DEVICE_STATUS')
      ),
      hydrated: true,
    });
    vi.spyOn(roomsApi, 'list').mockResolvedValue({
      content: [SAMPLE_ROOM],
      page: 0,
      size: 100,
      totalElements: 1,
      totalPages: 1,
      last: true,
    });
    vi.spyOn(devicesApi, 'list').mockResolvedValue({
      content: [],
      page: 0,
      size: 100,
      totalElements: 0,
      totalPages: 1,
      last: true,
    });
    const rawSpy = vi
      .spyOn(telemetryApi, 'getRoomRawHistory')
      .mockResolvedValue(Array.from({ length: 2000 }, (_, idx) => makeRawRow(idx)));

    renderWithProviders(<TelemetryExplorerPage />);

    expect(screen.queryByRole('button', { name: '7 ngày' })).not.toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText(/TQB_301/)).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText('Đối tượng'), {
      target: { value: 'room-301' },
    });
    fireEvent.change(screen.getByLabelText('Từ thời điểm'), {
      target: { value: '2026-12-01T08:00' },
    });
    fireEvent.change(screen.getByLabelText('Đến thời điểm'), {
      target: { value: '2026-12-05T08:00' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Tra cứu' }));

    expect(screen.getByRole('alert')).toHaveTextContent('24 giờ');
    expect(rawSpy).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Từ thời điểm'), {
      target: { value: '2026-12-08T09:00' },
    });
    fireEvent.change(screen.getByLabelText('Đến thời điểm'), {
      target: { value: '2026-12-09T08:00' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Tra cứu' }));

    await waitFor(() => {
      expect(screen.getByTestId('telemetry-row-cap-banner')).toBeInTheDocument();
    });
    expect(rawSpy).toHaveBeenCalledTimes(1);
    const renderedRows = screen.getAllByRole('row');
    expect(renderedRows.length).toBe(51);
  });

  it('does not call iamApi.listUsers in AdminUsersPage when canManageUsers is false', () => {
    const listUsersSpy = vi.spyOn(iamApi, 'listUsers');
    useAuthStore.setState({
      accessToken: 'tok-viewer',
      refreshToken: 'ref-viewer',
      capabilities: buildCapabilities(parseScopeString('VIEWER READ_SENSOR_DATA')),
      hydrated: true,
    });

    renderWithProviders(<AdminUsersPage />);
    expect(listUsersSpy).not.toHaveBeenCalled();
  });

  it('wires server-side status and debounced search filters in AdminDevicesPage and hides discovery link for view-only role', async () => {
    useAuthStore.setState({
      accessToken: 'tok-tech-ro',
      refreshToken: 'ref-tech-ro',
      capabilities: buildCapabilities(
        parseScopeString('VIEWER VIEW_DEVICE_STATUS READ_SENSOR_DATA')
      ),
      hydrated: true,
    });
    const listDevicesSpy = vi.spyOn(devicesApi, 'list').mockResolvedValue({
      content: [],
      page: 0,
      size: 10,
      totalElements: 0,
      totalPages: 0,
      last: true,
    });
    vi.spyOn(roomsApi, 'list').mockResolvedValue({
      content: [SAMPLE_ROOM],
      page: 0,
      size: 100,
      totalElements: 1,
      totalPages: 1,
      last: true,
    });
    vi.spyOn(zonesApi, 'list').mockResolvedValue([]);

    renderWithProviders(<AdminDevicesPage />);

    expect(screen.queryByRole('link', { name: 'Thiết bị mới' })).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Trạng thái'), {
      target: { value: 'weak-wifi' },
    });
    fireEvent.change(screen.getByLabelText('Tìm mã phần cứng, tên thiết bị...'), {
      target: { value: 'ESP32-301' },
    });

    await waitFor(
      () => {
        expect(listDevicesSpy).toHaveBeenCalledWith(
          expect.objectContaining({
            page: 0,
            size: 10,
            status: 'weak-wifi',
            search: 'ESP32-301',
          })
        );
      },
      { timeout: 1500 }
    );
  });

  it('revokes session via authApi.logout when exiting KioskLobbyPage', async () => {
    useAuthStore.setState({
      accessToken: 'kiosk-access',
      refreshToken: 'kiosk-refresh',
      capabilities: buildCapabilities(parseScopeString('USER READ_SENSOR_DATA')),
      hydrated: true,
      isKioskSession: true,
    });
    const logoutSpy = vi.spyOn(authApi, 'logout').mockResolvedValue(undefined);
    vi.spyOn(telemetryApi, 'getOverviewSummary').mockResolvedValue({
      totalRooms: 0,
      optimalRoomsCount: 0,
      averageComfortScore: 0,
      overallGrade: 'N/A',
      bestRoom: null,
      attentionRoom: null,
      worstRoom: null,
    });
    vi.spyOn(roomsApi, 'list').mockResolvedValue({
      content: [],
      page: 0,
      size: 100,
      totalElements: 0,
      totalPages: 0,
      last: true,
    });

    renderWithProviders(<KioskLobbyPage />);

    const exitBtn = await screen.findByRole('button', { name: /Thoát Kiosk/i });
    await act(async () => {
      fireEvent.click(exitBtn);
    });

    await waitFor(() => {
      expect(logoutSpy).toHaveBeenCalledWith({
        token: 'kiosk-access',
        refreshToken: 'kiosk-refresh',
      });
    });
    expect(useAuthStore.getState().accessToken).toBeNull();
    expect(mockRouterReplace).toHaveBeenCalledWith('/login');
  });
});
