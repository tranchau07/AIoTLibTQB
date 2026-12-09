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
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import FloorplanPage from '@/app/(protected)/floorplan/page';
import KioskLobbyPage from '@/app/kiosk/page';
import { ToastProvider } from '@/components/ui/primitives';
import { alertsApi } from '@/features/alerts/api';
import { useAuthStore } from '@/features/auth/store';
import { devicesApi } from '@/features/devices/api';
import { roomsApi } from '@/features/rooms/api';
import { telemetryApi } from '@/features/telemetry/api';
import { useLocaleStore } from '@/i18n';
import { buildCapabilities } from '@/lib/rbac/capabilities';
import { parseScopeString } from '@/lib/rbac/scope-parser';
import { stompManager } from '@/lib/realtime/stomp-client';
import type {
  PublicRoomStatusResponse,
  RoomResponse,
  TelemetryResponse,
  TelemetrySummaryResponse,
} from '@/types/api';

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    back: vi.fn(),
    prefetch: vi.fn(),
  }),
  usePathname: () => '/floorplan',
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

function makeRoom(
  id: string,
  code: string,
  floor: number,
  name: string,
  type: RoomResponse['type'] = 'STUDY_ROOM'
): RoomResponse {
  return {
    id,
    code,
    floor,
    name,
    type,
    capacity: 45,
    targetComfortScore: 78,
  };
}

function makeTelemetry(
  roomId: string,
  overall: number,
  noiseAvg = 44,
  timestamp = new Date().toISOString()
): TelemetryResponse {
  return {
    id: `tel-${roomId}`,
    timestamp,
    metadata: {
      deviceId: `dev-${roomId}`,
      hardwareId: `ESP32-${roomId}`,
      roomId,
    },
    comfortScore: {
      overall,
      grade: overall >= 75 ? 'Gold' : overall >= 60 ? 'Silver' : 'Poor',
      acousticScore: overall,
      airScore: overall,
      thermalScore: overall,
      lightScore: overall,
    },
    acoustics: { noiseAvg, noisePeak: noiseAvg + 6 },
    environment: { temperature: 24.2, humidity: 52, lux: 420 },
    airQuality: { pm1_0: 8, pm2_5: 14, pm4_0: 17, pm10: 20 },
    wifiRssi: -52,
  };
}

function makePublicStatus(
  room: RoomResponse,
  overall: number,
  noiseAvg: number,
  timestamp?: string
): PublicRoomStatusResponse {
  const tel = makeTelemetry(room.id, overall, noiseAvg, timestamp);
  return {
    id: room.id,
    code: room.code,
    name: room.name,
    floor: room.floor,
    capacity: room.capacity,
    type: room.type,
    boundaryPolygon: room.boundaryPolygon,
    timestamp: tel.timestamp,
    comfortScore: tel.comfortScore,
    acoustics: tel.acoustics,
    environment: tel.environment,
    airQuality: tel.airQuality,
  };
}

function makeClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: 0 },
    },
  });
}

describe('Phase 6 — White-Background Floorplan Map & Light Asymmetric Kiosk', () => {
  const roomFloor0 = makeRoom('r-001', 'TQB_001', 0, 'Sảnh tầng trệt 001', 'CIRCULATION_HALL');
  const roomFloor3A = makeRoom('r-301', 'TQB_301', 3, 'Phòng Đọc Đa Phương Tiện 301');
  const roomFloor3B = makeRoom('r-302', 'TQB_302', 3, 'Phòng Đọc Lớn Cánh Tây 302');

  beforeEach(() => {
    vi.restoreAllMocks();
    useLocaleStore.setState({ locale: 'vi', hydrated: true });

    vi.spyOn(stompManager, 'activate').mockImplementation(() => {});
    vi.spyOn(stompManager, 'deactivate').mockImplementation(() => {});
    vi.spyOn(stompManager, 'subscribeRoom').mockImplementation(() => () => {});
    vi.spyOn(stompManager, 'onAlert').mockImplementation(() => () => {});
    vi.spyOn(stompManager, 'onConnectionChange').mockImplementation((cb) => {
      cb(true);
      return () => {};
    });
    vi.spyOn(stompManager, 'isConnected').mockReturnValue(true);

    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => {
      return {
        canvas: document.createElement('canvas'),
        clearRect: vi.fn(),
        fillRect: vi.fn(),
        strokeRect: vi.fn(),
        beginPath: vi.fn(),
        closePath: vi.fn(),
        moveTo: vi.fn(),
        lineTo: vi.fn(),
        arc: vi.fn(),
        ellipse: vi.fn(),
        rect: vi.fn(),
        fill: vi.fn(),
        stroke: vi.fn(),
        clip: vi.fn(),
        save: vi.fn(),
        restore: vi.fn(),
        translate: vi.fn(),
        scale: vi.fn(),
        rotate: vi.fn(),
        setLineDash: vi.fn(),
        fillText: vi.fn(),
        strokeText: vi.fn(),
        measureText: () => ({ width: 40 }),
        createLinearGradient: () => ({ addColorStop: vi.fn() }),
        createRadialGradient: () => ({ addColorStop: vi.fn() }),
        createImageData: (w: number, h: number) =>
          ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }) as ImageData,
        putImageData: vi.fn(),
        drawImage: vi.fn(),
        setTransform: vi.fn(),
      } as unknown as CanvasRenderingContext2D;
    });

    const summaryPayload: TelemetrySummaryResponse = {
      totalRooms: 3,
      optimalRoomsCount: 2,
      averageComfortScore: 81.5,
      overallGrade: 'Gold',
      bestRoom: {
        roomId: 'r-301',
        roomName: 'TQB_301',
        comfortScore: 91,
        grade: 'Gold',
        temperature: 23.5,
        humidity: 50,
        noiseAvg: 41,
        pm25: 11,
        bottleneckReason: null,
      },
      attentionRoom: null,
      worstRoom: {
        roomId: 'r-302',
        roomName: 'TQB_302',
        comfortScore: 76,
        grade: 'Gold',
        temperature: 24.8,
        humidity: 54,
        noiseAvg: 48,
        pm25: 15,
        bottleneckReason: null,
      },
    };

    vi.spyOn(roomsApi, 'list').mockResolvedValue({
      content: [roomFloor0, roomFloor3A, roomFloor3B],
      totalElements: 3,
      totalPages: 1,
      size: 50,
      page: 0,
      last: true,
    });
    vi.spyOn(roomsApi, 'listPublic').mockResolvedValue([
      makePublicStatus(roomFloor0, 80, 44),
      makePublicStatus(roomFloor3A, 91, 41),
      makePublicStatus(roomFloor3B, 76, 48),
    ]);
    vi.spyOn(alertsApi, 'list').mockResolvedValue({
      content: [],
      totalElements: 0,
      totalPages: 1,
      size: 50,
      page: 0,
      last: true,
    });
    vi.spyOn(devicesApi, 'list').mockResolvedValue({
      content: [],
      totalElements: 0,
      totalPages: 1,
      size: 50,
      page: 0,
      last: true,
    });
    vi.spyOn(telemetryApi, 'getOverviewSummary').mockResolvedValue(summaryPayload);
    vi.spyOn(telemetryApi, 'getRoomLatest').mockImplementation(async (roomId: string) =>
      roomId === 'r-301' ? makeTelemetry('r-301', 91, 41) : makeTelemetry(roomId, 76, 48)
    );
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders /floorplan with single 36px floor+metric bar, Floor 0 preserved, bottom-left legend & EN toggle', async () => {
    useAuthStore.setState({
      accessToken: 'tok-mgr',
      refreshToken: 'ref-mgr',
      user: {
        id: 'u-mgr',
        username: 'quanly.tqb',
        active: true,
        email: 'mgr@tqb.edu.vn',
        roles: [
          {
            name: 'ZONE_MANAGER',
            description: 'Manager',
            permissions: [],
          },
        ],
        assignedZones: ['FLOOR:0', 'FLOOR:3'],
      },
      capabilities: buildCapabilities(
        parseScopeString('ZONE_MANAGER VIEW_DASHBOARD VIEW_ALERTS')
      ),
      hydrated: true,
      isKioskSession: false,
    });

    const qc = makeClient();
    render(
      <QueryClientProvider client={qc}>
        <ToastProvider>
          <FloorplanPage />
        </ToastProvider>
      </QueryClientProvider>
    );

    const floorGroup = await screen.findByRole('group', { name: 'Chọn tầng' });
    expect(
      await within(floorGroup).findByRole('button', { name: 'Tầng 0' })
    ).toBeInTheDocument();
    expect(within(floorGroup).getByRole('button', { name: 'Tầng 3' })).toBeInTheDocument();

    const metricGroup = screen.getByRole('group', { name: 'Chọn lớp chỉ số' });
    expect(floorGroup.parentElement).toBe(metricGroup.parentElement);
    expect(floorGroup.parentElement?.className).toContain('h-9');

    const legend = screen.getByTestId('floorplan-legend');
    expect(legend.className).toContain('lg:bottom-3');
    expect(legend.className).toContain('lg:left-3');
    expect(legend.parentElement?.className).toContain('bg-[#FFFFFF]');

    await act(async () => {
      useLocaleStore.setState({ locale: 'en', hydrated: true });
    });
    await waitFor(() => {
      expect(screen.getByRole('group', { name: 'Select floor' })).toBeInTheDocument();
      expect(screen.getByText('Library Comfort Score (LCS)')).toBeInTheDocument();
    });
  });

  it('renders /kiosk with light asymmetric layout, Floor 0 preserved, interactive VN|EN toggle, and zero instruction box', async () => {
    useAuthStore.setState({
      accessToken: null,
      refreshToken: null,
      user: null,
      capabilities: buildCapabilities(parseScopeString('')),
      hydrated: true,
      isKioskSession: false,
    });

    const qc = makeClient();
    const { container } = render(
      <QueryClientProvider client={qc}>
        <ToastProvider>
          <KioskLobbyPage />
        </ToastProvider>
      </QueryClientProvider>
    );

    const main = container.querySelector('main');
    expect(main).toHaveClass('bg-page', 'text-ink');
    expect(container.innerHTML).not.toContain('bg-slate-950');
    expect(container.innerHTML).not.toContain('bg-slate-900');

    const floor0Btn = await screen.findByTestId('kiosk-floor-btn-0');
    expect(floor0Btn).toHaveTextContent('Tầng 0');

    const bestCard = screen.getByTestId('kiosk-best-room-card');
    expect(bestCard.querySelector('.text-hero')).not.toBeNull();
    expect(screen.getByTestId('kiosk-overview-card')).toBeInTheDocument();
    expect(screen.getByTestId('kiosk-floor-rooms-list')).toBeInTheDocument();
    expect(screen.queryByText(/Hướng dẫn/i)).toBeNull();
    expect(screen.queryByText(/ISA-101/i)).toBeNull();

    fireEvent.click(screen.getByTestId('kiosk-locale-en'));
    await waitFor(() => {
      expect(screen.getByTestId('kiosk-floor-btn-0')).toHaveTextContent('Floor 0');
      expect(bestCard).toHaveTextContent('Best room right now');
    });

    fireEvent.click(screen.getByTestId('kiosk-locale-vi'));
    await waitFor(() => {
      expect(screen.getByTestId('kiosk-floor-btn-0')).toHaveTextContent('Tầng 0');
    });
  });

  it('does not fabricate synthetic telemetry or query private furniture API on /kiosk without session', async () => {
    useAuthStore.setState({
      accessToken: null,
      refreshToken: null,
      user: null,
      capabilities: buildCapabilities(parseScopeString('')),
      hydrated: true,
      isKioskSession: false,
    });

    const getPrivateFurnitureSpy = vi.spyOn(roomsApi, 'getFurniture');
    const getPublicFurnitureSpy = vi.spyOn(roomsApi, 'getPublicFurniture').mockResolvedValue({
      roomId: 'r-301-nodata',
      version: 1,
      items: [],
      auditHistory: [],
    });
    vi.spyOn(roomsApi, 'listPublic').mockResolvedValue([
      {
        id: 'r-301-nodata',
        code: 'TQB_301',
        name: 'Phòng Đọc Chưa Gắn Cảm Biến',
        floor: 3,
        capacity: 60,
        type: 'STUDY_ROOM',
        boundaryPolygon: [
          { x: 0.2, y: 0.2 },
          { x: 0.6, y: 0.2 },
          { x: 0.6, y: 0.5 },
          { x: 0.2, y: 0.5 },
        ],
      },
    ]);

    const qc = makeClient();
    render(
      <QueryClientProvider client={qc}>
        <ToastProvider>
          <KioskLobbyPage />
        </ToastProvider>
      </QueryClientProvider>
    );

    const listSection = await screen.findByTestId('kiosk-floor-rooms-list');
    await waitFor(() => {
      expect(listSection).toHaveTextContent('Phòng Đọc Chưa Gắn Cảm Biến');
      expect(getPublicFurnitureSpy).toHaveBeenCalledWith('r-301-nodata');
    });
    expect(getPrivateFurnitureSpy).not.toHaveBeenCalled();
    expect(listSection).toHaveTextContent('--');
  });

  it('excludes stale rooms from /kiosk best-room ranking and displays stale badge and header connection status', async () => {
    useAuthStore.setState({
      accessToken: null,
      refreshToken: null,
      user: null,
      capabilities: buildCapabilities(parseScopeString('')),
      hydrated: true,
      isKioskSession: false,
    });

    const staleTimestamp = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    const freshTimestamp = new Date().toISOString();

    vi.spyOn(roomsApi, 'listPublic').mockResolvedValue([
      makePublicStatus(roomFloor3A, 96, 38, staleTimestamp),
      makePublicStatus(roomFloor3B, 82, 44, freshTimestamp),
    ]);

    const qc = makeClient();
    render(
      <QueryClientProvider client={qc}>
        <ToastProvider>
          <KioskLobbyPage />
        </ToastProvider>
      </QueryClientProvider>
    );

    const bestCard = await screen.findByTestId('kiosk-best-room-card');
    await waitFor(() => {
      expect(bestCard).toHaveTextContent('TQB_302');
      expect(bestCard).not.toHaveTextContent('TQB_301');
    });
    expect(screen.getByTestId('kiosk-room-stale-r-301')).toBeInTheDocument();
    expect(screen.getByTestId('kiosk-header-connection')).toBeInTheDocument();
  });
});
