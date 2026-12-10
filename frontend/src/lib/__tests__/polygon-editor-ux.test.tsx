import '@testing-library/jest-dom/vitest';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import RoomPolygonEditorPage from '@/app/(protected)/admin/rooms/[id]/polygon/page';
import { ToastProvider } from '@/components/ui/primitives';
import { useAuthStore } from '@/features/auth/store';
import { devicesApi } from '@/features/devices/api';
import { roomsApi } from '@/features/rooms/api';
import {
  computeRoomWallDistancesMeters,
  getRoomBoundsMeters,
  roomLocalMetersToNormalized,
  snapNormalizedToMeters,
} from '@/lib/floorplan/coords';
import { buildCapabilities } from '@/lib/rbac/capabilities';
import { parseScopeString } from '@/lib/rbac/scope-parser';
import type { DeviceResponse, Point2D, RoomResponse } from '@/types/api';

const routerPushMock = vi.fn();
const routerBackMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: routerPushMock,
    replace: vi.fn(),
    back: routerBackMock,
    prefetch: vi.fn(),
  }),
  useParams: () => ({ id: 'room-411' }),
  usePathname: () => '/admin/rooms/room-411/polygon',
  useSearchParams: () => new URLSearchParams(),
}));

const POLY_411: Point2D[] = [
  { x: 0.301, y: 0.008 },
  { x: 0.699, y: 0.008 },
  { x: 0.699, y: 0.32 },
  { x: 0.301, y: 0.32 },
];

const MOCK_ROOM_411: RoomResponse = {
  id: 'room-411',
  code: 'TQB_411',
  name: 'Phòng Đọc Chuyên Ngành 411 (570.57 m²)',
  floor: 4,
  zoneId: 'ZONE_A',
  capacity: 200,
  type: 'STUDY_ROOM',
  boundaryPolygon: POLY_411,
};

const MOCK_DEVICES_411: DeviceResponse[] = [
  {
    id: 'dev-1',
    name: 'Sensor Tây Bắc 411',
    hardwareId: 'ESP32_TQB_411_NW',
    zoneId: 'ZONE_A',
    roomId: 'room-411',
    deviceType: 'ESP32_ENV_NODE',
    active: true,
    posX: 0.35,
    posY: 0.082,
    online: true,
    connectionState: 'ONLINE',
    lastSeenAt: null,
    lastOfflineAt: null,
  },
  {
    id: 'dev-2',
    name: 'Sensor Đông Nam 411',
    hardwareId: 'ESP32_TQB_411_SE',
    zoneId: 'ZONE_A',
    roomId: 'room-411',
    deviceType: 'ESP32_ENV_NODE',
    active: true,
    posX: 0.65,
    posY: 0.242,
    online: true,
    connectionState: 'ONLINE',
    lastSeenAt: null,
    lastOfflineAt: null,
  },
];

function renderEditor() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <RoomPolygonEditorPage />
      </ToastProvider>
    </QueryClientProvider>
  );
}

describe('Polygon & Sensor Editor UX Redesign', () => {
  beforeEach(() => {
    routerPushMock.mockReset();
    routerBackMock.mockReset();
    useAuthStore.setState({
      capabilities: buildCapabilities(
        parseScopeString(
          'ADMIN MANAGE_ROOMS MANAGE_DEVICES VIEW_DEVICE_STATUS VIEW_ALL_ZONES'
        )
      ),
    });
    vi.spyOn(roomsApi, 'getById').mockResolvedValue(MOCK_ROOM_411);
    vi.spyOn(roomsApi, 'list').mockResolvedValue({
      content: [MOCK_ROOM_411],
      page: 0,
      size: 200,
      totalElements: 1,
      totalPages: 1,
      last: true,
    });
    vi.spyOn(devicesApi, 'list').mockResolvedValue({
      content: MOCK_DEVICES_411,
      page: 0,
      size: 200,
      totalElements: 2,
      totalPages: 1,
      last: true,
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('computes accurate 4-wall ray distances for rectangular and T-shaped rooms', () => {
    const rectDist = computeRoomWallDistancesMeters(
      { x: 0.35, y: 0.082 },
      POLY_411
    );
    const bounds411 = getRoomBoundsMeters(POLY_411)!;
    expect(rectDist.inside).toBe(true);
    expect(rectDist.west.distanceM + rectDist.east.distanceM).toBeCloseTo(
      bounds411.widthM,
      1
    );
    expect(rectDist.north.distanceM + rectDist.south.distanceM).toBeCloseTo(
      bounds411.depthM,
      1
    );

    const tPoly: Point2D[] = [
      { x: 0.3, y: 0.05 },
      { x: 0.7, y: 0.05 },
      { x: 0.7, y: 0.25 },
      { x: 0.6, y: 0.25 },
      { x: 0.6, y: 0.45 },
      { x: 0.4, y: 0.45 },
      { x: 0.4, y: 0.25 },
      { x: 0.3, y: 0.25 },
    ];
    const stemDist = computeRoomWallDistancesMeters({ x: 0.5, y: 0.35 }, tPoly);
    expect(stemDist.inside).toBe(true);
    expect(stemDist.west.hitNorm.x).toBeCloseTo(0.4, 3);
    expect(stemDist.east.hitNorm.x).toBeCloseTo(0.6, 3);

    const outDist = computeRoomWallDistancesMeters({ x: 0.1, y: 0.1 }, POLY_411);
    expect(outDist.inside).toBe(false);

    const snapped = snapNormalizedToMeters({ x: 0.352, y: 0.085 }, 0.25, POLY_411);
    expect(snapped.x).toBeGreaterThanOrEqual(0.301);
    expect(snapped.y).toBeGreaterThanOrEqual(0.008);
  });

  it('renders 4-sided canvas margin, hover-only sensor labels, zoom/fullscreen controls, meter inputs, drag alignment guides, and exit dialog', async () => {
    const updateDeviceSpy = vi
      .spyOn(devicesApi, 'update')
      .mockResolvedValue(MOCK_DEVICES_411[0]);

    renderEditor();

    const canvas = await screen.findByTestId('polygon-editor-canvas');
    const viewBoxParts = (canvas.getAttribute('viewBox') ?? '')
      .split(/\s+/)
      .map(Number);
    expect(viewBoxParts[0]).toBeLessThan(0);
    expect(viewBoxParts[1]).toBeLessThan(0);
    expect(viewBoxParts[2]).toBeGreaterThan(1000);
    expect(viewBoxParts[3]).toBeGreaterThan(753);

    expect(
      screen.queryByTestId('polygon-sensor-hover-label')
    ).not.toBeInTheDocument();
    expect(canvas.querySelectorAll('text').length).toBeLessThanOrEqual(8);

    const pin1 = screen.getByTestId('polygon-sensor-pin-dev-1');
    fireEvent.pointerEnter(pin1);
    const hoverLabel = screen.getByTestId('polygon-sensor-hover-label');
    expect(hoverLabel).toHaveTextContent('ESP32_TQB_411_NW');
    expect(hoverLabel).toHaveTextContent('Tây');
    expect(hoverLabel).toHaveTextContent('Bắc');

    fireEvent.pointerLeave(pin1);
    expect(
      screen.queryByTestId('polygon-sensor-hover-label')
    ).not.toBeInTheDocument();

    expect(screen.getByTestId('polygon-zoom-scale')).toHaveTextContent('1.00x');
    fireEvent.click(screen.getByTestId('polygon-zoom-in'));
    expect(screen.getByTestId('polygon-zoom-scale')).toHaveTextContent('1.35x');
    fireEvent.click(screen.getByTestId('polygon-zoom-fit'));
    expect(
      Number(screen.getByTestId('polygon-editor-canvas').getAttribute('data-zoom-scale'))
    ).toBeGreaterThan(1.5);
    fireEvent.click(screen.getByTestId('polygon-zoom-reset'));
    expect(screen.getByTestId('polygon-zoom-scale')).toHaveTextContent('1.00x');

    fireEvent.click(screen.getByTestId('polygon-fullscreen-toggle'));
    await waitFor(() => {
      expect(screen.getByTestId('polygon-canvas-frame')).toHaveAttribute(
        'data-fullscreen',
        'true'
      );
    });
    fireEvent.click(screen.getByTestId('polygon-fullscreen-toggle'));
    await waitFor(() => {
      expect(screen.getByTestId('polygon-canvas-frame')).toHaveAttribute(
        'data-fullscreen',
        'false'
      );
    });

    expect(screen.queryByText(/0–1/)).not.toBeInTheDocument();
    expect(screen.getByText('Cách tường Tây (m)')).toBeInTheDocument();
    expect(screen.getByText('Cách tường Bắc (m)')).toBeInTheDocument();
    expect(screen.getByTestId('polygon-sensor-wall-summary')).toHaveTextContent(
      'Tây'
    );
    expect(screen.getByTestId('polygon-sensor-wall-summary')).toHaveTextContent(
      'Đông'
    );
    expect(screen.getByTestId('polygon-sensor-wall-summary')).toHaveTextContent(
      'Bắc'
    );
    expect(screen.getByTestId('polygon-sensor-wall-summary')).toHaveTextContent(
      'Nam'
    );

    fireEvent.click(screen.getByRole('button', { name: 'Đặt cảm biến' }));
    const rectSpy = vi
      .spyOn(canvas, 'getBoundingClientRect')
      .mockReturnValue({
        left: 0,
        top: 0,
        width: 1144,
        height: 881,
        right: 1144,
        bottom: 881,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      });

    fireEvent.pointerDown(pin1, { clientX: 422, clientY: 126, pointerId: 1 });
    fireEvent.pointerMove(canvas, { clientX: 520, clientY: 180, pointerId: 1 });

    expect(screen.getByTestId('sensor-alignment-guides')).toBeInTheDocument();
    expect(screen.getByTestId('guide-dist-west')).toHaveTextContent('Tây');
    expect(screen.getByTestId('guide-dist-east')).toHaveTextContent('Đông');
    expect(screen.getByTestId('guide-dist-north')).toHaveTextContent('Bắc');
    expect(screen.getByTestId('guide-dist-south')).toHaveTextContent('Nam');

    fireEvent.pointerUp(canvas, { pointerId: 1 });
    expect(
      screen.queryByTestId('sensor-alignment-guides')
    ).not.toBeInTheDocument();
    rectSpy.mockRestore();

    const westInput = screen.getByTestId('polygon-sensor-west-input');
    const northInput = screen.getByTestId('polygon-sensor-north-input');
    fireEvent.change(westInput, { target: { value: '5.0' } });
    fireEvent.change(northInput, { target: { value: '4.0' } });

    const expectedNorm = roomLocalMetersToNormalized(5.0, 4.0, POLY_411);
    fireEvent.click(screen.getByRole('button', { name: 'Lưu vị trí cảm biến' }));
    await waitFor(() => {
      expect(updateDeviceSpy).toHaveBeenCalledWith(
        'dev-1',
        expect.objectContaining({
          posX: expect.closeTo(expectedNorm.x, 3),
          posY: expect.closeTo(expectedNorm.y, 3),
        })
      );
    });

    fireEvent.click(screen.getByTestId('polygon-exit-btn'));
    expect(screen.getByTestId('polygon-exit-dialog')).toBeInTheDocument();
    const cancelBtn = screen.getByTestId('polygon-exit-cancel-btn');
    const confirmBtn = screen.getByTestId('polygon-exit-confirm-btn');
    expect(cancelBtn).toHaveTextContent('Hủy');
    expect(confirmBtn).toHaveTextContent('Thoát');

    fireEvent.click(cancelBtn);
    expect(screen.queryByTestId('polygon-exit-dialog')).not.toBeInTheDocument();
    expect(routerBackMock).not.toHaveBeenCalled();
    expect(routerPushMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('polygon-exit-btn'));
    fireEvent.click(screen.getByTestId('polygon-exit-confirm-btn'));
    expect(routerBackMock.mock.calls.length + routerPushMock.mock.calls.length).toBe(
      1
    );
  });
});
