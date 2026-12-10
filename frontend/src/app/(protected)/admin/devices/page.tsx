'use client';

import React, { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  Button,
  ButtonLink,
  ConnectionBadge,
  EmptyState,
  ErrorBanner,
  ForbiddenState,
  FormField,
  Input,
  ModalDialog,
  PageHeader,
  PaginationBar,
  RowActionMenu,
  Select,
  Skeleton,
  StatusIndicator,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
  TableScroll,
  TableSurface,
  useToast,
} from '@/components/ui/primitives';
import { classifyWifiRssi } from '@/config/thresholds';
import { useAuthStore } from '@/features/auth/store';
import { OneTimeKeyDialog } from '@/features/devices/components/OneTimeKeyDialog';
import { RoomSensorPositionPicker } from '@/features/devices/components/RoomSensorPositionPicker';
import {
  useAllDevicesQuery,
  useDevicesQuery,
  useRegisterDeviceMutation,
  useToggleDeviceStatusMutation,
} from '@/features/devices/queries';
import { useAllRoomsQuery } from '@/features/rooms/queries';
import { defaultZoneForRoom } from '@/features/zones/default-zone';
import { useZonesQuery } from '@/features/zones/queries';
import { useI18n } from '@/i18n';
import { formatDateTime, formatRelativeTime } from '@/lib/format/datetime';
import { formatNumber } from '@/lib/format/metrics';
import { getDefaultDevicePositionForRoom } from '@/lib/floorplan/coords';
import { parseRoomDisplay } from '@/lib/format/roomDisplay';
import { ApiError, getFriendlyErrorMessage } from '@/lib/http/error-mapper';
import type { DeviceResponse, RoomResponse } from '@/types/api';

interface RegisterDeviceForm {
  hardwareId: string;
  name: string;
  deviceType: string;
  roomId: string;
  zoneId: string;
  location: string;
  posX: string;
  posY: string;
}

const DEFAULT_REGISTER_FORM: RegisterDeviceForm = {
  hardwareId: '',
  name: '',
  deviceType: 'ESP32_MULTI_SENSOR',
  roomId: '',
  zoneId: '',
  location: '',
  posX: '0.5',
  posY: '0.5',
};

function formatDeviceTypeLabel(
  deviceType: string,
  t: ReturnType<typeof useI18n>['t']
): string {
  if (
    deviceType === 'ESP32_MULTI_SENSOR' ||
    deviceType === 'ESP32_ENV_NODE'
  ) {
    return t.deviceAdmin.types.ESP32_ENV_NODE;
  }
  if (deviceType === 'GATEWAY') return t.deviceAdmin.types.GATEWAY;
  if (deviceType === 'OTHER') return t.deviceAdmin.types.OTHER;
  return deviceType;
}

function DevicesPageContent() {
  const { t, locale } = useI18n();
  const { pushToast } = useToast();
  const searchParams = useSearchParams();
  const initialRoomId = searchParams.get('roomId') ?? '';
  const capabilities = useAuthStore((s) => s.capabilities);

  const [page, setPage] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'online' | 'offline' | 'weak-wifi'
  >('all');
  const [roomIdFilter, setRoomIdFilter] = useState(initialRoomId);
  const [nowTick, setNowTick] = useState<number>(0);

  const [registerOpen, setRegisterOpen] = useState(false);
  const [registerForm, setRegisterForm] =
    useState<RegisterDeviceForm>(DEFAULT_REGISTER_FORM);
  const [registerError, setRegisterError] = useState<string | null>(null);
  const [keyDialogState, setKeyDialogState] = useState<{
    open: boolean;
    deviceName: string;
    hardwareId: string;
    rawApiKey: string | null;
    alreadyExisted: boolean;
  }>({
    open: false,
    deviceName: '',
    hardwareId: '',
    rawApiKey: null,
    alreadyExisted: false,
  });

  useEffect(() => {
    setRoomIdFilter(initialRoomId);
    setPage(0);
  }, [initialRoomId]);

  useEffect(() => {
    setNowTick(Date.now());
    const timer = window.setInterval(() => setNowTick(Date.now()), 15000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchQuery.trim());
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  const canReadDevices = capabilities.canViewDevices;
  const canEditPolygon =
    capabilities.canManageRooms || capabilities.canManageDevices;

  const devicesQuery = useDevicesQuery(
    {
      page,
      size: 10,
      roomId: roomIdFilter || undefined,
      search: debouncedSearch || undefined,
      status: statusFilter !== 'all' ? statusFilter : undefined,
    },
    canReadDevices
  );

  const roomsQuery = useAllRoomsQuery({}, canReadDevices);
  const zonesQuery = useZonesQuery(canReadDevices);
  const allDevicesQuery = useAllDevicesQuery({}, registerOpen && canReadDevices);
  const registerMutation = useRegisterDeviceMutation();
  const toggleStatusMutation = useToggleDeviceStatusMutation();

  const rooms = useMemo(
    () => roomsQuery.data?.content ?? [],
    [roomsQuery.data?.content]
  );
  const zones = useMemo(() => zonesQuery.data ?? [], [zonesQuery.data]);
  const roomMap = useMemo(() => {
    const map = new Map<string, RoomResponse>();
    for (const r of rooms) map.set(r.id, r);
    return map;
  }, [rooms]);

  const pageData = devicesQuery.data;
  const rawDevices = useMemo(
    () => pageData?.content ?? [],
    [pageData?.content]
  );
  const zoneLookupDevices = useMemo(
    () => allDevicesQuery.data?.content ?? rawDevices,
    [allDevicesQuery.data?.content, rawDevices]
  );

  const filteredDevices = useMemo(() => {
    if (pageData && pageData.totalPages > 1) {
      return rawDevices;
    }
    const q = debouncedSearch.trim().toLowerCase();
    return rawDevices.filter((d) => {
      if (statusFilter === 'online' && !d.online) return false;
      if (statusFilter === 'offline' && d.online) return false;
      if (
        statusFilter === 'weak-wifi' &&
        !classifyWifiRssi(d.lastWifiRssi).isWeak
      ) {
        return false;
      }
      if (q) {
        const matchHw = d.hardwareId.toLowerCase().includes(q);
        const matchName = d.name.toLowerCase().includes(q);
        if (!matchHw && !matchName) return false;
      }
      return true;
    });
  }, [pageData, rawDevices, debouncedSearch, statusFilter]);

  useEffect(() => {
    if (pageData && pageData.totalPages > 0 && page >= pageData.totalPages) {
      setPage(Math.max(0, pageData.totalPages - 1));
    }
  }, [pageData, page]);

  const hasActiveFilters = Boolean(
    searchQuery.trim() || statusFilter !== 'all' || roomIdFilter
  );

  const handleResetFilters = () => {
    setSearchQuery('');
    setDebouncedSearch('');
    setStatusFilter('all');
    setRoomIdFilter('');
    setPage(0);
  };

  useEffect(() => {
    if (!registerOpen || registerForm.zoneId || zones.length === 0) return;
    const nextZone = defaultZoneForRoom(
      registerForm.roomId || null,
      zoneLookupDevices,
      zones
    );
    if (nextZone) {
      setRegisterForm((prev) =>
        prev.zoneId ? prev : { ...prev, zoneId: nextZone }
      );
    }
  }, [
    registerOpen,
    registerForm.roomId,
    registerForm.zoneId,
    zoneLookupDevices,
    zones,
  ]);

  const openCreateModal = () => {
    const preRoom = roomIdFilter ? roomMap.get(roomIdFilter) : undefined;
    const defPos = getDefaultDevicePositionForRoom(preRoom ?? null);
    setRegisterForm({
      ...DEFAULT_REGISTER_FORM,
      roomId: roomIdFilter,
      zoneId: defaultZoneForRoom(roomIdFilter || null, zoneLookupDevices, zones),
      posX: String(defPos.x),
      posY: String(defPos.y),
    });
    setRegisterError(null);
    setRegisterOpen(true);
  };

  const handleRoomSelectionInForm = (nextRoomId: string) => {
    const selected = nextRoomId ? roomMap.get(nextRoomId) : undefined;
    const defPos = getDefaultDevicePositionForRoom(selected ?? null);
    setRegisterForm((prev) => ({
      ...prev,
      roomId: nextRoomId,
      zoneId:
        defaultZoneForRoom(nextRoomId || null, zoneLookupDevices, zones) ||
        prev.zoneId,
      posX: String(defPos.x),
      posY: String(defPos.y),
    }));
  };

  const handleRegisterSubmit = async (
    event: React.FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();
    setRegisterError(null);

    const hardwareId = registerForm.hardwareId.trim();
    const name = registerForm.name.trim();
    const zoneId = registerForm.zoneId.trim();
    if (!hardwareId) {
      setRegisterError(t.deviceAdmin.hardwareIdRequired);
      return;
    }
    if (!zoneId) {
      setRegisterError(t.errors[3006]);
      return;
    }

    const parsedX = Number.parseFloat(registerForm.posX);
    const parsedY = Number.parseFloat(registerForm.posY);

    try {
      const res = await registerMutation.mutateAsync({
        hardwareId,
        name: name || hardwareId,
        zoneId,
        roomId: registerForm.roomId || undefined,
        deviceType: registerForm.deviceType || 'ESP32_MULTI_SENSOR',
        location: registerForm.location.trim() || undefined,
        posX: Number.isFinite(parsedX) ? parsedX : undefined,
        posY: Number.isFinite(parsedY) ? parsedY : undefined,
      });
      setRegisterOpen(false);
      setKeyDialogState({
        open: true,
        deviceName: res.name,
        hardwareId: res.hardwareId,
        rawApiKey: res.rawApiKey,
        alreadyExisted: res.alreadyExisted,
      });
    } catch (err: unknown) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? Number((err as { code?: number }).code)
          : undefined;
      setRegisterError(getFriendlyErrorMessage(code, undefined, locale));
    }
  };

  const handleToggleActive = async (device: DeviceResponse) => {
    try {
      await toggleStatusMutation.mutateAsync({
        id: device.id,
        active: !device.active,
      });
      pushToast({
        title: t.deviceAdmin.toggledActiveToast(device.name, !device.active),
        message: '',
        variant: 'success',
      });
    } catch (err: unknown) {
      const msg =
        err instanceof ApiError
          ? getFriendlyErrorMessage(err.code, err.httpStatus, locale)
          : t.errors[9999];
      pushToast({
        title: msg,
        message: '',
        variant: 'danger',
      });
    }
  };

  if (!canReadDevices) {
    return (
      <div className="space-y-6">
        <PageHeader title={t.devices.title} />
        <ForbiddenState />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t.devices.title}
        actions={
          capabilities.canManageDevices ? (
            <>
              <ButtonLink
                href="/admin/devices/discovery"
                variant="secondary"
                size="md"
              >
                {t.devices.discoveryLink}
              </ButtonLink>
              <Button variant="primary" size="md" onClick={openCreateModal}>
                {t.devices.registerButton}
              </Button>
            </>
          ) : undefined
        }
      />

      <div className="flex flex-wrap items-center gap-3 rounded-surface border border-border-base bg-surface p-3">
        <div className="min-w-[220px] flex-1">
          <Input
            type="search"
            aria-label={t.deviceAdmin.searchPlaceholder}
            placeholder={t.deviceAdmin.searchPlaceholder}
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setPage(0);
            }}
          />
        </div>

        <div className="w-full sm:w-48">
          <Select
            aria-label={t.deviceAdmin.filterStatus}
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(
                e.target.value as 'all' | 'online' | 'offline' | 'weak-wifi'
              );
              setPage(0);
            }}
          >
            <option value="all">
              {t.deviceAdmin.filterStatus}: {t.deviceAdmin.filterAllStatuses}
            </option>
            <option value="online">{t.deviceAdmin.filterOnline}</option>
            <option value="offline">{t.deviceAdmin.filterOffline}</option>
            <option value="weak-wifi">{t.deviceAdmin.filterWeakWifi}</option>
          </Select>
        </div>

        <div className="w-full sm:w-56">
          <Select
            aria-label={t.deviceAdmin.filterRoom}
            value={roomIdFilter}
            onChange={(e) => {
              setRoomIdFilter(e.target.value);
              setPage(0);
            }}
          >
            <option value="">{t.deviceAdmin.filterAllRooms}</option>
            {rooms.map((r) => {
              const parsed = parseRoomDisplay(r);
              return (
                <option key={r.id} value={r.id}>
                  {parsed.code
                    ? `${parsed.code} — ${parsed.shortName}`
                    : parsed.shortName}
                </option>
              );
            })}
          </Select>
        </div>

        <div className="ml-auto flex items-center gap-2">
          {hasActiveFilters && (
            <Button variant="text" size="md" onClick={handleResetFilters}>
              {t.common.reset}
            </Button>
          )}
          <Button
            variant="secondary"
            size="md"
            disabled={devicesQuery.isFetching}
            onClick={() => void devicesQuery.refetch()}
          >
            {t.common.refresh}
          </Button>
        </div>
      </div>

      {devicesQuery.isLoading ? (
        <Skeleton className="h-64 w-full rounded-surface" />
      ) : devicesQuery.isError ? (
        <ErrorBanner
          message={t.errors[9999]}
          onRetry={() => void devicesQuery.refetch()}
        />
      ) : filteredDevices.length === 0 ? (
        <EmptyState
          title={t.deviceAdmin.emptyTitle}
          description={t.deviceAdmin.emptyDesc}
          actionLabel={hasActiveFilters ? t.common.reset : undefined}
          onAction={hasActiveFilters ? handleResetFilters : undefined}
        />
      ) : (
        <div className="space-y-4">
          <TableSurface>
            <TableScroll>
              <Table>
                <TableHead>
                  <tr>
                    <TableHeaderCell>{t.deviceAdmin.columns.device}</TableHeaderCell>
                    <TableHeaderCell>
                      {t.deviceAdmin.columns.hardwareId}
                    </TableHeaderCell>
                    <TableHeaderCell>{t.deviceAdmin.columns.room}</TableHeaderCell>
                    <TableHeaderCell>{t.deviceAdmin.columns.type}</TableHeaderCell>
                    <TableHeaderCell>
                      {t.deviceAdmin.columns.connection}
                    </TableHeaderCell>
                    <TableHeaderCell>
                      {t.deviceAdmin.columns.rssi}
                    </TableHeaderCell>
                    <TableHeaderCell>
                      {t.deviceAdmin.columns.activeState}
                    </TableHeaderCell>
                    <TableHeaderCell>
                      {t.deviceAdmin.columns.lastSeen}
                    </TableHeaderCell>
                    <TableHeaderCell align="right">
                      {t.deviceAdmin.columns.actions}
                    </TableHeaderCell>
                  </tr>
                </TableHead>
                <TableBody>
                  {filteredDevices.map((device) => {
                    const room = device.roomId
                      ? roomMap.get(device.roomId)
                      : undefined;
                    const parsedRoom = room ? parseRoomDisplay(room) : null;
                    const rowActions = [
                      {
                        key: 'detail',
                        label: t.common.details,
                        href: `/admin/devices/${encodeURIComponent(device.id)}`,
                      },
                      ...(device.roomId && canEditPolygon
                        ? [
                            {
                              key: 'floorplan',
                              label: t.deviceAdmin.viewRoomFloorplan,
                              href: `/admin/rooms/${encodeURIComponent(device.roomId)}/polygon`,
                            },
                          ]
                        : []),
                      ...(capabilities.canManageDevices
                        ? [
                            {
                              key: 'toggle',
                              label: device.active
                                ? t.deviceAdmin.disableAction
                                : t.deviceAdmin.enableAction,
                              onClick: () => void handleToggleActive(device),
                            },
                          ]
                        : []),
                    ];

                    return (
                      <TableRow key={device.id}>
                        <TableCell>
                          <Link
                            href={`/admin/devices/${encodeURIComponent(device.id)}`}
                            className="font-medium text-ink hover:text-primary"
                          >
                            {device.name}
                          </Link>
                          {device.location && (
                            <p className="text-caption text-ink-muted">
                              {device.location}
                            </p>
                          )}
                        </TableCell>
                        <TableCell className="whitespace-nowrap font-mono text-caption text-ink-muted">
                          {device.hardwareId}
                        </TableCell>
                        <TableCell className="text-ink">
                          {parsedRoom ? (
                            <span>
                              {parsedRoom.code} — {parsedRoom.shortName}
                            </span>
                          ) : (
                            <span className="text-ink-muted">
                              {t.deviceAdmin.unassignedRoom}
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="text-ink-muted">
                          {formatDeviceTypeLabel(device.deviceType, t)}
                        </TableCell>
                        <TableCell>
                          <ConnectionBadge
                            online={device.online}
                            connectionState={device.connectionState}
                          />
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          {(() => {
                            const wifi = classifyWifiRssi(device.lastWifiRssi);
                            if (wifi.level === 'unknown') {
                              return <StatusIndicator tone="empty" label="--" />;
                            }
                            const qualityText =
                              wifi.level === 'strong'
                                ? t.deviceAdmin.rssiStrong
                                : wifi.level === 'fair'
                                  ? t.deviceAdmin.rssiFair
                                  : t.deviceAdmin.rssiWeak;
                            return (
                              <StatusIndicator
                                tone={wifi.tone}
                                label={`${formatNumber(
                                  device.lastWifiRssi,
                                  0,
                                  'dBm',
                                  locale
                                )} · ${qualityText}`}
                              />
                            );
                          })()}
                        </TableCell>
                        <TableCell>
                          <StatusIndicator
                            tone={device.active ? 'ok' : 'empty'}
                            label={
                              device.active
                                ? t.deviceAdmin.enabledBadge
                                : t.deviceAdmin.disabledBadge
                            }
                          />
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-ink-muted tabular-nums">
                          {device.lastSeenAt
                            ? nowTick > 0
                              ? formatRelativeTime(
                                  device.lastSeenAt,
                                  nowTick,
                                  locale
                                )
                              : formatDateTime(device.lastSeenAt, locale)
                            : t.common.neverConnected}
                        </TableCell>
                        <TableCell align="right">
                          <RowActionMenu items={rowActions} />
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </TableScroll>
          </TableSurface>

          {pageData && (pageData.totalElements > 0 || page > 0) && (
            <PaginationBar
              page={pageData.page}
              totalPages={pageData.totalPages}
              totalElements={pageData.totalElements}
              onPageChange={setPage}
            />
          )}
        </div>
      )}

      <ModalDialog
        open={registerOpen}
        onClose={() => setRegisterOpen(false)}
        title={t.deviceAdmin.createModalTitle}
        size="lg"
      >
        <form onSubmit={handleRegisterSubmit} className="space-y-4">
          {registerError && <ErrorBanner message={registerError} />}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField
              label={t.deviceAdmin.fieldHardwareId}
              htmlFor="reg-hw-id"
              required
            >
              <Input
                id="reg-hw-id"
                required
                placeholder={t.deviceAdmin.fieldHardwareIdPlaceholder}
                value={registerForm.hardwareId}
                onChange={(e) =>
                  setRegisterForm((p) => ({
                    ...p,
                    hardwareId: e.target.value,
                  }))
                }
              />
            </FormField>

            <FormField
              label={t.deviceAdmin.fieldDeviceName}
              htmlFor="reg-name"
              required
            >
              <Input
                id="reg-name"
                required
                placeholder={t.deviceAdmin.fieldDeviceNamePlaceholder}
                value={registerForm.name}
                onChange={(e) =>
                  setRegisterForm((p) => ({ ...p, name: e.target.value }))
                }
              />
            </FormField>

            <FormField label={t.deviceAdmin.fieldDeviceType} htmlFor="reg-type">
              <Select
                id="reg-type"
                value={registerForm.deviceType}
                onChange={(e) =>
                  setRegisterForm((p) => ({ ...p, deviceType: e.target.value }))
                }
              >
                <option value="ESP32_MULTI_SENSOR">
                  {t.deviceAdmin.types.ESP32_ENV_NODE}
                </option>
                <option value="GATEWAY">{t.deviceAdmin.types.GATEWAY}</option>
                <option value="OTHER">{t.deviceAdmin.types.OTHER}</option>
              </Select>
            </FormField>

            <FormField label={t.deviceAdmin.fieldRoom} htmlFor="reg-room">
              <Select
                id="reg-room"
                value={registerForm.roomId}
                onChange={(e) => handleRoomSelectionInForm(e.target.value)}
              >
                <option value="">{t.deviceAdmin.unassignedRoom}</option>
                {rooms.map((r) => {
                  const parsed = parseRoomDisplay(r);
                  return (
                    <option key={r.id} value={r.id}>
                      {parsed.code} — {parsed.shortName}
                    </option>
                  );
                })}
              </Select>
            </FormField>

            <FormField label={t.deviceAdmin.fieldZone} htmlFor="reg-zone" required>
              <Select
                id="reg-zone"
                required
                value={registerForm.zoneId}
                onChange={(e) =>
                  setRegisterForm((p) => ({ ...p, zoneId: e.target.value }))
                }
              >
                <option value="">—</option>
                {zones.map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.id} · {z.name}
                  </option>
                ))}
              </Select>
            </FormField>

            <FormField
              label={t.deviceAdmin.fieldLocation}
              htmlFor="reg-location"
            >
              <Input
                id="reg-location"
                placeholder={t.deviceAdmin.fieldLocationPlaceholder}
                value={registerForm.location}
                onChange={(e) =>
                  setRegisterForm((p) => ({ ...p, location: e.target.value }))
                }
              />
            </FormField>
          </div>

          <RoomSensorPositionPicker
            idPrefix="reg-pos"
            room={
              registerForm.roomId ? roomMap.get(registerForm.roomId) ?? null : null
            }
            siblingDevices={zoneLookupDevices}
            value={{
              x: Number.isFinite(parseFloat(registerForm.posX))
                ? parseFloat(registerForm.posX)
                : 0.5,
              y: Number.isFinite(parseFloat(registerForm.posY))
                ? parseFloat(registerForm.posY)
                : 0.5,
            }}
            onChange={(next) =>
              setRegisterForm((p) => ({
                ...p,
                posX: String(next.x),
                posY: String(next.y),
              }))
            }
          />

          <div className="flex justify-end gap-2 border-t border-border-base pt-4">
            <Button
              variant="secondary"
              size="md"
              onClick={() => setRegisterOpen(false)}
            >
              {t.common.cancel}
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="md"
              disabled={registerMutation.isPending}
            >
              {registerMutation.isPending
                ? t.common.saving
                : t.deviceAdmin.createSubmit}
            </Button>
          </div>
        </form>
      </ModalDialog>

      <OneTimeKeyDialog
        open={keyDialogState.open}
        deviceName={keyDialogState.deviceName}
        hardwareId={keyDialogState.hardwareId}
        rawApiKey={keyDialogState.rawApiKey}
        alreadyExisted={keyDialogState.alreadyExisted}
        onClose={() => {
          registerMutation.reset();
          setKeyDialogState({
            open: false,
            deviceName: '',
            hardwareId: '',
            rawApiKey: null,
            alreadyExisted: false,
          });
        }}
      />
    </div>
  );
}

export default function AdminDevicesPage() {
  return (
    <Suspense fallback={<Skeleton className="h-64 w-full rounded-surface" />}>
      <DevicesPageContent />
    </Suspense>
  );
}
