import '@testing-library/jest-dom/vitest';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AdminDevicesPage from '@/app/(protected)/admin/devices/page';
import KioskLobbyPage from '@/app/kiosk/page';
import { ToastProvider } from '@/components/ui/primitives';
import { resolveAlertActionHint } from '@/features/alerts/actionHints';
import { useAuthStore } from '@/features/auth/store';
import { devicesApi } from '@/features/devices/api';
import { roomsApi } from '@/features/rooms/api';
import { telemetryApi } from '@/features/telemetry/api';
import { zonesApi } from '@/features/zones/api';
import { useLocaleStore } from '@/i18n';
import {
  clearHeatmapBitmapCache,
  renderWeatherDiffusionHeatmap,
} from '@/lib/floorplan/weatherPalette';
import { buildCapabilities } from '@/lib/rbac/capabilities';
import { parseScopeString } from '@/lib/rbac/scope-parser';
import { stompManager } from '@/lib/realtime/stomp-client';
import type { AlertResponse, DeviceResponse, RoomResponse } from '@/types/api';

const floorplanRenderSpy = vi.fn();

vi.mock('@/features/floorplan/components/FloorplanCanvas', () => ({
  FloorplanCanvas: React.memo(function MockFloorplanCanvas() {
    floorplanRenderSpy();
    return <div data-testid="mock-floorplan-canvas" />;
  }),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    back: vi.fn(),
    prefetch: vi.fn(),
  }),
  usePathname: () => '/admin/devices',
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
    [key: string]: unknown;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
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

function makeAlert(overrides: Partial<AlertResponse>): AlertResponse {
  return {
    id: 'a-1',
    deviceId: 'dev-1',
    hardwareId: 'ESP32-1',
    roomId: 'room-301',
    type: 'NOISE_EXCEEDED',
    status: 'FIRING',
    currentValue: 74,
    threshold: 65,
    message: 'Noise exceeded',
    startedAt: '2026-12-07T08:00:00Z',
    acknowledgedAt: null,
    resolvedAt: null,
    acknowledgedBy: null,
    ...overrides,
  };
}

describe('Phase 5 & Phase 6 improvements', () => {
  beforeEach(() => {
    clearHeatmapBitmapCache();
    floorplanRenderSpy.mockClear();
    useLocaleStore.setState({ locale: 'vi', hydrated: true });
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
    vi.useRealTimers();
    cleanup();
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

  it('resolveAlertActionHint returns actionable 1-line guidance in VI and EN for each alert type', () => {
    const noiseVi = resolveAlertActionHint(makeAlert({ type: 'NOISE_EXCEEDED' }), 'STUDY_ROOM', 'vi');
    expect(noiseVi).toContain('nhóm đọc');

    const humStorageEn = resolveAlertActionHint(
      makeAlert({ type: 'AIR_UNHEALTHY', metricType: 'HUMIDITY_HIGH', message: 'Humidity high' }),
      'BOOK_STORAGE',
      'en'
    );
    expect(humStorageEn.toLowerCase()).toContain('rare books');

    const tempVi = resolveAlertActionHint(
      makeAlert({ type: 'AIR_UNHEALTHY', metricType: 'TEMPERATURE', message: 'Nhiệt độ cao' }),
      'STUDY_ROOM',
      'vi'
    );
    expect(tempVi).toContain('điều hòa');

    const offlineEn = resolveAlertActionHint(
      makeAlert({ type: 'DEVICE_OFFLINE', metricType: 'OFFLINE', message: 'Offline' }),
      null,
      'en'
    );
    expect(offlineEn).toContain('Wi-Fi');

    const malfunctionVi = resolveAlertActionHint(
      makeAlert({ type: 'SENSOR_MALFUNCTION', message: 'Sensor malfunction' }),
      null,
      'vi'
    );
    expect(malfunctionVi).toContain('I2C');
  });

  it('renderWeatherDiffusionHeatmap reuses cached offscreen bitmap on repeated identical renders', () => {
    const putImageDataSpy = vi.fn();
    const createImageDataSpy = vi.fn((w: number, h: number) => ({
      width: w,
      height: h,
      data: new Uint8ClampedArray(w * h * 4),
    }));

    const spyCtxFactory = () => ({
      filter: 'none',
      globalAlpha: 1,
      fillStyle: '#000000',
      strokeStyle: '#000000',
      lineWidth: 1,
      imageSmoothingEnabled: true,
      imageSmoothingQuality: 'high' as ImageSmoothingQuality,
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      clip: vi.fn(),
      fillRect: vi.fn(),
      createImageData: createImageDataSpy,
      putImageData: putImageDataSpy,
      drawImage: vi.fn(),
    });

    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      function (contextId: string) {
        if (contextId !== '2d') return null;
        return spyCtxFactory() as unknown as CanvasRenderingContext2D;
      }
    );

    const mainCtx = spyCtxFactory() as unknown as CanvasRenderingContext2D;
    const vertices = [
      { x: 100, y: 100 },
      { x: 400, y: 100 },
      { x: 400, y: 300 },
      { x: 100, y: 300 },
    ];
    const samples = [{ x: 0.25, y: 0.25, value: 82, online: true }];

    renderWeatherDiffusionHeatmap(mainCtx, vertices, samples, 'comfortScore', 1000, 750, 82);
    expect(putImageDataSpy).toHaveBeenCalledTimes(1);

    renderWeatherDiffusionHeatmap(mainCtx, vertices, samples, 'comfortScore', 1000, 750, 82);
    expect(putImageDataSpy).toHaveBeenCalledTimes(1);

    const updatedSamples = [{ x: 0.25, y: 0.25, value: 64, online: true }];
    renderWeatherDiffusionHeatmap(mainCtx, vertices, updatedSamples, 'comfortScore', 1000, 750, 64);
    expect(putImageDataSpy).toHaveBeenCalledTimes(2);

    clearHeatmapBitmapCache();
    renderWeatherDiffusionHeatmap(mainCtx, vertices, updatedSamples, 'comfortScore', 1000, 750, 64);
    expect(putImageDataSpy).toHaveBeenCalledTimes(3);
  });

  it('AdminDevicesPage shows Wi-Fi RSSI column and filters weak-wifi (< -75 dBm) devices', async () => {
    useAuthStore.setState({
      accessToken: 'admin-token',
      refreshToken: 'admin-refresh',
      user: {
        id: 'u-1',
        username: 'admin',
        active: true,
        roles: [{ name: 'ADMIN', description: 'Admin', permissions: [] }],
        assignedZones: [],
      },
      capabilities: buildCapabilities(
        parseScopeString('ADMIN VIEW_DEVICE_STATUS MANAGE_DEVICES')
      ),
      hydrated: true,
      isKioskSession: false,
    });

    const mockRoom: RoomResponse = {
      id: 'room-301',
      code: 'P.301',
      name: 'Phòng Đọc 301',
      floor: 3,
      type: 'STUDY_ROOM',
    };
    const mockDevices: DeviceResponse[] = [
      {
        id: 'dev-strong',
        name: 'Node P.301 Strong',
        hardwareId: 'ESP32-STRONG-01',
        zoneId: 'ZONE_A',
        roomId: 'room-301',
        deviceType: 'ESP32_ENV_NODE',
        location: 'Dãy bàn sát cửa sổ Tây Bắc P.301',
        active: true,
        online: true,
        connectionState: 'ONLINE',
        lastWifiRssi: -52,
        lastSeenAt: null,
        lastOfflineAt: null,
      },
      {
        id: 'dev-weak',
        name: 'Node P.501 Weak',
        hardwareId: 'ESP32-WEAK-99',
        zoneId: 'ZONE_B',
        roomId: 'room-301',
        deviceType: 'ESP32_ENV_NODE',
        location: 'Hành lang khu đọc nhóm',
        active: false,
        online: false,
        connectionState: 'OFFLINE',
        lastWifiRssi: -79,
        lastSeenAt: null,
        lastOfflineAt: null,
      },
    ];

    vi.spyOn(devicesApi, 'list').mockResolvedValue({
      content: mockDevices,
      page: 0,
      size: 10,
      totalElements: 2,
      totalPages: 1,
      last: true,
    });
    vi.spyOn(roomsApi, 'list').mockResolvedValue({
      content: [mockRoom],
      page: 0,
      size: 200,
      totalElements: 1,
      totalPages: 1,
      last: true,
    });
    vi.spyOn(zonesApi, 'list').mockResolvedValue([]);

    renderWithProviders(<AdminDevicesPage />);

    await waitFor(() => {
      expect(screen.getByText('ESP32-STRONG-01')).toBeInTheDocument();
      expect(screen.getByText('ESP32-WEAK-99')).toBeInTheDocument();
    });
    expect(screen.getByText(/-52 dBm/)).toBeInTheDocument();
    expect(screen.getByText(/-79 dBm/)).toBeInTheDocument();
    expect(screen.getAllByRole('columnheader').map((el) => el.textContent)).toEqual([
      'Thiết bị',
      'Phòng',
      'Kết nối',
      'Wi-Fi (dBm)',
      'Thao tác',
    ]);
    expect(screen.queryByText('Dãy bàn sát cửa sổ Tây Bắc P.301')).not.toBeInTheDocument();
    expect(screen.getByText('Tạm ngưng')).toBeInTheDocument();

    const statusSelect = screen.getByLabelText('Trạng thái');
    fireEvent.change(statusSelect, { target: { value: 'weak-wifi' } });

    await waitFor(() => {
      expect(screen.getByText('ESP32-WEAK-99')).toBeInTheDocument();
      expect(screen.queryByText('ESP32-STRONG-01')).not.toBeInTheDocument();
    });
  });

  it('KioskLobbyPage isolates 1Hz clock ticks so FloorplanCanvas does not re-render when clock updates', async () => {
    useAuthStore.setState({
      accessToken: null,
      refreshToken: null,
      user: null,
      capabilities: buildCapabilities(parseScopeString('')),
      hydrated: true,
      isKioskSession: false,
    });
    vi.spyOn(roomsApi, 'listPublic').mockResolvedValue([
      {
        id: 'room-301',
        code: 'TQB_301',
        name: 'Phòng Đọc 301',
        floor: 3,
        capacity: 60,
        type: 'STUDY_ROOM',
        timestamp: '2026-12-07T07:59:30Z',
        comfortScore: {
          overall: 85,
          grade: 'Gold',
          acousticScore: 85,
          airScore: 85,
          thermalScore: 85,
          lightScore: 85,
        },
        acoustics: { noiseAvg: 44, noisePeak: 50 },
        environment: { temperature: 24, humidity: 54, lux: 420, co2: 560 },
        airQuality: { pm1_0: 8, pm2_5: 12, pm4_0: 15, pm10: 18 },
      },
    ]);
    vi.spyOn(telemetryApi, 'getOverviewSummary').mockResolvedValue({
      totalRooms: 1,
      optimalRoomsCount: 1,
      averageComfortScore: 85,
      overallGrade: 'Gold',
      bestRoom: null,
      attentionRoom: null,
      worstRoom: null,
    });

    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    vi.setSystemTime(new Date('2026-12-07T08:00:00Z'));

    renderWithProviders(<KioskLobbyPage />);

    await waitFor(() => {
      expect(screen.getByTestId('mock-floorplan-canvas')).toBeInTheDocument();
      expect(screen.getByTestId('kiosk-floor-rooms-list')).toHaveTextContent('Phòng Đọc 301');
      expect(screen.getByTestId('kiosk-best-room-card')).toHaveTextContent('85');
      expect(screen.getByTestId('kiosk-clock').textContent).not.toContain('--:--:--');
    });
    const baselineRenders = floorplanRenderSpy.mock.calls.length;
    const initialClockText = screen.getByTestId('kiosk-clock').textContent;

    await act(async () => {
      vi.advanceTimersByTime(3200);
    });

    expect(screen.getByTestId('kiosk-clock').textContent).not.toBe(initialClockText);
    expect(floorplanRenderSpy.mock.calls.length).toBe(baselineRenders);
  });
});
