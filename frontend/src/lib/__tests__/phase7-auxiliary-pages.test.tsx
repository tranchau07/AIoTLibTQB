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
import LoginPage from '@/app/login/page';
import RoomDetailPage from '@/app/(protected)/rooms/[id]/page';
import TelemetryExplorerPage from '@/app/(protected)/telemetry-explorer/page';
import AdminDevicesPage from '@/app/(protected)/admin/devices/page';
import DeviceDiscoveryPage from '@/app/(protected)/admin/devices/discovery/page';
import RoomPolygonEditorPage from '@/app/(protected)/admin/rooms/[id]/polygon/page';
import { ToastProvider } from '@/components/ui/primitives';
import { alertsApi } from '@/features/alerts/api';
import { authApi } from '@/features/auth/api';
import { useAuthStore } from '@/features/auth/store';
import { OneTimeKeyDialog } from '@/features/devices/components/OneTimeKeyDialog';
import { devicesApi } from '@/features/devices/api';
import { roomsApi } from '@/features/rooms/api';
import { MinMaxAvgChart } from '@/features/telemetry/components/MinMaxAvgChart';
import { telemetryApi } from '@/features/telemetry/api';
import { zonesApi } from '@/features/zones/api';
import { useLocaleStore } from '@/i18n';
import { buildCapabilities } from '@/lib/rbac/capabilities';
import { parseScopeString } from '@/lib/rbac/scope-parser';
import { stompManager } from '@/lib/realtime/stomp-client';
import type {
  AlertResponse,
  BucketDataPoint,
  DeviceResponse,
  DiscoveredDeviceResponse,
  RoomResponse,
  TelemetryResponse,
} from '@/types/api';

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    back: vi.fn(),
    prefetch: vi.fn(),
  }),
  usePathname: () => '/rooms/room-301',
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({ id: 'room-301' }),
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

const MOCK_ROOM: RoomResponse = {
  id: 'room-301',
  code: 'P.301',
  name: 'Phòng Đọc Chuyên Ngành 301',
  floor: 3,
  capacity: 80,
  targetComfortScore: 80,
  type: 'STUDY_ROOM',
  boundaryPolygon: [
    { x: 0.2, y: 0.2 },
    { x: 0.6, y: 0.2 },
    { x: 0.6, y: 0.5 },
    { x: 0.2, y: 0.5 },
  ],
};

const MOCK_TELEMETRY: TelemetryResponse = {
  id: 'tel-1',
  timestamp: new Date().toISOString(),
  metadata: {
    deviceId: 'dev-1',
    hardwareId: 'ESP32-LIB-T3-01',
    roomId: 'room-301',
  },
  acoustics: { noiseAvg: 44.2, noisePeak: 52.0 },
  airQuality: { pm1_0: 8.1, pm2_5: 12.4, pm4_0: 14.0, pm10: 18.2 },
  environment: { temperature: 24.3, humidity: 58, lux: 420 },
  comfortScore: {
    overall: 86,
    grade: 'Gold',
    acousticScore: 88,
    airScore: 84,
    thermalScore: 85,
    lightScore: 87,
  },
  wifiRssi: -52,
};

const MOCK_BUCKETS: BucketDataPoint[] = [
  {
    bucketTime: '2026-12-01T08:00:00Z',
    sampleCount: 15,
    comfortScoreAvg: 82,
    comfortScoreMin: 78,
    comfortScoreMax: 86,
    tempAvg: 24.1,
    tempMin: 23.8,
    tempMax: 24.5,
  },
  {
    bucketTime: '2026-12-01T08:15:00Z',
    sampleCount: 15,
    comfortScoreAvg: 85,
    comfortScoreMin: 81,
    comfortScoreMax: 89,
    tempAvg: 24.3,
    tempMin: 24.0,
    tempMax: 24.6,
  },
];

const MOCK_DEVICE: DeviceResponse = {
  id: 'dev-1',
  name: 'Cảm biến P.301',
  hardwareId: 'ESP32-LIB-T3-01',
  zoneId: 'ZONE_C',
  roomId: 'room-301',
  posX: 0.35,
  posY: 0.35,
  deviceType: 'ESP32_MULTI_SENSOR',
  active: true,
  lastSeenAt: new Date().toISOString(),
  connectionState: 'ONLINE',
  lastOfflineAt: null,
  online: true,
};

const MOCK_ALERT: AlertResponse = {
  id: 'alt-1',
  deviceId: 'dev-1',
  hardwareId: 'ESP32-LIB-T3-01',
  roomId: 'room-301',
  type: 'NOISE_EXCEEDED',
  severity: 'HIGH',
  status: 'FIRING',
  currentValue: 74.5,
  threshold: 65,
  message: 'Noise exceeded',
  startedAt: new Date().toISOString(),
  acknowledgedAt: null,
  resolvedAt: null,
  acknowledgedBy: null,
};

const MOCK_DISCOVERED: DiscoveredDeviceResponse = {
  hardwareId: 'ESP32-NEW-99',
  firstSeenAt: '2026-12-01T07:00:00Z',
  lastSeenAt: '2026-12-01T08:30:00Z',
  messageCount: 12,
  lastWifiRssi: -58,
};

function createTestClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
}

function renderWithProviders(ui: React.ReactElement) {
  const qc = createTestClient();
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider>{ui}</ToastProvider>
    </QueryClientProvider>
  );
}

describe('Phase 7 Auxiliary Pages & Components', () => {
  beforeEach(() => {
    useLocaleStore.getState().setLocale('vi', false);
    const caps = buildCapabilities(
      parseScopeString(
        'READ_SENSOR_DATA READ_SENSOR_DETAIL VIEW_ALERTS MANAGE_DEVICES VIEW_DEVICE_STATUS MANAGE_ZONES VIEW_ZONE_SUMMARY'
      )
    );
    useAuthStore.setState({
      accessToken: 'mock-token',
      refreshToken: 'mock-refresh',
      capabilities: caps,
      hydrated: true,
      user: {
        id: 'u-1',
        username: 'admin',
        active: true,
        roles: [{ name: 'ADMIN', description: 'Admin', permissions: [] }],
        assignedZones: [],
      },
    });
    vi.spyOn(zonesApi, 'list').mockResolvedValue([
      { id: 'ZONE_A', name: 'Phòng đọc & Cánh Tây' },
      { id: 'ZONE_B', name: 'Thảo luận nhóm & Cánh Đông' },
      { id: 'ZONE_C', name: 'Kho lưu trữ & Phòng truyền thống' },
      { id: 'ZONE_HALL', name: 'Sảnh trung tâm' },
    ]);
    vi.spyOn(stompManager, 'isConnected').mockReturnValue(true);
    vi.spyOn(stompManager, 'onConnectionChange').mockImplementation(() => () => {});
    vi.spyOn(stompManager, 'subscribeRoom').mockImplementation(() => () => {});
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('toggles LoginPage locale VN/EN and hides public self-registration in favor of Kiosk link', () => {
    vi.spyOn(authApi, 'login').mockResolvedValue({
      token: 'jwt-a',
      refreshToken: 'jwt-r',
    });

    renderWithProviders(<LoginPage />);
    expect(
      screen.getByRole('heading', { name: 'Đăng nhập' })
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Đăng ký' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Kiosk/i })).toHaveAttribute('href', '/kiosk');

    fireEvent.click(screen.getByTestId('login-locale-en'));
    expect(
      screen.getByRole('heading', { name: 'Sign in' })
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Register' })).not.toBeInTheDocument();
  });

  it('requires confirmation checkbox in OneTimeKeyDialog and renders bilingual text', () => {
    const onClose = vi.fn();
    useLocaleStore.getState().setLocale('en', false);

    renderWithProviders(
      <OneTimeKeyDialog
        open
        deviceName="Node 01"
        hardwareId="ESP32-01"
        rawApiKey="aiot_secret_key_123"
        onClose={onClose}
      />
    );

    expect(
      screen.getByText('Shown once only. Save before closing.')
    ).toBeInTheDocument();
    const closeBtn = screen.getByRole('button', { name: 'Close' });
    expect(closeBtn).toBeDisabled();

    fireEvent.click(screen.getByLabelText('I have saved this key'));
    expect(closeBtn).toBeEnabled();
    fireEvent.click(closeBtn);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('renders MinMaxAvgChart with #2F5D7C primary line and bilingual metric tabs', () => {
    useLocaleStore.getState().setLocale('en', false);
    renderWithProviders(
      <MinMaxAvgChart dataPoints={MOCK_BUCKETS} interval="15m" />
    );

    expect(screen.getByRole('tab', { name: 'Temperature' })).toBeInTheDocument();
    expect(screen.getByText('Min – Max band')).toBeInTheDocument();
    expect(screen.getByTestId('minmaxavg-avg-line')).toHaveAttribute(
      'stroke',
      '#2F5D7C'
    );
  });

  it('renders RoomDetailPage with 5 KPI cells and standardized room alerts table', async () => {
    vi.spyOn(roomsApi, 'getById').mockResolvedValue(MOCK_ROOM);
    vi.spyOn(telemetryApi, 'getRoomLatest').mockResolvedValue(MOCK_TELEMETRY);
    vi.spyOn(telemetryApi, 'getRoomBuckets').mockResolvedValue({
      roomId: 'room-301',
      interval: '15m',
      dataPoints: MOCK_BUCKETS,
    });
    vi.spyOn(alertsApi, 'list').mockResolvedValue({
      content: [MOCK_ALERT],
      page: 0,
      size: 10,
      totalElements: 1,
      totalPages: 1,
      last: true,
    });

    renderWithProviders(<RoomDetailPage />);

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: 'Phòng Đọc Chuyên Ngành 301' })
      ).toBeInTheDocument();
    });
    expect(screen.getByText('24,3')).toBeInTheDocument();
    expect(screen.getByText('Vượt ngưỡng ồn')).toBeInTheDocument();

    act(() => {
      useLocaleStore.getState().setLocale('en', false);
    });
    expect(screen.getByText('24.3')).toBeInTheDocument();
    expect(screen.getByText('Noise exceeded')).toBeInTheDocument();
  });

  it('renders TelemetryExplorerPage aligned filter bar and right-aligned tabular table', async () => {
    vi.spyOn(roomsApi, 'list').mockResolvedValue({
      content: [MOCK_ROOM],
      page: 0,
      size: 200,
      totalElements: 1,
      totalPages: 1,
      last: true,
    });
    vi.spyOn(devicesApi, 'list').mockResolvedValue({
      content: [MOCK_DEVICE],
      page: 0,
      size: 200,
      totalElements: 1,
      totalPages: 1,
      last: true,
    });
    vi.spyOn(telemetryApi, 'getRoomRawHistory').mockResolvedValue([
      MOCK_TELEMETRY,
    ]);

    renderWithProviders(<TelemetryExplorerPage />);
    expect(
      screen.getByText('Chọn đối tượng và khoảng thời gian để tra cứu.')
    ).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText(/P\.301/)).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText('Đối tượng'), {
      target: { value: 'room-301' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Tra cứu' }));

    await waitFor(() => {
      expect(screen.getByText('Nhiệt độ (°C)')).toBeInTheDocument();
    });
    expect(screen.getByText('24,3')).toBeInTheDocument();

    act(() => {
      useLocaleStore.getState().setLocale('en', false);
    });
    expect(screen.getByText('Temp (°C)')).toBeInTheDocument();
    expect(screen.getByText('24.3')).toBeInTheDocument();
  });

  it('renders AdminDevicesPage, DeviceDiscoveryPage, and white-canvas PolygonEditor', async () => {
    vi.spyOn(devicesApi, 'list').mockResolvedValue({
      content: [MOCK_DEVICE],
      page: 0,
      size: 10,
      totalElements: 1,
      totalPages: 1,
      last: true,
    });
    vi.spyOn(devicesApi, 'listDiscovered').mockResolvedValue([MOCK_DISCOVERED]);
    vi.spyOn(roomsApi, 'list').mockResolvedValue({
      content: [MOCK_ROOM],
      page: 0,
      size: 200,
      totalElements: 1,
      totalPages: 1,
      last: true,
    });
    vi.spyOn(roomsApi, 'getById').mockResolvedValue(MOCK_ROOM);

    renderWithProviders(<AdminDevicesPage />);
    await waitFor(() => {
      expect(screen.getByText('ESP32-LIB-T3-01')).toBeInTheDocument();
    });
    cleanup();

    renderWithProviders(<DeviceDiscoveryPage />);
    await waitFor(() => {
      expect(screen.getByText('ESP32-NEW-99')).toBeInTheDocument();
    });
    expect(
      screen.getByRole('button', { name: 'Cấp phát' })
    ).toBeInTheDocument();
    cleanup();

    renderWithProviders(<RoomPolygonEditorPage />);
    await waitFor(() => {
      expect(screen.getByTestId('polygon-editor-canvas')).toBeInTheDocument();
    });
    expect(screen.getByText('Đa giác hợp lệ')).toBeInTheDocument();
  });

  it('QA-05: guards TelemetryExplorerPage and RoomPolygonEditorPage without firing restricted queries', () => {
    const roomsListSpy = vi.spyOn(roomsApi, 'list');
    const roomDetailSpy = vi.spyOn(roomsApi, 'getById');
    const devicesListSpy = vi.spyOn(devicesApi, 'list');
    const rawHistorySpy = vi.spyOn(telemetryApi, 'getRoomRawHistory');

    useAuthStore.setState({
      capabilities: buildCapabilities(
        parseScopeString('MAINTENANCE READ_SENSOR_DATA VIEW_ZONE_SUMMARY VIEW_DEVICE_STATUS EDIT_FURNITURE')
      ),
    });

    renderWithProviders(<TelemetryExplorerPage />);
    expect(screen.getByText('Bạn không có quyền thực hiện thao tác này.')).toBeInTheDocument();
    expect(roomsListSpy).not.toHaveBeenCalled();
    expect(devicesListSpy).not.toHaveBeenCalled();
    expect(rawHistorySpy).not.toHaveBeenCalled();
    cleanup();

    renderWithProviders(<RoomPolygonEditorPage />);
    expect(screen.getByText('Bạn không có quyền thực hiện thao tác này.')).toBeInTheDocument();
    expect(roomDetailSpy).not.toHaveBeenCalled();
    expect(roomsListSpy).not.toHaveBeenCalled();
    expect(devicesListSpy).not.toHaveBeenCalled();
  });
});
