import '@testing-library/jest-dom/vitest';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ToastProvider } from '@/components/ui/primitives';
import AdminRolesPage from '@/app/(protected)/admin/roles/page';
import AdminRoomsPage from '@/app/(protected)/admin/rooms/page';
import ProfilePage from '@/app/(protected)/profile/page';
import { useAuthStore } from '@/features/auth/store';
import { iamApi } from '@/features/iam/api';
import { authApi } from '@/features/auth/api';
import { roomsApi } from '@/features/rooms/api';
import {
  sortRoomsBySeverityThenScore,
  type RoomWithTelemetry,
} from '@/features/telemetry/components/DashboardRoomsTable';
import { useLocaleStore } from '@/i18n';
import { parseRoomDisplay, resolveDynamicFloors } from '@/lib/format/roomDisplay';
import { buildCapabilities } from '@/lib/rbac/capabilities';
import { parseScopeString } from '@/lib/rbac/scope-parser';
import type { RoomResponse, TelemetryResponse } from '@/types/api';

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    back: vi.fn(),
    prefetch: vi.fn(),
  }),
  usePathname: () => '/admin/roles',
  useSearchParams: () => new URLSearchParams(),
}));

function makeRoom(id: string, code: string, floor: number, name: string): RoomResponse {
  return {
    id,
    code,
    floor,
    name,
    type: 'STUDY_ROOM',
    capacity: 40,
    targetComfortScore: 80,
  };
}

function makeTelemetry(roomId: string, overall: number): TelemetryResponse {
  return {
    id: `tel-${roomId}`,
    timestamp: new Date().toISOString(),
    metadata: { deviceId: `dev-${roomId}`, hardwareId: `HW-${roomId}`, roomId },
    comfortScore: {
      overall,
      grade: overall >= 75 ? 'Gold' : overall >= 60 ? 'Silver' : 'Poor',
      acousticScore: overall,
      airScore: overall,
      thermalScore: overall,
      lightScore: overall,
    },
    wifiRssi: -55,
  };
}

describe('Phase 5 Pages — Dashboard Sort, Dynamic Floors, Area Derivation, Batch Role Save, Single-Col Profile', () => {
  beforeEach(() => {
    useLocaleStore.setState({ locale: 'vi', hydrated: true });
    useAuthStore.setState({
      accessToken: 'tok-admin',
      refreshToken: 'ref-admin',
      user: {
        id: 'u-admin',
        username: 'admin',
        active: true,
        email: 'admin@tqb.edu.vn',
        phone: '0901234567',
        roles: [
          {
            name: 'ADMIN',
            description: 'Admin',
            permissions: [
              { name: 'VIEW_ALERTS', description: 'View alerts' },
              { name: 'MANAGE_USERS', description: 'Manage users' },
            ],
          },
        ],
        assignedZones: [],
      },
      capabilities: buildCapabilities(
        parseScopeString('ADMIN MANAGE_ROLES MANAGE_ZONES VIEW_ALERTS')
      ),
      hydrated: true,
      isKioskSession: false,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sorts DashboardRoomsTable poor (<60) -> moderate (60-74) -> good (>=75) -> no-data at bottom', () => {
    const entries: RoomWithTelemetry[] = [
      { room: makeRoom('r-ok', 'TQB-101', 1, 'Sảnh T1'), latest: makeTelemetry('r-ok', 88), isLoading: false },
      { room: makeRoom('r-empty', 'TQB-201', 2, 'Phòng T2'), latest: null, isLoading: false },
      { room: makeRoom('r-mid', 'TQB-302', 3, 'Phòng T3B'), latest: makeTelemetry('r-mid', 64), isLoading: false },
      { room: makeRoom('r-bad', 'TQB-301', 3, 'Phòng T3A'), latest: makeTelemetry('r-bad', 42), isLoading: false },
    ];
    const sorted = sortRoomsBySeverityThenScore(entries);
    expect(sorted.map((x) => x.room.code)).toEqual([
      'TQB-301',
      'TQB-302',
      'TQB-101',
      'TQB-201',
    ]);
  });

  it('derives room area from name/preset/polygon and includes Floor 0 dynamically on AdminRoomsPage', async () => {
    const groundRoom: RoomResponse = {
      id: 'room-001',
      code: 'TQB-G01',
      floor: 0,
      name: 'Sảnh tầng trệt (145.5 m²) (TQB-G01)',
      type: 'CIRCULATION_HALL',
      capacity: 60,
      targetComfortScore: 75,
      boundaryPolygon: [
        { x: 0.1, y: 0.1 },
        { x: 0.4, y: 0.1 },
        { x: 0.4, y: 0.4 },
        { x: 0.1, y: 0.4 },
      ],
    };
    const parsed = parseRoomDisplay(groundRoom);
    expect(parsed.shortName).toBe('Sảnh tầng trệt');
    expect(parsed.areaM2).toBe(145.5);
    expect(resolveDynamicFloors([groundRoom, makeRoom('r3', 'TQB-301', 3, 'T3')])).toEqual([0, 3]);

    vi.spyOn(roomsApi, 'list').mockResolvedValue({
      content: [groundRoom],
      page: 0,
      size: 100,
      totalElements: 1,
      totalPages: 1,
      last: true,
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ToastProvider>
          <AdminRoomsPage />
        </ToastProvider>
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(screen.getByText('Sảnh tầng trệt')).toBeInTheDocument();
    });
    expect(screen.getByText('145,5')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tầng 0' })).toBeInTheDocument();
  });

  it('tracks dirty roles on AdminRolesPage and saves only changed roles in parallel via Promise.allSettled', async () => {
    vi.spyOn(iamApi, 'listRoles').mockResolvedValue([
      {
        name: 'ADMIN',
        description: 'System Admin',
        permissions: [{ name: 'VIEW_ALERTS', description: 'View alerts' }],
      },
      {
        name: 'LIBRARIAN',
        description: 'Librarian',
        permissions: [],
      },
    ]);
    vi.spyOn(iamApi, 'listPermissions').mockResolvedValue([
      { name: 'VIEW_ALERTS', description: 'View alerts' },
      { name: 'ACKNOWLEDGE_ALERT', description: 'Acknowledge alerts' },
    ]);
    const updateRoleSpy = vi.spyOn(iamApi, 'updateRole').mockResolvedValue({
      name: 'LIBRARIAN',
      description: 'Librarian',
      permissions: [{ name: 'ACKNOWLEDGE_ALERT', description: 'Acknowledge alerts' }],
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ToastProvider>
          <AdminRolesPage />
        </ToastProvider>
      </QueryClientProvider>
    );

    const checkbox = await screen.findByLabelText('Gán quyền ACKNOWLEDGE_ALERT cho vai trò LIBRARIAN');
    expect(screen.queryByTestId('roles-save-bar')).not.toBeInTheDocument();

    fireEvent.click(checkbox);
    expect(await screen.findByTestId('roles-save-bar')).toHaveTextContent(
      'Đã thay đổi quyền của 1 vai trò'
    );

    fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
    await waitFor(() => {
      expect(updateRoleSpy).toHaveBeenCalledTimes(1);
      expect(updateRoleSpy).toHaveBeenCalledWith('LIBRARIAN', {
        name: 'LIBRARIAN',
        description: 'Librarian',
        permissions: ['ACKNOWLEDGE_ALERT'],
      });
    });
  });

  it('renders single-column ProfilePage without M15 eyebrow or "an toàn" phrasing and groups permissions', async () => {
    vi.spyOn(authApi, 'getMyInfo').mockResolvedValue({
      id: 'u-admin',
      username: 'admin',
      active: true,
      email: 'admin@tqb.edu.vn',
      phone: '0901234567',
      roles: [
        {
          name: 'ADMIN',
          description: 'Admin',
          permissions: [
            { name: 'VIEW_ALERTS', description: 'View alerts' },
            { name: 'MANAGE_USERS', description: 'Manage users' },
          ],
        },
      ],
      assignedZones: [],
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ToastProvider>
          <ProfilePage />
        </ToastProvider>
      </QueryClientProvider>
    );

    expect(await screen.findByText('Hồ sơ')).toBeInTheDocument();
    expect(screen.queryByText(/M15/)).not.toBeInTheDocument();
    expect(screen.queryByText(/an toàn/i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Đăng xuất' })).toBeInTheDocument();
    expect(screen.getByText('Quản trị')).toBeInTheDocument();
    expect(screen.getByText('Cảnh báo')).toBeInTheDocument();
  });
});
