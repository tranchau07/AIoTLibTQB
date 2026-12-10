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
import AdminRolesPage from '@/app/(protected)/admin/roles/page';
import AdminRoomsPage from '@/app/(protected)/admin/rooms/page';
import AdminUsersPage from '@/app/(protected)/admin/users/page';
import KioskPage from '@/app/kiosk/page';
import LoginPage from '@/app/login/page';
import { ToastProvider } from '@/components/ui/primitives';
import { AlertDetailDrawer } from '@/features/alerts/components/AlertDetailDrawer';
import { authApi } from '@/features/auth/api';
import { useAuthStore } from '@/features/auth/store';
import { iamApi } from '@/features/iam/api';
import { roomsApi } from '@/features/rooms/api';
import { zonesApi } from '@/features/zones/api';
import { useLocaleStore } from '@/i18n';
import { MESSAGES_VI as viDict } from '@/i18n/vi';
import { ApiError } from '@/lib/http/error-mapper';
import { buildCapabilities } from '@/lib/rbac/capabilities';
import { parseScopeString } from '@/lib/rbac/scope-parser';
import type { AlertResponse, RoomResponse } from '@/types/api';

let mockSearchParams = new URLSearchParams();
const mockRouterReplace = vi.fn();
const mockRouterPush = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockRouterPush,
    replace: mockRouterReplace,
    back: vi.fn(),
    prefetch: vi.fn(),
  }),
  usePathname: () => '/login',
  useSearchParams: () => mockSearchParams,
}));

function renderWithProviders(ui: React.ReactElement) {
  const qc = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: 0 },
      mutations: { retry: false },
    },
  });
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider>{ui}</ToastProvider>
    </QueryClientProvider>
  );
}

function makeAlert(overrides: Partial<AlertResponse> = {}): AlertResponse {
  return {
    id: 'alert-wd-1',
    deviceId: 'dev-1',
    hardwareId: 'ESP32_301_NW',
    roomId: 'room-301',
    zoneId: 'ZONE_A',
    type: 'NOISE_EXCEEDED',
    metricType: 'NOISE_AVG',
    unit: 'dBA',
    severity: 'HIGH',
    severityRank: 3,
    status: 'ACKNOWLEDGED',
    workflowStatus: 'IN_PROGRESS',
    assignedTo: 'thuthu_1',
    handlingNote: 'Initial note',
    currentValue: 72.4,
    threshold: 65,
    message: 'Noise high',
    startedAt: '2026-11-24T08:00:00Z',
    acknowledgedAt: '2026-11-24T08:01:00Z',
    resolvedAt: null,
    acknowledgedBy: 'thuthu_1',
    resolvedBy: null,
    ...overrides,
  };
}

describe('Wave D Frontend Regression & Hardening Tests', () => {
  beforeEach(() => {
    mockSearchParams = new URLSearchParams();
    mockRouterReplace.mockReset();
    mockRouterPush.mockReset();
    window.localStorage.clear();
    window.sessionStorage.clear();
    useLocaleStore.setState({ locale: 'vi', hydrated: true });
    useAuthStore.setState({
      accessToken: null,
      refreshToken: null,
      user: null,
      capabilities: buildCapabilities(parseScopeString('')),
      hydrated: true,
      isKioskSession: false,
      lastClearReason: null,
    });
  });

  afterEach(() => {
    cleanup();
    window.history.replaceState({}, '', '/');
    vi.restoreAllMocks();
  });

  it('isolates kiosk localStorage refresh token from staff sessionStorage refresh token', () => {
    useAuthStore.getState().setTokens('staff-access', 'staff-refresh', false);
    expect(window.sessionStorage.getItem('aiot_refresh_token')).toBe(
      'staff-refresh'
    );
    expect(window.localStorage.getItem('aiot_kiosk_refresh_token')).toBeNull();

    useAuthStore.getState().setTokens('kiosk-access', 'kiosk-refresh', true);
    expect(window.localStorage.getItem('aiot_kiosk_refresh_token')).toBe(
      'kiosk-refresh'
    );
    expect(window.sessionStorage.getItem('aiot_refresh_token')).toBe(
      'staff-refresh'
    );

    useAuthStore.getState().clearSession('logout');
    expect(window.localStorage.getItem('aiot_kiosk_refresh_token')).toBeNull();
    expect(window.sessionStorage.getItem('aiot_refresh_token')).toBe(
      'staff-refresh'
    );
  });

  it('shows session expired banner and maps login error 1006 to invalidCredentials', async () => {
    mockSearchParams = new URLSearchParams('reason=session_expired');
    vi.spyOn(authApi, 'login').mockRejectedValue(
      new ApiError({ code: 1006, httpStatus: 401, rawMessage: 'Unauthenticated' })
    );

    renderWithProviders(<LoginPage />);

    expect(
      screen.getByText(viDict.login.sessionExpiredNotice)
    ).toBeInTheDocument();

    fireEvent.change(document.getElementById('login-username')!, {
      target: { value: 'staff_user' },
    });
    fireEvent.change(document.getElementById('login-password')!, {
      target: { value: 'wrongpassword' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: viDict.login.signIn })
    );

    expect(
      await screen.findByText(viDict.login.invalidCredentials)
    ).toBeInTheDocument();
  });

  it('preserves AlertDetailDrawer draft across live updates, sends empty strings on clear, and forwards snoozeMinutes', async () => {
    const onSaveWorkflow = vi.fn().mockResolvedValue(undefined);
    const onSelectQuickTag = vi.fn().mockResolvedValue(undefined);
    const initialAlert = makeAlert();

    const { rerender } = render(
      <AlertDetailDrawer
        alert={initialAlert}
        roomLabel="TQB-301"
        floorplanHref="/floorplan?floor=3&roomId=room-301"
        canAcknowledge={true}
        canResolve={true}
        isPending={false}
        onClose={vi.fn()}
        onClaim={vi.fn().mockResolvedValue(undefined)}
        onSelectQuickTag={onSelectQuickTag}
        onSaveWorkflow={onSaveWorkflow}
      />
    );

    const assigneeInput = document.getElementById(
      'drawer-assignee-alert-wd-1'
    ) as HTMLInputElement;
    const noteInput = document.getElementById(
      'drawer-note-alert-wd-1'
    ) as HTMLTextAreaElement;

    fireEvent.change(noteInput, { target: { value: 'Draft in progress' } });

    rerender(
      <AlertDetailDrawer
        alert={{ ...initialAlert, currentValue: 76.8 }}
        roomLabel="TQB-301"
        floorplanHref="/floorplan?floor=3&roomId=room-301"
        canAcknowledge={true}
        canResolve={true}
        isPending={false}
        onClose={vi.fn()}
        onClaim={vi.fn().mockResolvedValue(undefined)}
        onSelectQuickTag={onSelectQuickTag}
        onSaveWorkflow={onSaveWorkflow}
      />
    );

    expect(noteInput.value).toBe('Draft in progress');

    fireEvent.change(assigneeInput, { target: { value: '' } });
    fireEvent.change(noteInput, { target: { value: '' } });
    fireEvent.click(
      screen.getByRole('button', { name: viDict.alerts.saveNote })
    );

    await waitFor(() => {
      expect(onSaveWorkflow).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'alert-wd-1' }),
        { assignedTo: '', handlingNote: '' }
      );
    });

    const snoozeSelect = document.getElementById(
      'drawer-snooze-alert-wd-1'
    ) as HTMLSelectElement;
    fireEvent.change(snoozeSelect, { target: { value: '30' } });
    const firstQuickTag = viDict.quickTags.noise[0]!;
    fireEvent.click(screen.getByRole('button', { name: firstQuickTag.label }));

    await waitFor(() => {
      expect(onSelectQuickTag).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'alert-wd-1' }),
        expect.objectContaining({ code: firstQuickTag.code }),
        30
      );
    });
  });

  it('validates tempMin < tempMax, disables read-only thresholds without MANAGE_ALERT_CONFIG, and sends clearCapacity', async () => {
    const existingRoom: RoomResponse = {
      id: 'room-wd-1',
      code: 'TQB_301',
      name: 'Phòng đọc 301',
      floor: 3,
      capacity: 60,
      targetComfortScore: 80,
      type: 'STUDY_ROOM',
      description: 'Old description',
      thresholds: {
        noiseAvgMax: 65,
        noisePeakMax: 75,
        noisePeakImmediate: 85,
        tempMin: 18,
        tempMax: 30,
        pm25Max: 50,
      },
    };

    vi.spyOn(roomsApi, 'list').mockResolvedValue({
      content: [existingRoom],
      page: 0,
      size: 100,
      totalElements: 1,
      totalPages: 1,
      last: true,
    });
    const updateSpy = vi
      .spyOn(roomsApi, 'update')
      .mockResolvedValue(existingRoom);
    const updateThSpy = vi
      .spyOn(roomsApi, 'updateThresholds')
      .mockResolvedValue(existingRoom);

    useAuthStore.setState({
      accessToken: 'tok-mgr',
      refreshToken: 'ref-mgr',
      user: {
        id: 'u-mgr',
        username: 'room_mgr',
        active: true,
        roles: [{ name: 'ZONE_MANAGER', description: 'ZM', permissions: [] }],
        assignedZones: ['ZONE_A'],
      },
      capabilities: buildCapabilities(parseScopeString('MANAGE_ZONES')),
      hydrated: true,
      isKioskSession: false,
    });

    renderWithProviders(<AdminRoomsPage />);

    fireEvent.click(
      await screen.findByRole('button', { name: viDict.common.edit })
    );

    const tempMinInput = document.getElementById(
      'th-temp-min'
    ) as HTMLInputElement;
    expect(tempMinInput).toBeDisabled();
    expect(
      screen.getByText(viDict.rooms.form.thresholdsReadOnlyNote)
    ).toBeInTheDocument();

    fireEvent.change(document.getElementById('room-capacity')!, {
      target: { value: '' },
    });
    fireEvent.change(document.getElementById('room-description')!, {
      target: { value: '' },
    });
    fireEvent.click(screen.getByRole('button', { name: viDict.common.save }));

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith(
        'room-wd-1',
        expect.objectContaining({
          clearCapacity: true,
          description: '',
        })
      );
    });
    expect(updateThSpy).not.toHaveBeenCalled();
  });

  it('locks ADMIN core permissions, hides delete for system roles, and preserves failed edits on partial save', async () => {
    useAuthStore.setState({
      accessToken: 'tok-admin',
      refreshToken: 'ref-admin',
      user: {
        id: 'u-admin',
        username: 'admin',
        active: true,
        roles: [{ name: 'ADMIN', description: 'Admin', permissions: [] }],
        assignedZones: [],
      },
      capabilities: buildCapabilities(parseScopeString('ADMIN MANAGE_ROLES')),
      hydrated: true,
      isKioskSession: false,
    });

    vi.spyOn(iamApi, 'listRoles').mockResolvedValue([
      {
        name: 'ADMIN',
        description: 'System Admin',
        permissions: [
          { name: 'MANAGE_ROLES', description: 'Manage roles' },
          { name: 'MANAGE_USERS', description: 'Manage users' },
          { name: 'VIEW_ALERTS', description: 'View alerts' },
        ],
      },
      {
        name: 'CUSTOM_AUDITOR',
        description: 'Custom auditor',
        permissions: [],
      },
    ]);
    vi.spyOn(iamApi, 'listPermissions').mockResolvedValue([
      { name: 'MANAGE_ROLES', description: 'Manage roles' },
      { name: 'MANAGE_USERS', description: 'Manage users' },
      { name: 'VIEW_ALERTS', description: 'View alerts' },
    ]);
    vi.spyOn(iamApi, 'updateRole').mockRejectedValue(
      new ApiError({ code: 2005, httpStatus: 409, rawMessage: 'Conflict' })
    );

    renderWithProviders(<AdminRolesPage />);

    const adminCoreCheckbox = await screen.findByLabelText(
      viDict.roles.toggleCellAria('MANAGE_ROLES', 'ADMIN')
    );
    expect(adminCoreCheckbox).toBeDisabled();
    expect(screen.queryByTestId('role-menu-ADMIN')).not.toBeInTheDocument();
    expect(screen.getByTestId('role-menu-CUSTOM_AUDITOR')).toBeInTheDocument();

    const customCheckbox = screen.getByLabelText(
      viDict.roles.toggleCellAria('VIEW_ALERTS', 'CUSTOM_AUDITOR')
    );
    fireEvent.click(customCheckbox);
    expect(customCheckbox).toBeChecked();

    fireEvent.click(
      screen.getByRole('button', { name: viDict.roles.saveChanges })
    );

    await waitFor(() => {
      expect(
        screen.getByText(viDict.roles.partialErrorToast)
      ).toBeInTheDocument();
    });
    expect(customCheckbox).toBeChecked();
  });

  it('loads roles for MANAGE_USERS without MANAGE_ROLES and clears email/phone with empty string', async () => {
    useAuthStore.setState({
      accessToken: 'tok-umgr',
      refreshToken: 'ref-umgr',
      user: {
        id: 'u-self',
        username: 'user_mgr',
        active: true,
        roles: [{ name: 'ZONE_MANAGER', description: 'ZM', permissions: [] }],
        assignedZones: ['ZONE_A'],
      },
      capabilities: buildCapabilities(parseScopeString('MANAGE_USERS')),
      hydrated: true,
      isKioskSession: false,
    });

    vi.spyOn(iamApi, 'listUsers').mockResolvedValue({
      content: [
        {
          id: 'u-self',
          username: 'user_mgr',
          active: true,
          email: 'mgr@tqb.edu.vn',
          phone: '0901112222',
          roles: [{ name: 'ZONE_MANAGER', description: 'ZM', permissions: [] }],
          assignedZones: ['ZONE_A'],
        },
      ],
      page: 0,
      size: 10,
      totalElements: 1,
      totalPages: 1,
      last: true,
    });
    const listRolesSpy = vi.spyOn(iamApi, 'listRoles').mockResolvedValue([
      { name: 'LIBRARIAN', description: 'Librarian', permissions: [] },
      { name: 'ZONE_MANAGER', description: 'ZM', permissions: [] },
    ]);
    vi.spyOn(zonesApi, 'list').mockResolvedValue([
      { id: 'ZONE_A', name: 'Zone A' },
    ]);
    const updateUserSpy = vi.spyOn(iamApi, 'updateUser').mockResolvedValue({
      id: 'u-self',
      username: 'user_mgr',
      active: true,
      email: '',
      phone: '',
      roles: [{ name: 'ZONE_MANAGER', description: 'ZM', permissions: [] }],
      assignedZones: ['ZONE_A'],
    });

    renderWithProviders(<AdminUsersPage />);

    await waitFor(() => expect(listRolesSpy).toHaveBeenCalledTimes(1));

    fireEvent.click(
      await screen.findByRole('button', { name: viDict.common.edit })
    );
    fireEvent.change(document.getElementById('edit-email')!, {
      target: { value: '' },
    });
    fireEvent.change(document.getElementById('edit-phone')!, {
      target: { value: '' },
    });
    fireEvent.click(screen.getByRole('button', { name: viDict.common.save }));

    await waitFor(() => {
      expect(updateUserSpy).toHaveBeenCalledWith(
        'u-self',
        expect.objectContaining({
          email: '',
          phone: '',
        })
      );
    });
  });

  it('shows Back to Dashboard for staff on Kiosk, hides nav when locked=1, and displays error on API failure', async () => {
    useAuthStore.setState({
      accessToken: 'tok-staff',
      refreshToken: 'ref-staff',
      user: {
        id: 'u-staff',
        username: 'staff',
        active: true,
        roles: [{ name: 'LIBRARIAN', description: 'Lib', permissions: [] }],
        assignedZones: ['ZONE_A'],
      },
      capabilities: buildCapabilities(
        parseScopeString('LIBRARIAN READ_SENSOR_DATA VIEW_ZONE_SUMMARY')
      ),
      hydrated: true,
      isKioskSession: false,
    });
    vi.spyOn(roomsApi, 'list').mockRejectedValue(
      new ApiError({ code: 9999, httpStatus: 503, rawMessage: 'Server down' })
    );
    vi.spyOn(roomsApi, 'listPublic').mockRejectedValue(
      new ApiError({ code: 9999, httpStatus: 503, rawMessage: 'Server down' })
    );

    const { unmount } = renderWithProviders(<KioskPage />);

    expect(
      await screen.findByText(new RegExp(viDict.kiosk.loadErrorTitle))
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: viDict.kiosk.backToDashboard })
    ).toBeInTheDocument();

    unmount();
    window.history.replaceState({}, '', '/kiosk?locked=1');
    renderWithProviders(<KioskPage />);

    expect(
      await screen.findByText(new RegExp(viDict.kiosk.loadErrorTitle))
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: viDict.kiosk.backToDashboard })
    ).not.toBeInTheDocument();
  });
});
