import '@testing-library/jest-dom/vitest';
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/components/ui/primitives';
import AdminRoomsPage from '@/app/(protected)/admin/rooms/page';
import {
  resolveRoomPolygon,
  resolveRoomPreset,
} from '@/config/tqb-floorplan-presets';
import { useAuthStore } from '@/features/auth/store';
import { roomsApi } from '@/features/rooms/api';
import { useLocaleStore } from '@/i18n';
import { MESSAGES_VI as viDict } from '@/i18n/vi';
import { buildCapabilities } from '@/lib/rbac/capabilities';
import { parseScopeString } from '@/lib/rbac/scope-parser';
import type { RoomCreationRequest, RoomResponse } from '@/types/api';

const pushMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: pushMock,
    replace: vi.fn(),
    back: vi.fn(),
    prefetch: vi.fn(),
  }),
  usePathname: () => '/admin/rooms',
  useSearchParams: () => new URLSearchParams(),
}));

function renderAdminRoomsPage() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: 0 },
      mutations: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <AdminRoomsPage />
      </ToastProvider>
    </QueryClientProvider>
  );
}

async function openCreateModal() {
  const addButton = await screen.findByRole('button', {
    name: viDict.rooms.addRoom,
  });
  fireEvent.click(addButton);

  await screen.findByRole('dialog');
}

function fillRequiredCreateFields(
  code = 'TQB_901',
  floor = '3',
  name = 'Phòng Tự Học Mới 901'
) {
  const codeInput = document.getElementById('room-code') as HTMLInputElement | null;
  const floorInput = document.getElementById('room-floor') as HTMLInputElement | null;
  const nameInput = document.getElementById('room-name') as HTMLInputElement | null;

  expect(codeInput).not.toBeNull();
  expect(floorInput).not.toBeNull();
  expect(nameInput).not.toBeNull();

  fireEvent.change(codeInput!, { target: { value: code } });
  fireEvent.change(floorInput!, { target: { value: floor } });
  fireEvent.change(nameInput!, { target: { value: name } });
}

describe('Room Creation — Floorplan Presets, Optional Thresholds & Redirect', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    pushMock.mockReset();
    useLocaleStore.setState({ locale: 'vi', hydrated: true });
    useAuthStore.setState({
      accessToken: 'test-token',
      refreshToken: 'test-refresh',
      user: {
        id: 'admin-1',
        username: 'admin',
        active: true,
        roles: [
          {
            name: 'ADMIN',
            description: 'System Administrator',
            permissions: [],
          },
        ],
        assignedZones: [],
      },
      capabilities: buildCapabilities(parseScopeString('ROLE_ADMIN MANAGE_ZONES')),
      hydrated: true,
      isKioskSession: false,
    });

    vi.spyOn(roomsApi, 'list').mockResolvedValue({
      content: [],
      page: 0,
      size: 100,
      totalElements: 0,
      totalPages: 1,
      last: true,
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('does not apply modulo fallback preset to unmapped custom rooms on any floor', () => {
    for (const floor of [0, 1, 2, 3, 4, 5]) {
      for (const indexOnFloor of [0, 1, 2, 5]) {
        const customRoom: RoomResponse = {
          id: `custom-${floor}-${indexOnFloor}`,
          code: `CUSTOM_${floor}9${indexOnFloor}`,
          name: `Phòng Thử Nghiệm ${floor}9${indexOnFloor}`,
          floor,
          type: 'STUDY_ROOM',
          capacity: 32,
          targetComfortScore: 80,
        };
        expect(resolveRoomPreset(customRoom, indexOnFloor)).toBeNull();
        expect(resolveRoomPolygon(customRoom, indexOnFloor)).toBeNull();
      }
    }

    const mappedPresetRoom: RoomResponse = {
      id: 'mapped-301',
      code: 'TQB_301',
      name: 'Phòng Đọc Đa Phương Tiện 301',
      floor: 3,
      type: 'STUDY_ROOM',
      capacity: 60,
      targetComfortScore: 85,
    };
    expect(resolveRoomPreset(mappedPresetRoom, 0)).not.toBeNull();
    expect(resolveRoomPolygon(mappedPresetRoom, 0)?.length).toBeGreaterThanOrEqual(3);

    const customWithBoundary: RoomResponse = {
      id: 'custom-drawn',
      code: 'CUSTOM_399',
      name: 'Phòng Mới Có Polygon',
      floor: 3,
      type: 'STUDY_ROOM',
      boundaryPolygon: [
        { x: 0.1, y: 0.1 },
        { x: 0.4, y: 0.1 },
        { x: 0.4, y: 0.4 },
        { x: 0.1, y: 0.4 },
      ],
    };
    expect(resolveRoomPreset(customWithBoundary, 0)).toBeNull();
    expect(resolveRoomPolygon(customWithBoundary, 0)).toEqual(
      customWithBoundary.boundaryPolygon
    );
  });

  it('keeps thresholds collapsed by default and omits thresholds when creating with default settings', async () => {
    const createSpy = vi.spyOn(roomsApi, 'create').mockResolvedValue({
      id: 'room-new-1',
      code: 'TQB_901',
      floor: 3,
      name: 'Phòng Tự Học Mới 901',
      type: 'STUDY_ROOM',
      capacity: 40,
      targetComfortScore: 80,
    });

    renderAdminRoomsPage();
    await openCreateModal();

    expect(document.getElementById('th-noise-avg')).toBeNull();
    expect(
      screen.getByText(new RegExp(viDict.rooms.form.thresholdsDefaultSummary))
    ).toBeInTheDocument();

    fillRequiredCreateFields('TQB_901', '3', 'Phòng Tự Học Mới 901');
    fireEvent.click(
      screen.getByRole('button', { name: viDict.rooms.createSubmit })
    );

    await waitFor(() => expect(createSpy).toHaveBeenCalledTimes(1));
    const submittedPayload = createSpy.mock.calls[0]?.[0] as RoomCreationRequest;
    expect(submittedPayload.code).toBe('TQB_901');
    expect(submittedPayload.floor).toBe(3);
    expect(submittedPayload.thresholds).toBeUndefined();
    expect(pushMock).not.toHaveBeenCalled();
  });

  it('syncs defaults when switching RoomType and includes thresholds once edited', async () => {
    const createSpy = vi.spyOn(roomsApi, 'create').mockResolvedValue({
      id: 'room-new-2',
      code: 'KHO_405',
      floor: 4,
      name: 'Kho Lưu Trữ 405',
      type: 'BOOK_STORAGE',
      capacity: 40,
      targetComfortScore: 80,
    });

    renderAdminRoomsPage();
    await openCreateModal();

    const thresholdsToggle = screen.getByRole('button', {
      name: new RegExp(viDict.rooms.form.thresholdsTitle),
    });
    fireEvent.click(thresholdsToggle);

    expect(screen.getByTestId('th-humidity-study-room-note')).toBeInTheDocument();
    expect(document.getElementById('th-hum-min')).toBeNull();

    const roomTypeSelect = document.getElementById('room-type') as HTMLSelectElement;
    fireEvent.change(roomTypeSelect, { target: { value: 'BOOK_STORAGE' } });

    const humMinInput = document.getElementById('th-hum-min') as HTMLInputElement;
    const humMaxInput = document.getElementById('th-hum-max') as HTMLInputElement;
    expect(humMinInput).not.toBeNull();
    expect(humMaxInput).not.toBeNull();
    expect(Number(humMinInput.value)).toBeGreaterThan(0);
    expect(Number(humMaxInput.value)).toBeGreaterThan(Number(humMinInput.value));
    expect(
      screen.getByText(new RegExp(viDict.rooms.form.thresholdsDefaultSummary))
    ).toBeInTheDocument();

    const noiseAvgInput = document.getElementById('th-noise-avg') as HTMLInputElement;
    fireEvent.change(noiseAvgInput, { target: { value: '52' } });
    expect(
      screen.getByText(new RegExp(viDict.rooms.form.thresholdsCustomSummary))
    ).toBeInTheDocument();

    fillRequiredCreateFields('KHO_405', '4', 'Kho Lưu Trữ 405');
    fireEvent.click(
      screen.getByRole('button', { name: viDict.rooms.createSubmit })
    );

    await waitFor(() => expect(createSpy).toHaveBeenCalledTimes(1));
    const submittedPayload = createSpy.mock.calls[0]?.[0] as RoomCreationRequest;
    expect(submittedPayload.type).toBe('BOOK_STORAGE');
    expect(submittedPayload.thresholds).toBeDefined();
    expect(submittedPayload.thresholds?.noiseAvgMax).toBe(52);
    expect(submittedPayload.thresholds?.humidityMin).toBe(Number(humMinInput.value));
    expect(submittedPayload.thresholds?.humidityMax).toBe(Number(humMaxInput.value));
  });

  it('blocks submit when custom noise thresholds are inconsistent (avg >= peak)', async () => {
    const createSpy = vi.spyOn(roomsApi, 'create').mockResolvedValue({
      id: 'never-created',
      code: 'BAD_99',
      floor: 2,
      name: 'Invalid Threshold Room',
    });

    renderAdminRoomsPage();
    await openCreateModal();

    fireEvent.click(
      screen.getByRole('button', {
        name: new RegExp(viDict.rooms.form.thresholdsTitle),
      })
    );
    fireEvent.change(document.getElementById('th-noise-avg')!, {
      target: { value: '75' },
    });
    fireEvent.change(document.getElementById('th-noise-peak')!, {
      target: { value: '70' },
    });

    fillRequiredCreateFields('BAD_99', '2', 'Invalid Threshold Room');
    fireEvent.click(
      screen.getByRole('button', { name: viDict.rooms.createSubmit })
    );

    await screen.findByText(viDict.rooms.form.invalidNoiseThresholds);
    expect(createSpy).not.toHaveBeenCalled();
  });

  it('creates room and redirects to polygon editor when clicking Create & draw floorplan', async () => {
    const createSpy = vi.spyOn(roomsApi, 'create').mockResolvedValue({
      id: 'room-new-42',
      code: 'NEW_402',
      floor: 4,
      name: 'Phòng Mới 402',
      type: 'STUDY_ROOM',
      capacity: 40,
      targetComfortScore: 80,
    });

    renderAdminRoomsPage();
    await openCreateModal();

    fillRequiredCreateFields('NEW_402', '4', 'Phòng Mới 402');
    fireEvent.click(
      screen.getByRole('button', { name: viDict.rooms.createAndDrawSubmit })
    );

    await waitFor(() => expect(createSpy).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(pushMock).toHaveBeenCalledWith('/admin/rooms/room-new-42/polygon')
    );
  });
});
