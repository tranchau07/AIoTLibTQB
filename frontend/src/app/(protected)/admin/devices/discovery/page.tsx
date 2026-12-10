'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Button,
  ButtonLink,
  EmptyState,
  ErrorBanner,
  ForbiddenState,
  FormField,
  Input,
  ModalDialog,
  PageHeader,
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
  useDiscoveredDevicesQuery,
  useRegisterDeviceMutation,
} from '@/features/devices/queries';
import { useAllRoomsQuery } from '@/features/rooms/queries';
import { defaultZoneForRoom } from '@/features/zones/default-zone';
import { useZonesQuery } from '@/features/zones/queries';
import { useI18n } from '@/i18n';
import { formatDateTime, formatRelativeTime } from '@/lib/format/datetime';
import { formatNumber } from '@/lib/format/metrics';
import { getDefaultDevicePositionForRoom } from '@/lib/floorplan/coords';
import { parseRoomDisplay } from '@/lib/format/roomDisplay';
import { getFriendlyErrorMessage } from '@/lib/http/error-mapper';
import type { DiscoveredDeviceResponse } from '@/types/api';

interface ClaimDeviceForm {
  hardwareId: string;
  name: string;
  zoneId: string;
  roomId: string;
  deviceType: string;
  posX: string;
  posY: string;
}

export default function DeviceDiscoveryPage() {
  const { t, locale } = useI18n();
  const { pushToast } = useToast();
  const capabilities = useAuthStore((s) => s.capabilities);

  const canManageDevices = capabilities.canManageDevices;

  const discoveredQuery = useDiscoveredDevicesQuery(canManageDevices);
  const roomsQuery = useAllRoomsQuery({}, canManageDevices);
  const zonesQuery = useZonesQuery(canManageDevices);
  const registerMutation = useRegisterDeviceMutation();

  const [nowTick, setNowTick] = useState<number>(0);
  const [claimOpen, setClaimOpen] = useState(false);
  const allDevicesQuery = useAllDevicesQuery(
    {},
    claimOpen && capabilities.canViewDevices
  );
  const [claimError, setClaimError] = useState<string | null>(null);
  const [claimForm, setClaimForm] = useState<ClaimDeviceForm>({
    hardwareId: '',
    name: '',
    zoneId: '',
    roomId: '',
    deviceType: 'ESP32_MULTI_SENSOR',
    posX: '0.5',
    posY: '0.5',
  });
  const [keyDialog, setKeyDialog] = useState<{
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
    setNowTick(Date.now());
    const timer = window.setInterval(() => setNowTick(Date.now()), 15000);
    return () => window.clearInterval(timer);
  }, []);

  const rooms = useMemo(
    () => roomsQuery.data?.content ?? [],
    [roomsQuery.data?.content]
  );
  const zones = useMemo(() => zonesQuery.data ?? [], [zonesQuery.data]);
  const allDevices = useMemo(
    () => allDevicesQuery.data?.content ?? [],
    [allDevicesQuery.data?.content]
  );
  const discovered = discoveredQuery.data ?? [];

  useEffect(() => {
    if (!claimOpen || claimForm.zoneId || zones.length === 0) return;
    const nextZone = defaultZoneForRoom(
      claimForm.roomId || null,
      allDevices,
      zones
    );
    if (nextZone) {
      setClaimForm((prev) =>
        prev.zoneId ? prev : { ...prev, zoneId: nextZone }
      );
    }
  }, [claimOpen, claimForm.roomId, claimForm.zoneId, allDevices, zones]);

  const openClaimModal = (item: DiscoveredDeviceResponse) => {
    const firstRoom = rooms[0];
    const defPos = getDefaultDevicePositionForRoom(firstRoom ?? null);
    setClaimForm({
      hardwareId: item.hardwareId,
      name: item.hardwareId,
      zoneId: defaultZoneForRoom(firstRoom?.id, allDevices, zones),
      roomId: firstRoom?.id ?? '',
      deviceType: 'ESP32_MULTI_SENSOR',
      posX: String(defPos.x),
      posY: String(defPos.y),
    });
    setClaimError(null);
    setClaimOpen(true);
  };

  const handleClaimSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setClaimError(null);

    const zoneId = claimForm.zoneId.trim();
    if (!zoneId) {
      setClaimError(t.errors[3006]);
      return;
    }

    const parsedX = Number.parseFloat(claimForm.posX);
    const parsedY = Number.parseFloat(claimForm.posY);

    try {
      const res = await registerMutation.mutateAsync({
        hardwareId: claimForm.hardwareId,
        name: claimForm.name.trim() || claimForm.hardwareId,
        zoneId,
        roomId: claimForm.roomId || undefined,
        deviceType: claimForm.deviceType || 'ESP32_MULTI_SENSOR',
        posX: Number.isFinite(parsedX) ? parsedX : undefined,
        posY: Number.isFinite(parsedY) ? parsedY : undefined,
      });
      setClaimOpen(false);
      pushToast({
        title: t.deviceAdmin.claimedToast(res.name),
        message: '',
        variant: 'success',
      });
      setKeyDialog({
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
      setClaimError(getFriendlyErrorMessage(code, undefined, locale));
    }
  };

  if (!canManageDevices) {
    return (
      <div className="space-y-6">
        <PageHeader
          title={t.devices.discoveryTitle}
          breadcrumb={[
            { label: t.deviceAdmin.backToList, href: '/admin/devices' },
            { label: t.devices.discoveryLink },
          ]}
        />
        <ForbiddenState />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t.devices.discoveryTitle}
        breadcrumb={[
          { label: t.deviceAdmin.backToList, href: '/admin/devices' },
          { label: t.devices.discoveryLink },
        ]}
        actions={
          <Button
            variant="secondary"
            size="md"
            disabled={discoveredQuery.isFetching}
            onClick={() => void discoveredQuery.refetch()}
          >
            {t.deviceAdmin.discoveryRefresh}
          </Button>
        }
      />

      {discoveredQuery.isLoading ? (
        <Skeleton className="h-48 w-full rounded-surface" />
      ) : discoveredQuery.isError ? (
        <ErrorBanner
          message={t.errors[9999]}
          onRetry={() => void discoveredQuery.refetch()}
        />
      ) : discovered.length === 0 ? (
        <EmptyState
          title={t.deviceAdmin.discoveryEmptyTitle}
          description={t.deviceAdmin.discoveryEmptyDesc}
        />
      ) : (
        <TableSurface>
          <TableScroll>
            <Table>
              <TableHead>
                <tr>
                  <TableHeaderCell>
                    {t.deviceAdmin.discoveryColumns.hardwareId}
                  </TableHeaderCell>
                  <TableHeaderCell>
                    {t.deviceAdmin.discoveryColumns.rssi}
                  </TableHeaderCell>
                  <TableHeaderCell>
                    {t.deviceAdmin.discoveryColumns.firstSeen}
                  </TableHeaderCell>
                  <TableHeaderCell>
                    {t.deviceAdmin.discoveryColumns.lastSeen}
                  </TableHeaderCell>
                  <TableHeaderCell align="right">
                    {t.deviceAdmin.discoveryColumns.attempts}
                  </TableHeaderCell>
                  <TableHeaderCell align="right">
                    {t.deviceAdmin.discoveryColumns.actions}
                  </TableHeaderCell>
                </tr>
              </TableHead>
              <TableBody>
                {discovered.map((item) => {
                  const rssi = item.lastWifiRssi;
                  const wifi = classifyWifiRssi(rssi);
                  const rssiTone = wifi.tone;
                  const rssiQuality =
                    wifi.level === 'unknown'
                      ? '--'
                      : wifi.level === 'strong'
                        ? t.deviceAdmin.rssiStrong
                        : wifi.level === 'fair'
                          ? t.deviceAdmin.rssiFair
                          : t.deviceAdmin.rssiWeak;
                  const rssiLabel =
                    wifi.level === 'unknown'
                      ? '--'
                      : `${formatNumber(rssi, 0, 'dBm', locale)} · ${rssiQuality}`;

                  return (
                    <TableRow key={item.hardwareId}>
                      <TableCell className="font-mono font-medium text-ink">
                        {item.hardwareId}
                      </TableCell>
                      <TableCell className="tabular-nums">
                        <StatusIndicator tone={rssiTone} label={rssiLabel} />
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-ink-muted tabular-nums">
                        {formatDateTime(item.firstSeenAt, locale)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-ink-muted tabular-nums">
                        {nowTick > 0
                          ? formatRelativeTime(item.lastSeenAt, nowTick, locale)
                          : formatDateTime(item.lastSeenAt, locale)}
                      </TableCell>
                      <TableCell align="right" className="tabular-nums text-ink">
                        {item.messageCount}
                      </TableCell>
                      <TableCell align="right">
                        {capabilities.canManageDevices && (
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => openClaimModal(item)}
                          >
                            {t.deviceAdmin.claimButton}
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableScroll>
        </TableSurface>
      )}

      <ModalDialog
        open={claimOpen}
        onClose={() => setClaimOpen(false)}
        title={t.deviceAdmin.claimModalTitle}
        size="lg"
      >
        <form onSubmit={handleClaimSubmit} className="space-y-4">
          {claimError && <ErrorBanner message={claimError} />}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField
              label={t.deviceAdmin.fieldHardwareId}
              htmlFor="claim-hw-id"
            >
              <Input
                id="claim-hw-id"
                disabled
                readOnly
                value={claimForm.hardwareId}
                className="font-mono"
              />
            </FormField>

            <FormField
              label={t.deviceAdmin.fieldDeviceName}
              htmlFor="claim-name"
              required
            >
              <Input
                id="claim-name"
                required
                value={claimForm.name}
                onChange={(e) =>
                  setClaimForm((p) => ({ ...p, name: e.target.value }))
                }
              />
            </FormField>

            <FormField
              label={t.deviceAdmin.fieldDeviceType}
              htmlFor="claim-type"
            >
              <Select
                id="claim-type"
                value={claimForm.deviceType}
                onChange={(e) =>
                  setClaimForm((p) => ({ ...p, deviceType: e.target.value }))
                }
              >
                <option value="ESP32_MULTI_SENSOR">
                  {t.deviceAdmin.types.ESP32_ENV_NODE}
                </option>
                <option value="GATEWAY">{t.deviceAdmin.types.GATEWAY}</option>
                <option value="OTHER">{t.deviceAdmin.types.OTHER}</option>
              </Select>
            </FormField>

            <FormField label={t.deviceAdmin.fieldRoom} htmlFor="claim-room">
              <Select
                id="claim-room"
                value={claimForm.roomId}
                onChange={(e) => {
                  const roomId = e.target.value;
                  const room = rooms.find((r) => r.id === roomId);
                  const defPos = getDefaultDevicePositionForRoom(room ?? null);
                  setClaimForm((p) => ({
                    ...p,
                    roomId,
                    zoneId:
                      defaultZoneForRoom(roomId, allDevices, zones) || p.zoneId,
                    posX: String(defPos.x),
                    posY: String(defPos.y),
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

            <FormField label={t.deviceAdmin.fieldZone} htmlFor="claim-zone" required>
              <Select
                id="claim-zone"
                required
                value={claimForm.zoneId}
                onChange={(e) =>
                  setClaimForm((p) => ({ ...p, zoneId: e.target.value }))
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
          </div>

          {rooms.length === 0 && !roomsQuery.isLoading && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-status-warn-border bg-status-warn-bg px-3 py-2 text-caption text-status-warn">
              <span>{t.deviceAdmin.noRoomsYetHint}</span>
              <ButtonLink href="/admin/rooms" variant="secondary" size="sm">
                {t.deviceAdmin.goToRoomsCta}
              </ButtonLink>
            </div>
          )}

          <RoomSensorPositionPicker
            idPrefix="claim-pos"
            room={rooms.find((r) => r.id === claimForm.roomId) ?? null}
            siblingDevices={allDevices}
            value={{
              x: Number.isFinite(parseFloat(claimForm.posX))
                ? parseFloat(claimForm.posX)
                : 0.5,
              y: Number.isFinite(parseFloat(claimForm.posY))
                ? parseFloat(claimForm.posY)
                : 0.5,
            }}
            onChange={(next) =>
              setClaimForm((p) => ({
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
              onClick={() => setClaimOpen(false)}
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
                : t.deviceAdmin.claimSubmit}
            </Button>
          </div>
        </form>
      </ModalDialog>

      <OneTimeKeyDialog
        open={keyDialog.open}
        deviceName={keyDialog.deviceName}
        hardwareId={keyDialog.hardwareId}
        rawApiKey={keyDialog.rawApiKey}
        alreadyExisted={keyDialog.alreadyExisted}
        onClose={() => {
          registerMutation.reset();
          setKeyDialog({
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
