import '@testing-library/jest-dom/vitest';
import React, { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AdminDevicesPage from '@/app/(protected)/admin/devices/page';
import AdminDeviceDetailPage from '@/app/(protected)/admin/devices/[id]/page';
import AdminRolesPage from '@/app/(protected)/admin/roles/page';
import AdminRoomsPage from '@/app/(protected)/admin/rooms/page';
import AdminUsersPage from '@/app/(protected)/admin/users/page';
import ProfilePage from '@/app/(protected)/profile/page';
import {
  Drawer,
  Input,
  ModalDialog,
  Textarea,
  ToastProvider,
} from '@/components/ui/primitives';
import { AlertDetailDrawer } from '@/features/alerts/components/AlertDetailDrawer';
import { authApi } from '@/features/auth/api';
import { useAuthStore } from '@/features/auth/store';
import { devicesApi } from '@/features/devices/api';
import { RoomSensorPositionPicker } from '@/features/devices/components/RoomSensorPositionPicker';
import { FurnitureLayerEditor } from '@/features/floorplan/components/FurnitureLayerEditor';
import { iamApi } from '@/features/iam/api';
import { roomsApi } from '@/features/rooms/api';
import { zonesApi } from '@/features/zones/api';
import { useLocaleStore } from '@/i18n';
import { MESSAGES_VI as viDict } from '@/i18n/vi';
import { buildCapabilities } from '@/lib/rbac/capabilities';
import { parseScopeString } from '@/lib/rbac/scope-parser';
import type {
  AlertResponse,
  DeviceResponse,
  FurnitureItem,
  Point2D,
  RoomResponse,
  UserResponse,
} from '@/types/api';

const pushMock = vi.fn();
const replaceMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: pushMock,
    replace: replaceMock,
    back: vi.fn(),
    prefetch: vi.fn(),
  }),
  useParams: () => ({ id: 'dev-1' }),
  usePathname: () => '/admin/rooms',
  useSearchParams: () => new URLSearchParams(),
}));

const SAMPLE_ROOM: RoomResponse = {
  id: 'room-411',
  code: 'TQB_411',
  name: 'Phòng Đọc 411',
  floor: 4,
  capacity: 120,
  type: 'STUDY_ROOM',
  boundaryPolygon: [
    { x: 0.3, y: 0.05 },
    { x: 0.7, y: 0.05 },
    { x: 0.7, y: 0.35 },
    { x: 0.3, y: 0.35 },
  ],
};

const SAMPLE_USER: UserResponse = {
  id: 'u-admin',
  username: 'admin',
  email: 'old@library.edu.vn',
  phone: '0900000001',
  active: true,
  roles: [{ name: 'ADMIN', description: 'Admin', permissions: [] }],
  assignedZones: [],
};

const SAMPLE_DEVICE: DeviceResponse = {
  id: 'dev-1',
  name: 'Node 411 NW',
  hardwareId: 'ESP32_TQB_411_NW',
  zoneId: 'ZONE_A',
  roomId: 'room-411',
  deviceType: 'ESP32_MULTI_SENSOR',
  location: 'Góc Tây Bắc',
  posX: 0.4,
  posY: 0.2,
  active: true,
  online: true,
  connectionState: 'ONLINE',
  lastWifiRssi: -55,
  lastSeenAt: null,
  lastOfflineAt: null,
};

function renderWithProviders(ui: React.ReactElement) {
  const qc = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  return {
    queryClient: qc,
    ...render(
      <QueryClientProvider client={qc}>
        <ToastProvider>{ui}</ToastProvider>
      </QueryClientProvider>
    ),
  };
}

function setAdminAuth() {
  useLocaleStore.setState({ locale: 'vi', hydrated: true });
  useAuthStore.setState({
    accessToken: 'tok-admin',
    refreshToken: 'ref-admin',
    user: SAMPLE_USER,
    capabilities: buildCapabilities(
      parseScopeString(
        'ADMIN MANAGE_ZONES MANAGE_DEVICES VIEW_DEVICE_STATUS MANAGE_USERS MANAGE_ROLES MANAGE_ALERT_CONFIG VIEW_ALL_ZONES'
      )
    ),
    hydrated: true,
    isKioskSession: false,
  });
}

describe('Input focus stability and form edge cases', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    pushMock.mockReset();
    replaceMock.mockReset();
    setAdminAuth();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('ModalDialog keeps input focus across every keystroke with inline onClose and still respects Escape/closable', () => {
    const closeSpy = vi.fn();

    function ModalHost() {
      const [open, setOpen] = useState(true);
      const [closable, setClosable] = useState(false);
      const [text, setText] = useState('');

      return (
        <div>
          <button type="button" onClick={() => setClosable(true)}>
            enable-close
          </button>
          <ModalDialog
            open={open}
            closable={closable}
            title="Test Modal"
            onClose={() => {
              closeSpy();
              setOpen(false);
            }}
          >
            <Input
              data-testid="modal-text-input"
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </ModalDialog>
        </div>
      );
    }

    renderWithProviders(<ModalHost />);
    const input = screen.getByTestId('modal-text-input') as HTMLInputElement;
    input.focus();
    expect(document.activeElement).toBe(input);

    for (const nextVal of ['T', 'TQ', 'TQB', 'TQB_', 'TQB_901']) {
      fireEvent.change(input, { target: { value: nextVal } });
      expect(input.value).toBe(nextVal);
      expect(document.activeElement).toBe(input);
    }

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(closeSpy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText('enable-close'));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });

  it('Drawer keeps textarea focus across keystrokes and parent re-renders with inline onClose', () => {
    const closeSpy = vi.fn();

    function DrawerHost() {
      const [open, setOpen] = useState(true);
      const [note, setNote] = useState('');
      const [tick, setTick] = useState(0);

      return (
        <div>
          <button type="button" onClick={() => setTick((v) => v + 1)}>
            rerender-{tick}
          </button>
          <Drawer
            open={open}
            title="Test Drawer"
            onClose={() => {
              closeSpy();
              setOpen(false);
            }}
          >
            <Textarea
              data-testid="drawer-note-input"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </Drawer>
        </div>
      );
    }

    renderWithProviders(<DrawerHost />);
    const textarea = screen.getByTestId('drawer-note-input') as HTMLTextAreaElement;
    textarea.focus();
    expect(document.activeElement).toBe(textarea);

    for (const nextVal of ['G', 'Gh', 'Ghi', 'Ghi chú']) {
      fireEvent.change(textarea, { target: { value: nextVal } });
      expect(document.activeElement).toBe(textarea);
    }

    fireEvent.click(screen.getByText('rerender-0'));
    textarea.focus();
    fireEvent.change(textarea, { target: { value: 'Ghi chú mới' } });
    expect(document.activeElement).toBe(textarea);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });

  it('AdminRoomsPage create modal preserves focus per character, allows clearing floor without snapping to 0, and submits decimal thresholds', async () => {
    vi.spyOn(roomsApi, 'list').mockResolvedValue({
      content: [],
      page: 0,
      size: 10,
      totalElements: 0,
      totalPages: 0,
      last: true,
    });
    const createSpy = vi.spyOn(roomsApi, 'create').mockResolvedValue({
      ...SAMPLE_ROOM,
      id: 'room-new',
      code: 'TQB_999',
      name: 'Phòng Mới 999',
      floor: 4,
    });

    renderWithProviders(<AdminRoomsPage />);
    const addBtn = await screen.findByRole('button', {
      name: viDict.rooms.addRoom,
    });
    fireEvent.click(addBtn);

    const codeInput = document.getElementById('room-code') as HTMLInputElement;
    const floorInput = document.getElementById('room-floor') as HTMLInputElement;
    const nameInput = document.getElementById('room-name') as HTMLInputElement;
    const targetInput = document.getElementById(
      'room-target-score'
    ) as HTMLInputElement;

    codeInput.focus();
    for (const val of ['T', 'TQ', 'TQB_999']) {
      fireEvent.change(codeInput, { target: { value: val } });
      expect(document.activeElement).toBe(codeInput);
    }

    floorInput.focus();
    fireEvent.change(floorInput, { target: { value: '' } });
    expect(floorInput.value).toBe('');
    expect(document.activeElement).toBe(floorInput);
    fireEvent.change(floorInput, { target: { value: '4' } });
    expect(floorInput.value).toBe('4');
    expect(document.activeElement).toBe(floorInput);

    nameInput.focus();
    for (const val of ['P', 'Ph', 'Phòng Mới 999']) {
      fireEvent.change(nameInput, { target: { value: val } });
      expect(document.activeElement).toBe(nameInput);
    }

    expect(targetInput.step).toBe('any');
    fireEvent.change(targetInput, { target: { value: '82.5' } });

    const thresholdToggle = screen.getByRole('button', {
      name: new RegExp(viDict.rooms.form.thresholdsTitle, 'i'),
    });
    fireEvent.click(thresholdToggle);

    const tempMinInput = document.getElementById('th-temp-min') as HTMLInputElement;
    expect(tempMinInput.step).toBe('any');
    tempMinInput.focus();
    fireEvent.change(tempMinInput, { target: { value: '20.2' } });
    expect(document.activeElement).toBe(tempMinInput);

    fireEvent.click(
      screen.getByRole('button', { name: viDict.rooms.createSubmit })
    );

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          code: 'TQB_999',
          name: 'Phòng Mới 999',
          floor: 4,
          targetComfortScore: 82.5,
          thresholds: expect.objectContaining({
            tempMin: 20.2,
          }),
        })
      );
    });
  });

  it('AdminDevicesPage, AdminUsersPage, and AdminRolesPage modals preserve focus while typing and reset canceled role drafts', async () => {
    vi.spyOn(devicesApi, 'list').mockResolvedValue({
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
    vi.spyOn(zonesApi, 'list').mockResolvedValue([
      { id: 'ZONE_A', name: 'Zone A' },
    ]);

    renderWithProviders(<AdminDevicesPage />);
    fireEvent.click(
      await screen.findByRole('button', { name: viDict.devices.registerButton })
    );
    const hwInput = document.getElementById('reg-hw-id') as HTMLInputElement;
    hwInput.focus();
    for (const val of ['E', 'ES', 'ESP32_NEW']) {
      fireEvent.change(hwInput, { target: { value: val } });
      expect(document.activeElement).toBe(hwInput);
    }
    cleanup();

    vi.spyOn(iamApi, 'listUsers').mockResolvedValue({
      content: [SAMPLE_USER],
      page: 0,
      size: 10,
      totalElements: 1,
      totalPages: 1,
      last: true,
    });
    vi.spyOn(iamApi, 'listRoles').mockResolvedValue([
      { name: 'ADMIN', description: 'Admin', permissions: [] },
    ]);
    vi.spyOn(iamApi, 'listPermissions').mockResolvedValue([
      { name: 'MANAGE_USERS', description: 'Users' },
    ]);

    renderWithProviders(<AdminUsersPage />);
    fireEvent.click(
      await screen.findByRole('button', { name: viDict.users.addUser })
    );
    const usernameInput = document.getElementById(
      'create-username'
    ) as HTMLInputElement;
    const passwordInput = document.getElementById(
      'create-password'
    ) as HTMLInputElement;
    expect(passwordInput.getAttribute('autocomplete')).toBe('new-password');
    usernameInput.focus();
    for (const val of ['n', 'ng', 'nguyen_a']) {
      fireEvent.change(usernameInput, { target: { value: val } });
      expect(document.activeElement).toBe(usernameInput);
    }
    cleanup();

    renderWithProviders(<AdminRolesPage />);
    fireEvent.click(
      await screen.findByRole('button', { name: viDict.roles.addRole })
    );
    const roleInput = document.getElementById(
      'new-role-name'
    ) as HTMLInputElement;
    roleInput.focus();
    for (const val of ['A', 'AU', 'AUDITOR']) {
      fireEvent.change(roleInput, { target: { value: val } });
      expect(document.activeElement).toBe(roleInput);
    }
    fireEvent.click(screen.getByRole('button', { name: viDict.common.cancel }));
    fireEvent.click(
      screen.getByRole('button', { name: viDict.roles.addRole })
    );
    expect(
      (document.getElementById('new-role-name') as HTMLInputElement).value
    ).toBe('');
  });

  it('AlertDetailDrawer keeps note textarea focus across live alert updates with fresh onClose', () => {
    const alert: AlertResponse = {
      id: 'alert-focus-1',
      roomId: 'room-411',
      deviceId: 'dev-1',
      hardwareId: 'ESP32_TQB_411_NW',
      type: 'NOISE_EXCEEDED',
      severity: 'HIGH',
      status: 'FIRING',
      message: 'Noise high',
      currentValue: 66,
      threshold: 55,
      startedAt: '2026-12-10T08:00:00Z',
      acknowledgedAt: null,
      resolvedAt: null,
      acknowledgedBy: null,
    };

    const { rerender } = render(
      <AlertDetailDrawer
        alert={alert}
        roomLabel="TQB_411"
        floorplanHref="/floorplan"
        canAcknowledge={true}
        canResolve={true}
        isPending={false}
        onClose={vi.fn()}
        onClaim={vi.fn().mockResolvedValue(undefined)}
        onSelectQuickTag={vi.fn().mockResolvedValue(undefined)}
        onSaveWorkflow={vi.fn().mockResolvedValue(undefined)}
      />
    );

    const noteEl = document.getElementById(
      'drawer-note-alert-focus-1'
    ) as HTMLTextAreaElement;
    noteEl.focus();
    fireEvent.change(noteEl, { target: { value: 'Đang nhắc sinh viên' } });
    expect(document.activeElement).toBe(noteEl);

    rerender(
      <AlertDetailDrawer
        alert={{ ...alert, currentValue: 68.5 }}
        roomLabel="TQB_411"
        floorplanHref="/floorplan"
        canAcknowledge={true}
        canResolve={true}
        isPending={false}
        onClose={vi.fn()}
        onClaim={vi.fn().mockResolvedValue(undefined)}
        onSelectQuickTag={vi.fn().mockResolvedValue(undefined)}
        onSaveWorkflow={vi.fn().mockResolvedValue(undefined)}
      />
    );

    expect(document.activeElement).toBe(noteEl);
    expect(noteEl.value).toBe('Đang nhắc sinh viên');
  });

  it('RoomSensorPositionPicker preserves trailing-zero decimal typing (5.0 -> 5.05) and clears draft on Center', () => {
    const onChangeSpy = vi.fn();
    function PickerHost() {
      const [pt, setPt] = useState<Point2D>({ x: 0.45, y: 0.2 });
      return (
        <RoomSensorPositionPicker
          room={SAMPLE_ROOM}
          value={pt}
          onChange={(next) => {
            onChangeSpy(next);
            setPt(next);
          }}
        />
      );
    }

    render(<PickerHost />);
    const xInput = screen.getByTestId('sensor-pos-x-input') as HTMLInputElement;
    xInput.focus();
    fireEvent.change(xInput, { target: { value: '5.0' } });
    expect(xInput.value).toBe('5.0');
    fireEvent.change(xInput, { target: { value: '5.05' } });
    expect(xInput.value).toBe('5.05');
    expect(onChangeSpy).toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('sensor-pos-center-btn'));
    expect(xInput.value).not.toBe('5.05');
  });

  it('ProfilePage and AdminDeviceDetailPage preserve unsaved edits across background query refetches', async () => {
    vi.spyOn(authApi, 'getMyInfo').mockResolvedValue(SAMPLE_USER);
    const { queryClient: profileQc } = renderWithProviders(<ProfilePage />);

    const emailInput = (await screen.findByLabelText(
      viDict.profile.email
    )) as HTMLInputElement;
    expect(emailInput.value).toBe('old@library.edu.vn');
    fireEvent.change(emailInput, { target: { value: 'draft@library.edu.vn' } });

    await profileQc.refetchQueries();
    expect(emailInput.value).toBe('draft@library.edu.vn');
    cleanup();

    vi.spyOn(devicesApi, 'getById').mockResolvedValue(SAMPLE_DEVICE);
    vi.spyOn(roomsApi, 'list').mockResolvedValue({
      content: [SAMPLE_ROOM],
      page: 0,
      size: 100,
      totalElements: 1,
      totalPages: 1,
      last: true,
    });
    vi.spyOn(devicesApi, 'list').mockResolvedValue({
      content: [SAMPLE_DEVICE],
      page: 0,
      size: 100,
      totalElements: 1,
      totalPages: 1,
      last: true,
    });
    vi.spyOn(zonesApi, 'list').mockResolvedValue([
      { id: 'ZONE_A', name: 'Zone A' },
    ]);

    const { queryClient: deviceQc } = renderWithProviders(
      <AdminDeviceDetailPage />
    );
    const devNameInput = (await screen.findByLabelText(
      new RegExp(viDict.deviceAdmin.fieldDeviceName)
    )) as HTMLInputElement;
    expect(devNameInput.value).toBe('Node 411 NW');
    fireEvent.change(devNameInput, { target: { value: 'Node 411 Custom' } });

    await deviceQc.refetchQueries();
    expect(devNameInput.value).toBe('Node 411 Custom');
  });

  it('FurnitureLayerEditor allows typing 0 then 0.8 into width without snapping 0 to minimum', () => {
    const poly: Point2D[] = [
      { x: 0.2, y: 0.2 },
      { x: 0.8, y: 0.2 },
      { x: 0.8, y: 0.8 },
      { x: 0.2, y: 0.8 },
    ];
    function EditorHost() {
      const [items, setItems] = useState<FurnitureItem[]>([
        {
          id: 'c1',
          typeId: 'CHAIR',
          label: 'Ghế 1',
          x: 0.5,
          y: 0.5,
          widthM: 0.6,
          depthM: 0.6,
          rotationDeg: 0,
          locked: false,
        },
      ]);
      return (
        <FurnitureLayerEditor
          room={SAMPLE_ROOM}
          roomPolygon={poly}
          items={items}
          canUndo={false}
          canRedo={false}
          selectedIds={['c1']}
          onSelectIds={vi.fn()}
          onCommitItems={setItems}
          onUndo={vi.fn()}
          onRedo={vi.fn()}
          snapEnabled={false}
          onSnapEnabledChange={vi.fn()}
          showLayer={true}
          onShowLayerChange={vi.fn()}
          opacity={0.7}
          onOpacityChange={vi.fn()}
          version={1}
          auditHistory={[]}
          onSave={vi.fn()}
          onReload={vi.fn()}
        />
      );
    }

    render(<EditorHost />);
    const widthInput = screen.getByTestId(
      'furniture-input-width'
    ) as HTMLInputElement;
    fireEvent.change(widthInput, { target: { value: '0' } });
    expect(widthInput.value).toBe('0');
    fireEvent.change(widthInput, { target: { value: '0.8' } });
    expect(widthInput).toHaveValue(0.8);
  });
});
