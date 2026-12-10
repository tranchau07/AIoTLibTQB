'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowUpDown,
  RotateCw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  Button,
  EmptyState,
  ErrorBanner,
  ForbiddenState,
  PageHeader,
  PaginationBar,
  RowActionMenu,
  Select,
  Skeleton,
  StatusIndicator,
  SummaryStrip,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
  TableScroll,
  TableSurface,
  useToast,
  type RowActionItem,
  type SummaryStripItem,
} from '@/components/ui/primitives';
import {
  AlertSeverityBadge,
  AlertStatusBadge,
  AlertTypeBadge,
  resolveAlertValueFormat,
} from '@/features/alerts/components/AlertBadges';
import { AlertDetailDrawer } from '@/features/alerts/components/AlertDetailDrawer';
import { resolveAlertFloorplanTarget } from '@/features/alerts/navigation';
import { resolveAlertActionHint } from '@/features/alerts/actionHints';
import { type QuickResolutionTagOption } from '@/features/alerts/quickTags';
import {
  useAlertsQuery,
  useUnassignedAlertsCountQuery,
  useUnreadAlertsCountQuery,
  useUpdateAlertWorkflowMutation,
} from '@/features/alerts/queries';
import { useAuthStore } from '@/features/auth/store';
import { useAllDevicesQuery } from '@/features/devices/queries';
import { useAllRoomsQuery } from '@/features/rooms/queries';
import { useI18n } from '@/i18n';
import { formatDateTime } from '@/lib/format/datetime';
import { formatThresholdComparison } from '@/lib/format/metrics';
import { parseRoomDisplay } from '@/lib/format/roomDisplay';
import { ApiError, getFriendlyErrorMessage } from '@/lib/http/error-mapper';
import { useStompConnectionState } from '@/lib/realtime/use-room-stream';
import type { AlertResponse, AlertStatus, AlertType } from '@/types/api';

const PAGE_SIZE = 10;

const ALERT_TYPES: AlertType[] = [
  'NOISE_EXCEEDED',
  'AIR_UNHEALTHY',
  'DEVICE_OFFLINE',
  'SENSOR_MALFUNCTION',
];

const ALERT_STATUSES: AlertStatus[] = [
  'FIRING',
  'ACKNOWLEDGED',
  'RESOLVED',
  'PENDING',
];

function isAlertValueExceeding(alert: AlertResponse): boolean {
  if (alert.status === 'RESOLVED' || alert.sensorRecovered) return false;
  if (alert.type === 'DEVICE_OFFLINE' || alert.metricType === 'DEVICE_OFFLINE') {
    return true;
  }
  if (alert.currentValue == null || alert.threshold == null) {
    return alert.status === 'FIRING';
  }
  if (alert.metricType === 'HUMIDITY_LOW') {
    return alert.currentValue < alert.threshold;
  }
  return alert.currentValue >= alert.threshold;
}

export default function AlertsCenterPage() {
  const capabilities = useAuthStore((s) => s.capabilities);
  const queryClient = useQueryClient();
  const stompConnected = useStompConnectionState();
  const { locale, t } = useI18n();
  const { pushToast, audioMuted, setAudioMuted } = useToast();

  const [selectedRoomId, setSelectedRoomId] = useState<string>('');
  const [selectedType, setSelectedType] = useState<AlertType | ''>('');
  const [selectedStatus, setSelectedStatus] = useState<AlertStatus | ''>('');
  const [sortBy, setSortBy] = useState<'startedAt' | 'severity'>('startedAt');
  const [page, setPage] = useState<number>(0);
  const [detailAlertId, setDetailAlertId] = useState<string | null>(null);
  const [detailAlertSnapshot, setDetailAlertSnapshot] =
    useState<AlertResponse | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const roomParam = params.get('roomId');
    if (roomParam) {
      setSelectedRoomId(roomParam);
      setPage(0);
    }
  }, []);

  const fallbackPollingMs = stompConnected ? (false as const) : 15000;
  const unreadCountQuery = useUnreadAlertsCountQuery(
    capabilities.canViewAlerts,
    fallbackPollingMs
  );
  const unassignedCountQuery = useUnassignedAlertsCountQuery(
    capabilities.canViewAlerts,
    fallbackPollingMs
  );
  const roomsQuery = useAllRoomsQuery({}, capabilities.canViewAlerts);
  const devicesQuery = useAllDevicesQuery({}, capabilities.canViewDevices);

  const filterParams = useMemo(
    () => ({
      roomId: selectedRoomId || undefined,
      type: selectedType || undefined,
      status: selectedStatus || undefined,
      sortBy,
      direction: 'DESC' as const,
      page,
      size: PAGE_SIZE,
    }),
    [selectedRoomId, selectedType, selectedStatus, sortBy, page]
  );

  const alertsQuery = useAlertsQuery(
    filterParams,
    capabilities.canViewAlerts,
    fallbackPollingMs
  );
  const updateWorkflowMutation = useUpdateAlertWorkflowMutation();

  const rooms = useMemo(
    () => roomsQuery.data?.content ?? [],
    [roomsQuery.data]
  );
  const devices = useMemo(
    () => devicesQuery.data?.content ?? [],
    [devicesQuery.data]
  );

  const roomParsedMap = useMemo(() => {
    const map = new Map<
      string,
      { shortName: string; fullName: string; code: string; floor: number }
    >();
    for (const r of rooms) {
      const parsed = parseRoomDisplay(r);
      map.set(r.id, {
        shortName: parsed.shortName,
        fullName: parsed.fullName,
        code: parsed.code,
        floor: r.floor,
      });
    }
    return map;
  }, [rooms]);

  const resolveRoomInfo = (roomId?: string | null) => {
    if (!roomId) {
      return {
        shortName: t.alerts.globalRoom,
        fullName: t.alerts.globalRoom,
        code: '',
      };
    }
    const found = roomParsedMap.get(roomId);
    if (found) return found;
    return { shortName: roomId, fullName: roomId, code: '' };
  };

  const openDetailDrawer = (alert: AlertResponse) => {
    setDetailAlertId(alert.id);
    setDetailAlertSnapshot(alert);
  };

  const closeDetailDrawer = () => {
    setDetailAlertId(null);
    setDetailAlertSnapshot(null);
  };

  const handleWorkflowError = (err: unknown, fallback: string) => {
    const isConflict =
      err instanceof ApiError &&
      (err.httpStatus === 409 || err.code === 4090);
    if (isConflict) {
      void queryClient.invalidateQueries({ queryKey: ['alerts'] });
    }
    const msg = isConflict
      ? t.alerts.workflowConflictReloaded
      : err instanceof ApiError
        ? getFriendlyErrorMessage(err.code, err.httpStatus, locale)
        : fallback;
    pushToast({
      title: t.alerts.actionFailedTitle,
      message: msg,
      variant: 'danger',
    });
  };

  const handleClaimAlert = async (alert: AlertResponse) => {
    try {
      const updated = await updateWorkflowMutation.mutateAsync({
        id: alert.id,
        body: { workflowStatus: 'IN_PROGRESS' },
      });
      if (updated && detailAlertId === alert.id) {
        setDetailAlertSnapshot(updated);
      }
      const roomInfo = resolveRoomInfo(alert.roomId);
      pushToast({
        title: t.alerts.claimSuccessTitle,
        message: t.alerts.claimSuccessMessage(roomInfo.shortName),
        variant: 'success',
      });
    } catch (err) {
      handleWorkflowError(err, t.alerts.claimErrorFallback);
    }
  };

  const handleSelectQuickTag = async (
    alert: AlertResponse,
    tag: QuickResolutionTagOption,
    snoozeMinutes?: number
  ) => {
    try {
      const body: {
        workflowStatus: 'RESOLVED';
        resolutionTag: string;
        handlingNote: string;
        snoozeMinutes?: number;
      } = {
        workflowStatus: 'RESOLVED',
        resolutionTag: tag.code,
        handlingNote: alert.handlingNote?.trim() || tag.defaultNoteVi,
      };
      if (typeof snoozeMinutes === 'number') {
        body.snoozeMinutes = snoozeMinutes;
      }
      await updateWorkflowMutation.mutateAsync({
        id: alert.id,
        body,
      });
      closeDetailDrawer();
      const roomInfo = resolveRoomInfo(alert.roomId);
      pushToast({
        title: t.alerts.resolveSuccessTitle,
        message: t.alerts.resolveSuccessMessage(tag.labelVi, roomInfo.shortName),
        variant: 'success',
      });
    } catch (err) {
      handleWorkflowError(err, t.alerts.resolveErrorFallback);
    }
  };

  const handleSaveWorkflow = async (
    alert: AlertResponse,
    payload: { assignedTo?: string; handlingNote?: string }
  ) => {
    try {
      const updated = await updateWorkflowMutation.mutateAsync({
        id: alert.id,
        body: {
          workflowStatus: alert.status === 'RESOLVED' ? 'RESOLVED' : undefined,
          assignedTo: payload.assignedTo,
          handlingNote: payload.handlingNote,
        },
      });
      if (updated && detailAlertId === alert.id) {
        setDetailAlertSnapshot(updated);
      }
      pushToast({
        title: t.common.save,
        message: '',
        variant: 'success',
      });
    } catch (err) {
      handleWorkflowError(err, t.errors[9999]);
    }
  };

  const hasActiveFilters = Boolean(
    selectedRoomId || selectedType || selectedStatus
  );

  const handleResetFilters = () => {
    setSelectedRoomId('');
    setSelectedType('');
    setSelectedStatus('');
    setPage(0);
  };

  if (!capabilities.canViewAlerts) {
    return (
      <div className="page">
        <PageHeader title={t.alerts.title} />
        <ForbiddenState />
      </div>
    );
  }

  const unreadCount = unreadCountQuery.data ?? 0;
  const alertsPage = alertsQuery.data;
  const alerts = alertsPage?.content ?? [];
  const hasServerUnassigned = typeof unassignedCountQuery.data === 'number';
  const pageUnassignedCount = alerts.filter(
    (a) => a.status !== 'RESOLVED' && !a.assignedTo
  ).length;
  const unassignedCount = hasServerUnassigned
    ? unassignedCountQuery.data!
    : pageUnassignedCount;

  const detailAlert = detailAlertId
    ? (alerts.find((a) => a.id === detailAlertId) ??
      (detailAlertSnapshot?.id === detailAlertId ? detailAlertSnapshot : null))
    : null;

  const summaryItems: SummaryStripItem[] = [
    {
      key: 'open',
      label: t.alerts.summaryOpen,
      value: unreadCountQuery.isLoading ? '--' : unreadCount,
      valueTone: unreadCount > 0 ? 'danger' : 'ok',
    },
    {
      key: 'unassigned',
      label: t.alerts.summaryUnassigned,
      value:
        alertsQuery.isLoading && !hasServerUnassigned ? '--' : unassignedCount,
      unit: hasServerUnassigned ? undefined : `(${t.alerts.summaryUnassignedPageHint})`,
      valueTone: unassignedCount > 0 ? 'warn' : 'default',
    },
    {
      key: 'total',
      label: t.alerts.summaryTotal,
      value: alertsQuery.isLoading ? '--' : alertsPage?.totalElements ?? 0,
    },
  ];

  return (
    <div className="page">

      <PageHeader
        title={t.alerts.title}
        actions={
          <>
            <Button
              variant="secondary"
              size="md"
              onClick={() => setAudioMuted(!audioMuted)}
              aria-label={audioMuted ? t.alerts.bellOff : t.alerts.bellOn}
            >
              {audioMuted ? (
                <VolumeX size={16} strokeWidth={1.5} aria-hidden="true" />
              ) : (
                <Volume2 size={16} strokeWidth={1.5} aria-hidden="true" />
              )}
              <span>{audioMuted ? t.alerts.bellOff : t.alerts.bellOn}</span>
            </Button>

            <Button
              variant="secondary"
              size="md"
              onClick={() => {
                setSortBy((prev) =>
                  prev === 'startedAt' ? 'severity' : 'startedAt'
                );
                setPage(0);
              }}
            >
              <ArrowUpDown size={16} strokeWidth={1.5} aria-hidden="true" />
              <span>
                {t.alerts.sortPrefix}:{' '}
                {sortBy === 'severity'
                  ? t.alerts.sortSeverity
                  : t.alerts.sortNewest}
              </span>
            </Button>

            <Button
              variant="secondary"
              size="md"
              onClick={() => {
                void alertsQuery.refetch();
                void unreadCountQuery.refetch();
                void unassignedCountQuery.refetch();
              }}
              aria-label={t.common.refresh}
            >
              <RotateCw size={16} strokeWidth={1.5} aria-hidden="true" />
              <span>{t.common.refresh}</span>
            </Button>
          </>
        }
      />

      <SummaryStrip items={summaryItems} ariaLabel={t.alerts.title} />

      <div className="rounded-surface border border-border-base bg-surface p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
          <div className="min-w-0 flex-1">
            <label
              htmlFor="filter-room"
              className="mb-1 block text-caption font-medium text-ink-muted"
            >
              {t.alerts.filterRoom}
            </label>
            <Select
              id="filter-room"
              value={selectedRoomId}
              onChange={(e) => {
                setSelectedRoomId(e.target.value);
                setPage(0);
              }}
            >
              <option value="">{t.alerts.allRooms}</option>
              {rooms.map((room) => {
                const parsed = parseRoomDisplay(room);
                return (
                  <option key={room.id} value={room.id}>
                    {t.common.floor(room.floor)} — {parsed.shortName} (
                    {parsed.code})
                  </option>
                );
              })}
            </Select>
          </div>

          <div className="min-w-0 flex-1">
            <label
              htmlFor="filter-type"
              className="mb-1 block text-caption font-medium text-ink-muted"
            >
              {t.alerts.filterType}
            </label>
            <Select
              id="filter-type"
              value={selectedType}
              onChange={(e) => {
                setSelectedType(e.target.value as AlertType | '');
                setPage(0);
              }}
            >
              <option value="">{t.alerts.allTypes}</option>
              {ALERT_TYPES.map((type) => (
                <option key={type} value={type}>
                  {t.alerts.types[type]}
                </option>
              ))}
            </Select>
          </div>

          <div className="min-w-0 flex-1">
            <label
              htmlFor="filter-status"
              className="mb-1 block text-caption font-medium text-ink-muted"
            >
              {t.alerts.filterStatus}
            </label>
            <Select
              id="filter-status"
              value={selectedStatus}
              onChange={(e) => {
                setSelectedStatus(e.target.value as AlertStatus | '');
                setPage(0);
              }}
            >
              <option value="">{t.alerts.allStatuses}</option>
              {ALERT_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {t.alerts.statuses[st]}
                </option>
              ))}
            </Select>
          </div>

          <div className="flex shrink-0 items-end">
            <Button
              variant="secondary"
              size="md"
              onClick={handleResetFilters}
              disabled={!hasActiveFilters}
            >
              {t.common.reset}
            </Button>
          </div>
        </div>
      </div>

      {alertsQuery.isLoading ? (
        <div
          className="space-y-3 rounded-surface border border-border-base bg-surface p-4"
          aria-busy="true"
        >
          {Array.from({ length: 5 }).map((_, idx) => (
            <Skeleton key={idx} className="h-12 w-full" />
          ))}
        </div>
      ) : alertsQuery.isError ? (
        <ErrorBanner
          message={
            alertsQuery.error instanceof ApiError
              ? alertsQuery.error.message
              : t.errors[9999]
          }
          onRetry={() => void alertsQuery.refetch()}
        />
      ) : alerts.length === 0 ? (
        <EmptyState
          title={t.alerts.emptyTitle}
          description={t.alerts.emptyDescription}
          actionLabel={hasActiveFilters ? t.alerts.clearFilters : undefined}
          onAction={hasActiveFilters ? handleResetFilters : undefined}
        />
      ) : (
        <TableSurface>
          <TableScroll>
            <Table>
              <TableHead>
                <TableRow>
                  <TableHeaderCell>{t.alerts.columns.severity}</TableHeaderCell>
                  <TableHeaderCell>{t.alerts.columns.incident}</TableHeaderCell>
                  <TableHeaderCell>{t.alerts.columns.room}</TableHeaderCell>
                  <TableHeaderCell align="right">
                    {t.alerts.columns.valueThreshold}
                  </TableHeaderCell>
                  <TableHeaderCell align="right">
                    {t.alerts.columns.time}
                  </TableHeaderCell>
                  <TableHeaderCell>{t.alerts.columns.status}</TableHeaderCell>
                  <TableHeaderCell align="right">
                    {t.alerts.columns.actions}
                  </TableHeaderCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {alerts.map((alert) => {
                  const valueFormat = resolveAlertValueFormat(alert);
                  const roomInfo = resolveRoomInfo(alert.roomId);
                  const floorplanTarget = resolveAlertFloorplanTarget(
                    alert,
                    rooms,
                    devices
                  );
                  const isResolved = alert.status === 'RESOLVED';
                  const isClaimed =
                    !isResolved &&
                    (alert.workflowStatus === 'IN_PROGRESS' ||
                      Boolean(alert.assignedTo));
                  const canShowClaim =
                    capabilities.canAcknowledgeAlert &&
                    !isResolved &&
                    !isClaimed;
                  const canShowResolve = capabilities.canResolveAlert;
                  const isMutatingThis =
                    updateWorkflowMutation.isPending &&
                    updateWorkflowMutation.variables?.id === alert.id;
                  const exceeding = isAlertValueExceeding(alert);

                  const menuItems: RowActionItem[] = [
                    {
                      key: 'details',
                      label: t.alerts.viewDetails,
                      onClick: () => openDetailDrawer(alert),
                    },
                    {
                      key: 'map',
                      label: t.alerts.viewOnMap,
                      href: floorplanTarget.href,
                    },
                  ];
                  if (canShowResolve && isResolved) {
                    menuItems.push({
                      key: 'edit-label',
                      label: t.alerts.editLabel,
                      onClick: () => openDetailDrawer(alert),
                    });
                  }

                  return (
                    <TableRow key={alert.id}>
                      <TableCell nowrap>
                        <AlertSeverityBadge severity={alert.severity} />
                      </TableCell>

                      <TableCell nowrap>
                        <AlertTypeBadge type={alert.type} />
                      </TableCell>

                      <TableCell className="max-w-[260px]">
                        <button
                          type="button"
                          onClick={() => openDetailDrawer(alert)}
                          title={roomInfo.fullName}
                          className="block max-w-full text-left"
                        >
                          <span className="block truncate font-medium text-ink hover:text-primary">
                            {roomInfo.shortName}
                          </span>
                          {roomInfo.code && (
                            <span className="block truncate font-mono text-caption text-ink-muted">
                              {roomInfo.code}
                            </span>
                          )}
                        </button>
                        {!isResolved && (
                          <p
                            data-testid={`alert-action-hint-${alert.id}`}
                            className="mt-1 text-caption leading-snug text-ink-muted"
                          >
                            <span className="font-medium text-ink">
                              {t.alerts.actionHintLabel}:
                            </span>{' '}
                            {resolveAlertActionHint(
                              alert,
                              rooms.find((r) => r.id === alert.roomId)?.type ?? null,
                              locale
                            )}
                          </p>
                        )}
                      </TableCell>

                      <TableCell align="right" numeric nowrap>
                        {valueFormat.isOffline ? (
                          <span
                            className={
                              exceeding
                                ? 'font-medium text-status-danger'
                                : 'text-ink'
                            }
                          >
                            {t.alerts.disconnectedValue}
                          </span>
                        ) : (
                          <span
                            className={
                              exceeding
                                ? 'font-medium text-status-danger'
                                : 'text-ink'
                            }
                          >
                            {formatThresholdComparison(
                              alert.currentValue,
                              alert.threshold,
                              valueFormat.decimals,
                              valueFormat.unit,
                              locale
                            )}
                          </span>
                        )}
                      </TableCell>

                      <TableCell align="right" numeric nowrap>
                        <span className="text-ink-muted">
                          {formatDateTime(alert.startedAt, locale)}
                        </span>
                      </TableCell>

                      <TableCell nowrap>
                        {alert.sensorRecovered && !isResolved ? (
                          <span data-testid={`alerts-row-recovered-${alert.id}`}>
                            <StatusIndicator
                              tone="ok"
                              label={t.alerts.stabilized}
                            />
                          </span>
                        ) : (
                          <AlertStatusBadge status={alert.status} />
                        )}
                      </TableCell>

                      <TableCell align="right" nowrap>
                        <div className="inline-flex items-center justify-end gap-2">
                          {canShowClaim ? (
                            <Button
                              variant="secondary"
                              size="sm"
                              data-testid={`alerts-claim-${alert.id}`}
                              disabled={isMutatingThis}
                              onClick={() => void handleClaimAlert(alert)}
                            >
                              {t.alerts.claim}
                            </Button>
                          ) : canShowResolve && !isResolved ? (
                            <Button
                              variant="secondary"
                              size="sm"
                              data-testid={`alerts-resolve-toggle-${alert.id}`}
                              disabled={isMutatingThis}
                              onClick={() => openDetailDrawer(alert)}
                            >
                              {t.alerts.resolve}
                            </Button>
                          ) : (
                            <Button
                              variant="text"
                              size="sm"
                              onClick={() => openDetailDrawer(alert)}
                            >
                              {t.common.details}
                            </Button>
                          )}

                          <RowActionMenu
                            items={menuItems}
                            testId={`alerts-menu-${alert.id}`}
                          />
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableScroll>

          <PaginationBar
            page={alertsPage?.page ?? page}
            totalPages={alertsPage?.totalPages ?? 1}
            totalElements={alertsPage?.totalElements ?? alerts.length}
            onPageChange={(nextPage) => setPage(nextPage)}
          />
        </TableSurface>
      )}

      <AlertDetailDrawer
        alert={detailAlert}
        roomLabel={
          detailAlert ? resolveRoomInfo(detailAlert.roomId).shortName : ''
        }
        floorplanHref={
          detailAlert
            ? resolveAlertFloorplanTarget(detailAlert, rooms, devices).href
            : '/floorplan'
        }
        canAcknowledge={capabilities.canAcknowledgeAlert}
        canResolve={capabilities.canResolveAlert}
        isPending={
          updateWorkflowMutation.isPending &&
          updateWorkflowMutation.variables?.id === detailAlert?.id
        }
        onClose={closeDetailDrawer}
        onClaim={handleClaimAlert}
        onSelectQuickTag={handleSelectQuickTag}
        onSaveWorkflow={handleSaveWorkflow}
      />
    </div>
  );
}
