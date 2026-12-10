'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import {
  Button,
  ButtonLink,
  ConnectionBadge,
  ErrorBanner,
  ForbiddenState,
  FormField,
  Input,
  ModalDialog,
  PageHeader,
  Select,
  Skeleton,
  StatusIndicator,
  SummaryStrip,
  useToast,
} from '@/components/ui/primitives';
import { classifyWifiRssi } from '@/config/thresholds';
import { useAuthStore } from '@/features/auth/store';
import { OneTimeKeyDialog } from '@/features/devices/components/OneTimeKeyDialog';
import { RoomSensorPositionPicker } from '@/features/devices/components/RoomSensorPositionPicker';
import {
  useAllDevicesQuery,
  useDeleteDeviceMutation,
  useDeviceDetailQuery,
  useRegenerateDeviceKeyMutation,
  useToggleDeviceStatusMutation,
  useUpdateDeviceMutation,
} from '@/features/devices/queries';
import { useAllRoomsQuery } from '@/features/rooms/queries';
import { defaultZoneForRoom } from '@/features/zones/default-zone';
import { useZonesQuery } from '@/features/zones/queries';
import { useI18n } from '@/i18n';
import { formatDateTime } from '@/lib/format/datetime';
import { formatNumber } from '@/lib/format/metrics';
import {
  formatDevicePositionMetersVi,
  getDefaultDevicePositionForRoom,
  normalizedToFloorMeters,
  normalizedToRoomLocalMeters,
} from '@/lib/floorplan/coords';
import { parseRoomDisplay } from '@/lib/format/roomDisplay';
import { ApiError, getFriendlyErrorMessage } from '@/lib/http/error-mapper';

interface EditDeviceForm {
  name: string;
  deviceType: string;
  roomId: string;
  zoneId: string;
  location: string;
  posX: string;
  posY: string;
}

export default function AdminDeviceDetailPage() {
  const params = useParams<{ id: string }>();
  const deviceId = typeof params?.id === 'string' ? params.id : '';
  const router = useRouter();
  const { t, locale } = useI18n();
  const { pushToast } = useToast();
  const capabilities = useAuthStore((s) => s.capabilities);

  const canRead = capabilities.canViewDevices;
  const canEditPolygon =
    capabilities.canManageRooms || capabilities.canManageDevices;

  const deviceQuery = useDeviceDetailQuery(canRead ? deviceId : undefined);
  const roomsQuery = useAllRoomsQuery({}, canRead);
  const allDevicesQuery = useAllDevicesQuery({}, canRead);
  const zonesQuery = useZonesQuery(canRead);

  const updateMutation = useUpdateDeviceMutation();
  const toggleMutation = useToggleDeviceStatusMutation();
  const regenerateKeyMutation = useRegenerateDeviceKeyMutation();
  const deleteMutation = useDeleteDeviceMutation();

  const device = deviceQuery.data;
  const rooms = useMemo(
    () => roomsQuery.data?.content ?? [],
    [roomsQuery.data?.content]
  );
  const allDevices = useMemo(
    () => allDevicesQuery.data?.content ?? [],
    [allDevicesQuery.data?.content]
  );
  const zones = useMemo(() => zonesQuery.data ?? [], [zonesQuery.data]);

  const [form, setForm] = useState<EditDeviceForm>({
    name: '',
    deviceType: 'ESP32_MULTI_SENSOR',
    roomId: '',
    zoneId: '',
    location: '',
    posX: '',
    posY: '',
  });
  const [formError, setFormError] = useState<string | null>(null);
  const hydratedDeviceIdRef = useRef<string | null>(null);
  const formDirtyRef = useRef(false);
  const [confirmRotateOpen, setConfirmRotateOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [keyDialog, setKeyDialog] = useState<{
    open: boolean;
    rawApiKey: string | null;
  }>({ open: false, rawApiKey: null });

  useEffect(() => {
    if (!device) return;
    if (hydratedDeviceIdRef.current === device.id && formDirtyRef.current) {
      return;
    }
    hydratedDeviceIdRef.current = device.id;
    formDirtyRef.current = false;
    setForm({
      name: device.name,
      deviceType: device.deviceType || 'ESP32_MULTI_SENSOR',
      roomId: device.roomId ?? '',
      zoneId: device.zoneId ?? '',
      location: device.location ?? '',
      posX:
        device.posX !== null && device.posX !== undefined
          ? String(device.posX)
          : '',
      posY:
        device.posY !== null && device.posY !== undefined
          ? String(device.posY)
          : '',
    });
  }, [device]);

  useEffect(() => {
    if (!device || device.zoneId || form.zoneId || zones.length === 0) return;
    const fallbackZone = defaultZoneForRoom(device.roomId, allDevices, zones);
    if (fallbackZone) {
      setForm((prev) => (prev.zoneId ? prev : { ...prev, zoneId: fallbackZone }));
    }
  }, [device, form.zoneId, allDevices, zones]);

  const selectedRoom = useMemo(
    () => rooms.find((r) => r.id === form.roomId) ?? null,
    [rooms, form.roomId]
  );

  const deviceTypeText = (rawType: string): string => {
    if (rawType === 'ESP32_MULTI_SENSOR' || rawType === 'ESP32_ENV_NODE') {
      return t.deviceAdmin.types.ESP32_ENV_NODE;
    }
    if (rawType === 'GATEWAY') return t.deviceAdmin.types.GATEWAY;
    if (rawType === 'OTHER') return t.deviceAdmin.types.OTHER;
    return rawType;
  };

  if (!canRead) {
    return (
      <div className="space-y-6">
        <PageHeader
          title={t.devices.detailTitle}
          breadcrumb={[
            { label: t.deviceAdmin.backToList, href: '/admin/devices' },
          ]}
        />
        <ForbiddenState />
      </div>
    );
  }

  if (deviceQuery.isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-14 w-1/2 rounded-surface" />
        <Skeleton className="h-24 w-full rounded-surface" />
        <Skeleton className="h-96 w-full rounded-surface" />
      </div>
    );
  }

  if (deviceQuery.isError || !device) {
    return (
      <div className="space-y-6">
        <PageHeader
          title={t.devices.detailTitle}
          breadcrumb={[
            { label: t.deviceAdmin.backToList, href: '/admin/devices' },
          ]}
        />
        <ErrorBanner
          message={t.deviceAdmin.notFoundError}
          onRetry={() => void deviceQuery.refetch()}
        />
      </div>
    );
  }

  const hasCoords =
    typeof device.posX === 'number' && typeof device.posY === 'number';
  const meterSummary = (() => {
    if (!hasCoords) return t.deviceAdmin.noCoordsText;
    const pt = { x: device.posX!, y: device.posY! };
    if (locale === 'vi') {
      return formatDevicePositionMetersVi(pt, selectedRoom?.boundaryPolygon)
        .primary;
    }
    const local = normalizedToRoomLocalMeters(pt, selectedRoom?.boundaryPolygon);
    if (local) {
      return `${t.deviceAdmin.picker.westLabel} ${formatNumber(local.localXM, 1, 'm', locale)} · ${t.deviceAdmin.picker.northLabel} ${formatNumber(local.localYM, 1, 'm', locale)}`;
    }
    const fl = normalizedToFloorMeters(pt);
    return `X ${formatNumber(fl.x, 1, 'm', locale)} · Y ${formatNumber(fl.y, 1, 'm', locale)}`;
  })();

  const summaryItems = [
    {
      key: 'last-seen',
      label: t.deviceAdmin.summaryLastSeen,
      value: device.lastSeenAt
        ? formatDateTime(device.lastSeenAt, locale)
        : t.common.neverConnected,
    },
    {
      key: 'last-offline',
      label: t.deviceAdmin.summaryLastOffline,
      value: device.lastOfflineAt
        ? formatDateTime(device.lastOfflineAt, locale)
        : '--',
    },
    {
      key: 'firmware',
      label: t.deviceAdmin.summaryFirmware,
      value: device.firmwareVersion || t.deviceAdmin.firmwareUnknown,
      extra: (
        <span className="text-caption text-ink-muted">
          {deviceTypeText(device.deviceType)}
        </span>
      ),
    },
    {
      key: 'rssi',
      label: t.deviceAdmin.summaryRssi,
      value: (() => {
        const wifi = classifyWifiRssi(device.lastWifiRssi);
        if (wifi.level === 'unknown') return '--';
        const qualityText =
          wifi.level === 'strong'
            ? t.deviceAdmin.rssiStrong
            : wifi.level === 'fair'
              ? t.deviceAdmin.rssiFair
              : t.deviceAdmin.rssiWeak;
        return `${formatNumber(device.lastWifiRssi, 0, 'dBm', locale)} · ${qualityText}`;
      })(),
      valueTone: (() => {
        const wifi = classifyWifiRssi(device.lastWifiRssi);
        return (wifi.tone === 'empty' ? 'default' : wifi.tone) as
          | 'default'
          | 'ok'
          | 'warn'
          | 'danger';
      })(),
    },
    {
      key: 'position',
      label: t.deviceAdmin.summaryMapPos,
      value: hasCoords ? t.deviceAdmin.mapPlaced : t.deviceAdmin.mapMissing,
      valueTone: (hasCoords ? 'ok' : 'warn') as 'ok' | 'warn',
      extra: (
        <span className="text-caption text-ink-muted tabular-nums">
          {meterSummary}
        </span>
      ),
    },
  ];

  const handleSave = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    const parsedX = Number.parseFloat(form.posX);
    const parsedY = Number.parseFloat(form.posY);

    try {
      await updateMutation.mutateAsync({
        id: device.id,
        body: {
          name: form.name.trim() || device.name,
          deviceType: form.deviceType,
          roomId: form.roomId,
          zoneId: form.zoneId || device.zoneId,
          location: form.location.trim(),
          posX: Number.isFinite(parsedX) ? parsedX : undefined,
          posY: Number.isFinite(parsedY) ? parsedY : undefined,
        },
      });
      formDirtyRef.current = false;
      pushToast({
        title: t.deviceAdmin.configSavedToast,
        message: '',
        variant: 'success',
      });
    } catch (err: unknown) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? Number((err as { code?: number }).code)
          : undefined;
      setFormError(getFriendlyErrorMessage(code, undefined, locale));
    }
  };

  const handleToggleActive = async () => {
    try {
      await toggleMutation.mutateAsync({
        id: device.id,
        active: !device.active,
      });
      void deviceQuery.refetch();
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
      pushToast({ title: msg, message: '', variant: 'danger' });
    }
  };

  const handleRotateKey = async () => {
    try {
      const res = await regenerateKeyMutation.mutateAsync(device.id);
      setConfirmRotateOpen(false);
      setKeyDialog({ open: true, rawApiKey: res.rawApiKey });
    } catch (err: unknown) {
      const msg =
        err instanceof ApiError
          ? getFriendlyErrorMessage(err.code, err.httpStatus, locale)
          : t.errors[9999];
      pushToast({ title: msg, message: '', variant: 'danger' });
    }
  };

  const handleDelete = async () => {
    try {
      await deleteMutation.mutateAsync(device.id);
      setConfirmDeleteOpen(false);
      pushToast({
        title: t.deviceAdmin.deletedToast,
        message: '',
        variant: 'success',
      });
      router.replace('/admin/devices');
    } catch (err: unknown) {
      const msg =
        err instanceof ApiError
          ? getFriendlyErrorMessage(err.code, err.httpStatus, locale)
          : t.errors[9999];
      pushToast({ title: msg, message: '', variant: 'danger' });
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={device.name}
        breadcrumb={[
          { label: t.deviceAdmin.backToList, href: '/admin/devices' },
          { label: device.hardwareId },
        ]}
        subtitle={
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-mono text-caption text-ink-muted">
              {device.hardwareId}
            </span>
            <ConnectionBadge
              online={device.online}
              connectionState={device.connectionState}
            />
            <StatusIndicator
              tone={device.active ? 'ok' : 'empty'}
              label={
                device.active
                  ? t.deviceAdmin.enabledBadge
                  : t.deviceAdmin.disabledBadge
              }
            />
          </div>
        }
        actions={
          capabilities.canManageDevices ? (
            <>
              <Button
                variant="secondary"
                size="md"
                disabled={toggleMutation.isPending}
                onClick={handleToggleActive}
              >
                {device.active
                  ? t.deviceAdmin.disableAction
                  : t.deviceAdmin.enableAction}
              </Button>
              <Button
                variant="secondary"
                size="md"
                onClick={() => setConfirmRotateOpen(true)}
              >
                {t.deviceAdmin.rotateKeyButton}
              </Button>
              {capabilities.canDeleteDevice && (
                <Button
                  variant="danger"
                  size="md"
                  onClick={() => setConfirmDeleteOpen(true)}
                >
                  {t.deviceAdmin.deleteDeviceButton}
                </Button>
              )}
            </>
          ) : undefined
        }
      />

      <SummaryStrip items={summaryItems} ariaLabel={device.name} />

      <form
        onSubmit={handleSave}
        className="max-w-[960px] space-y-5 rounded-surface border border-border-base bg-surface p-6"
      >
        <h2 className="text-section font-semibold text-ink">
          {t.deviceAdmin.configSection}
        </h2>

        {formError && <ErrorBanner message={formError} />}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField
            label={t.deviceAdmin.fieldDeviceName}
            htmlFor="dev-name"
            required
          >
            <Input
              id="dev-name"
              required
              disabled={!capabilities.canManageDevices}
              value={form.name}
              onChange={(e) => {
                formDirtyRef.current = true;
                setForm((p) => ({ ...p, name: e.target.value }));
              }}
            />
          </FormField>

          <FormField label={t.deviceAdmin.fieldDeviceType} htmlFor="dev-type">
            <Select
              id="dev-type"
              disabled={!capabilities.canManageDevices}
              value={form.deviceType}
              onChange={(e) => {
                formDirtyRef.current = true;
                setForm((p) => ({ ...p, deviceType: e.target.value }));
              }}
            >
              <option value="ESP32_MULTI_SENSOR">
                {t.deviceAdmin.types.ESP32_ENV_NODE}
              </option>
              <option value="GATEWAY">{t.deviceAdmin.types.GATEWAY}</option>
              <option value="OTHER">{t.deviceAdmin.types.OTHER}</option>
            </Select>
          </FormField>

          <FormField label={t.deviceAdmin.fieldRoom} htmlFor="dev-room">
            <Select
              id="dev-room"
              disabled={!capabilities.canManageDevices}
              value={form.roomId}
              onChange={(e) => {
                formDirtyRef.current = true;
                const nextRoomId = e.target.value;
                const nextRoom = nextRoomId
                  ? rooms.find((r) => r.id === nextRoomId) ?? null
                  : null;
                const defPos = nextRoom
                  ? getDefaultDevicePositionForRoom(nextRoom)
                  : null;
                setForm((p) => ({
                  ...p,
                  roomId: nextRoomId,
                  zoneId:
                    defaultZoneForRoom(nextRoomId, allDevices, zones) ||
                    p.zoneId,
                  posX: defPos ? String(defPos.x) : p.posX,
                  posY: defPos ? String(defPos.y) : p.posY,
                }));
              }}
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

          <FormField label={t.deviceAdmin.fieldZone} htmlFor="dev-zone" required>
            <Select
              id="dev-zone"
              required
              disabled={!capabilities.canManageDevices}
              value={form.zoneId}
              onChange={(e) => {
                formDirtyRef.current = true;
                setForm((p) => ({ ...p, zoneId: e.target.value }));
              }}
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
            htmlFor="dev-location"
          >
            <Input
              id="dev-location"
              disabled={!capabilities.canManageDevices}
              placeholder={t.deviceAdmin.fieldLocationPlaceholder}
              value={form.location}
              onChange={(e) => {
                formDirtyRef.current = true;
                setForm((p) => ({ ...p, location: e.target.value }));
              }}
            />
          </FormField>

          <FormField label={t.deviceAdmin.firmwareLabel} htmlFor="dev-fw">
            <Input
              id="dev-fw"
              disabled
              readOnly
              value={device.firmwareVersion || t.deviceAdmin.firmwareUnknown}
            />
          </FormField>
        </div>

        <RoomSensorPositionPicker
          idPrefix="dev-pos"
          disabled={!capabilities.canManageDevices}
          room={selectedRoom}
          siblingDevices={allDevices}
          currentDeviceId={device.id}
          value={
            form.posX !== '' &&
            form.posY !== '' &&
            Number.isFinite(parseFloat(form.posX)) &&
            Number.isFinite(parseFloat(form.posY))
              ? { x: parseFloat(form.posX), y: parseFloat(form.posY) }
              : null
          }
          onChange={(next) => {
            formDirtyRef.current = true;
            setForm((p) => ({
              ...p,
              posX: String(next.x),
              posY: String(next.y),
            }));
          }}
        />

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border-base pt-4">
          {form.roomId && canEditPolygon && (
            <ButtonLink
              href={`/admin/rooms/${encodeURIComponent(form.roomId)}/polygon`}
              variant="secondary"
              size="md"
            >
              {t.deviceAdmin.viewRoomFloorplan}
            </ButtonLink>
          )}
          {capabilities.canManageDevices && (
            <Button
              type="submit"
              variant="primary"
              size="md"
              disabled={updateMutation.isPending}
            >
              {updateMutation.isPending
                ? t.common.saving
                : t.deviceAdmin.saveConfig}
            </Button>
          )}
        </div>
      </form>

      <ModalDialog
        open={confirmRotateOpen}
        onClose={() => setConfirmRotateOpen(false)}
        title={t.deviceAdmin.rotateKeyTitle}
      >
        <div className="space-y-4">
          <p className="text-body text-ink">
            {t.deviceAdmin.rotateKeyConfirm(device.name)}
          </p>
          <div className="flex justify-end gap-2 border-t border-border-base pt-3">
            <Button
              variant="secondary"
              size="md"
              onClick={() => setConfirmRotateOpen(false)}
            >
              {t.common.cancel}
            </Button>
            <Button
              variant="primary"
              size="md"
              disabled={regenerateKeyMutation.isPending}
              onClick={handleRotateKey}
            >
              {t.deviceAdmin.rotateKeySubmit}
            </Button>
          </div>
        </div>
      </ModalDialog>

      <ModalDialog
        open={confirmDeleteOpen}
        onClose={() => setConfirmDeleteOpen(false)}
        title={t.deviceAdmin.deleteDeviceTitle}
      >
        <div className="space-y-4">
          <p className="text-body text-ink">
            {t.deviceAdmin.deleteDeviceConfirm(device.name)}
          </p>
          <div className="flex justify-end gap-2 border-t border-border-base pt-3">
            <Button
              variant="secondary"
              size="md"
              onClick={() => setConfirmDeleteOpen(false)}
            >
              {t.common.cancel}
            </Button>
            <Button
              variant="dangerSolid"
              size="md"
              disabled={deleteMutation.isPending}
              onClick={handleDelete}
            >
              {deleteMutation.isPending
                ? t.common.deleting
                : t.common.confirmDelete}
            </Button>
          </div>
        </div>
      </ModalDialog>

      <OneTimeKeyDialog
        open={keyDialog.open}
        deviceName={device.name}
        hardwareId={device.hardwareId}
        rawApiKey={keyDialog.rawApiKey}
        onClose={() => {
          regenerateKeyMutation.reset();
          setKeyDialog({ open: false, rawApiKey: null });
        }}
      />
    </div>
  );
}
