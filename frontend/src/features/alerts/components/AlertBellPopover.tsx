'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  Bell,
  RotateCw,
  ShieldCheck,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  Button,
  Input,
  useToast,
} from '@/components/ui/primitives';
import {
  AlertSeverityBadge,
  AlertStatusBadge,
  AlertTypeBadge,
  resolveAlertValueFormat,
} from '@/features/alerts/components/AlertBadges';
import { resolveAlertFloorplanTarget } from '@/features/alerts/navigation';
import { resolveAlertActionHint } from '@/features/alerts/actionHints';
import {
  type QuickResolutionTagOption,
  resolveQuickTagsForAlert,
  resolveResolutionTagLabel,
} from '@/features/alerts/quickTags';
import {
  useAlertsQuery,
  useUpdateAlertWorkflowMutation,
} from '@/features/alerts/queries';
import { useDevicesQuery } from '@/features/devices/queries';
import { useRoomsQuery } from '@/features/rooms/queries';
import { useI18n } from '@/i18n';
import {
  formatDateTime,
  formatRelativeTime,
} from '@/lib/format/datetime';
import {
  formatBottleneckReason,
  formatThresholdComparison,
} from '@/lib/format/metrics';
import { parseRoomDisplay } from '@/lib/format/roomDisplay';
import { ApiError } from '@/lib/http/error-mapper';
import { upsertRealtimeAlertList } from '@/lib/realtime/stomp-client';
import type { AlertResponse } from '@/types/api';

export interface AlertBellPopoverProps {
  unreadCount: number;
  realtimeAlerts: readonly AlertResponse[];
  onAlertUpdated?: (updated: AlertResponse) => void;
  canViewAlerts: boolean;
  canAcknowledgeAlert: boolean;
  canResolveAlert: boolean;
  canViewDevices: boolean;
}

type BellFilterTab = 'OPEN' | 'ALL';

export function AlertBellPopover({
  unreadCount,
  realtimeAlerts,
  onAlertUpdated,
  canViewAlerts,
  canAcknowledgeAlert,
  canResolveAlert,
  canViewDevices,
}: AlertBellPopoverProps) {
  const router = useRouter();
  const { locale, t } = useI18n();
  const containerRef = useRef<HTMLDivElement>(null);
  const { audioMuted, setAudioMuted } = useToast();

  const [open, setOpen] = useState(false);
  const [filterTab, setFilterTab] = useState<BellFilterTab>('OPEN');
  const [pickingTagAlertId, setPickingTagAlertId] = useState<string | null>(
    null
  );
  const [editingAlertId, setEditingAlertId] = useState<string | null>(null);
  const [assigneeDraft, setAssigneeDraft] = useState('');
  const [noteDraft, setNoteDraft] = useState('');
  const [pendingAlertId, setPendingAlertId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    variant: 'success' | 'danger';
    text: string;
  } | null>(null);

  const alertsQuery = useAlertsQuery(
    {
      page: 0,
      size: 30,
      sortBy: 'severity',
      direction: 'DESC',
    },
    open && canViewAlerts
  );
  const roomsQuery = useRoomsQuery(
    { page: 0, size: 100 },
    open && canViewAlerts
  );
  const devicesQuery = useDevicesQuery(
    { page: 0, size: 100 },
    open && canViewDevices
  );

  const updateWorkflowMutation = useUpdateAlertWorkflowMutation();

  useEffect(() => {
    if (!open) return;

    const handleMouseDown = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  useEffect(() => {
    if (!feedback) return;
    const timer = setTimeout(() => setFeedback(null), 3500);
    return () => clearTimeout(timer);
  }, [feedback]);

  const rooms = useMemo(
    () => roomsQuery.data?.content ?? [],
    [roomsQuery.data]
  );
  const devices = useMemo(
    () => devicesQuery.data?.content ?? [],
    [devicesQuery.data]
  );

  const roomLabelMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of rooms) {
      const parsed = parseRoomDisplay(r);
      map.set(r.id, `${parsed.shortName} (${parsed.code})`);
    }
    return map;
  }, [rooms]);

  const mergedAlerts = useMemo(() => {
    let list: AlertResponse[] = alertsQuery.data?.content
      ? [...alertsQuery.data.content]
      : [];
    for (const rt of realtimeAlerts) {
      list = upsertRealtimeAlertList(list, rt, {
        sortBy: 'severity',
        direction: 'DESC',
        maxSize: 50,
      });
    }
    return list;
  }, [alertsQuery.data, realtimeAlerts]);

  const openAlerts = useMemo(
    () => mergedAlerts.filter((a) => a.status !== 'RESOLVED'),
    [mergedAlerts]
  );

  const displayedAlerts = filterTab === 'OPEN' ? openAlerts : mergedAlerts;

  const resolveRoomLabel = (roomId?: string | null) => {
    if (!roomId) return t.alerts.globalRoom;
    return roomLabelMap.get(roomId) ?? roomId;
  };

  const handleClaimAlert = async (alert: AlertResponse) => {
    setPendingAlertId(alert.id);
    setFeedback(null);
    try {
      const updated = await updateWorkflowMutation.mutateAsync({
        id: alert.id,
        body: { workflowStatus: 'IN_PROGRESS' },
      });
      if (updated) onAlertUpdated?.(updated);
      setFeedback({
        variant: 'success',
        text: t.alerts.claimSuccessMessage(resolveRoomLabel(alert.roomId)),
      });
    } catch (err) {
      setFeedback({
        variant: 'danger',
        text:
          err instanceof ApiError ? err.message : t.alerts.claimErrorFallback,
      });
    } finally {
      setPendingAlertId(null);
    }
  };

  const handleSelectQuickTag = async (
    alert: AlertResponse,
    tag: QuickResolutionTagOption
  ) => {
    setPendingAlertId(alert.id);
    setFeedback(null);
    try {
      const updated = await updateWorkflowMutation.mutateAsync({
        id: alert.id,
        body: {
          workflowStatus: 'RESOLVED',
          resolutionTag: tag.code,
          handlingNote: alert.handlingNote?.trim() || tag.defaultNoteVi,
        },
      });
      if (updated) onAlertUpdated?.(updated);
      setPickingTagAlertId(null);
      setEditingAlertId(null);
      setFeedback({
        variant: 'success',
        text: t.alerts.resolveSuccessMessage(
          tag.labelVi,
          resolveRoomLabel(alert.roomId)
        ),
      });
    } catch (err) {
      setFeedback({
        variant: 'danger',
        text:
          err instanceof ApiError ? err.message : t.alerts.resolveErrorFallback,
      });
    } finally {
      setPendingAlertId(null);
    }
  };

  const handleOpenWorkflowEdit = (alert: AlertResponse) => {
    if (editingAlertId === alert.id) {
      setEditingAlertId(null);
      return;
    }
    setEditingAlertId(alert.id);
    setAssigneeDraft(alert.assignedTo ?? '');
    setNoteDraft(alert.handlingNote ?? '');
  };

  const handleSaveWorkflow = async (alert: AlertResponse) => {
    setPendingAlertId(alert.id);
    setFeedback(null);
    try {
      const updated = await updateWorkflowMutation.mutateAsync({
        id: alert.id,
        body: {
          workflowStatus:
            alert.status === 'RESOLVED' ? 'RESOLVED' : undefined,
          assignedTo:
            alert.status === 'RESOLVED'
              ? undefined
              : assigneeDraft.trim() || undefined,
          handlingNote: noteDraft.trim() || undefined,
        },
      });
      if (updated) onAlertUpdated?.(updated);
      setEditingAlertId(null);
      setFeedback({
        variant: 'success',
        text: t.common.save,
      });
    } catch (err) {
      setFeedback({
        variant: 'danger',
        text: err instanceof ApiError ? err.message : t.errors[9999],
      });
    } finally {
      setPendingAlertId(null);
    }
  };

  const handleLocateOnMap = (alert: AlertResponse) => {
    const target = resolveAlertFloorplanTarget(alert, rooms, devices);
    setOpen(false);
    router.push(target.href);
  };

  if (!canViewAlerts) return null;

  const badgeCount = Math.max(
    unreadCount,
    realtimeAlerts.filter((a) => a.status === 'FIRING' && !a.sensorRecovered)
      .length
  );

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        data-testid="alert-bell-button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={t.alerts.bellUnreadLabel(badgeCount)}
        title={t.alerts.bellTitle}
        className={`inline-flex h-9 items-center gap-1.5 rounded-control border px-2.5 text-body transition-colors ${
          open
            ? 'border-primary bg-primary-soft text-primary'
            : 'border-border-input bg-surface text-ink hover:bg-page'
        }`}
      >
        <Bell size={16} strokeWidth={1.5} aria-hidden="true" />
        {badgeCount > 0 && (
          <span
            data-testid="alert-bell-badge"
            className="rounded-badge bg-status-danger-bg px-1.5 py-0.5 text-caption font-medium tabular-nums text-status-danger"
          >
            {badgeCount > 99 ? '99+' : badgeCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={t.alerts.bellTitle}
          data-testid="alert-bell-popover"
          className="absolute right-0 top-full z-50 mt-2 flex max-h-[min(82vh,640px)] w-[min(460px,calc(100vw-24px))] flex-col overflow-hidden rounded-surface border border-border-base bg-surface shadow-overlay"
        >

          <div className="flex items-center justify-between gap-2 border-b border-border-base bg-surface px-4 py-3">
            <div className="flex items-center gap-2">
              <h2 className="text-section font-semibold text-ink">
                {t.alerts.bellTitle}
              </h2>
              <span className="rounded-badge bg-status-danger-bg px-2 py-0.5 text-caption font-medium tabular-nums text-status-danger">
                {openAlerts.length}
              </span>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                data-testid="bell-audio-toggle"
                onClick={() => setAudioMuted(!audioMuted)}
                aria-label={audioMuted ? t.alerts.bellOff : t.alerts.bellOn}
                title={audioMuted ? t.alerts.bellOff : t.alerts.bellOn}
                className="btn-icon"
              >
                {audioMuted ? (
                  <VolumeX size={16} strokeWidth={1.5} className="text-ink-muted" aria-hidden="true" />
                ) : (
                  <Volume2 size={16} strokeWidth={1.5} className="text-primary" aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                onClick={() => void alertsQuery.refetch()}
                aria-label={t.common.refresh}
                title={t.common.refresh}
                className="btn-icon"
              >
                <RotateCw
                  size={16}
                  strokeWidth={1.5}
                  className={alertsQuery.isFetching ? 'animate-spin' : ''}
                  aria-hidden="true"
                />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label={t.common.closeDialog}
                className="btn-icon"
              >
                <X size={16} strokeWidth={1.5} aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 border-b border-border-base px-4 py-2">
            <div className="segmented" role="group" aria-label={t.alerts.filterStatus}>
              <button
                type="button"
                data-testid="bell-filter-open"
                onClick={() => setFilterTab('OPEN')}
                className={
                  filterTab === 'OPEN'
                    ? 'segmented-item-active'
                    : 'segmented-item'
                }
              >
                {t.alerts.bellTabOpen} ({openAlerts.length})
              </button>
              <button
                type="button"
                data-testid="bell-filter-all"
                onClick={() => setFilterTab('ALL')}
                className={
                  filterTab === 'ALL'
                    ? 'segmented-item-active'
                    : 'segmented-item'
                }
              >
                {t.alerts.bellTabAll} ({mergedAlerts.length})
              </button>
            </div>
          </div>

          {feedback && (
            <div
              role="status"
              data-testid="bell-feedback-banner"
              className={`border-b border-border-base px-4 py-2 text-caption font-medium ${
                feedback.variant === 'danger'
                  ? 'bg-status-danger-bg text-status-danger'
                  : 'bg-status-ok-bg text-status-ok'
              }`}
            >
              {feedback.text}
            </div>
          )}

          <div className="flex-1 divide-y divide-border-base overflow-y-auto">
            {alertsQuery.isLoading && displayedAlerts.length === 0 ? (
              <div className="space-y-3 p-4">
                <div className="h-20 animate-pulse rounded-control bg-status-empty-bg" />
                <div className="h-20 animate-pulse rounded-control bg-status-empty-bg" />
              </div>
            ) : displayedAlerts.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
                <ShieldCheck
                  size={20}
                  strokeWidth={1.5}
                  className="text-status-ok"
                  aria-hidden="true"
                />
                <p className="mt-2 text-body font-medium text-ink">
                  {t.alerts.bellEmpty}
                </p>
              </div>
            ) : (
              displayedAlerts.map((alert) => {
                const valueFmt = resolveAlertValueFormat(alert);
                const formattedMessage = alert.message
                  ? formatBottleneckReason(alert.message, locale)
                  : `${alert.hardwareId ?? alert.deviceId ?? ''}`;
                const isBusy = pendingAlertId === alert.id;
                const isEditing = editingAlertId === alert.id;
                const isResolved = alert.status === 'RESOLVED';
                const isClaimed =
                  !isResolved &&
                  (alert.workflowStatus === 'IN_PROGRESS' ||
                    Boolean(alert.assignedTo));
                const showQuickTags =
                  pickingTagAlertId === alert.id ||
                  (!isResolved && Boolean(alert.sensorRecovered));
                const quickTags = resolveQuickTagsForAlert(alert, locale);
                const tagLabel = resolveResolutionTagLabel(
                  alert.resolutionTag,
                  locale
                );
                const spreadCount =
                  (alert.affectedNodes?.length ?? 0) > 1
                    ? (alert.affectedNodes?.length ?? 1) - 1
                    : 0;

                return (
                  <article
                    key={alert.id}
                    data-testid={`bell-alert-item-${alert.id}`}
                    className="space-y-2 bg-surface p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <AlertSeverityBadge severity={alert.severity} />
                        <AlertStatusBadge status={alert.status} />
                        {alert.sensorRecovered && !isResolved && (
                          <span
                            data-testid={`bell-recovered-badge-${alert.id}`}
                            className="rounded-badge bg-status-ok-bg px-2 py-0.5 text-caption font-medium text-status-ok"
                          >
                            {t.alerts.stabilized}
                          </span>
                        )}
                      </div>
                      <span
                        className="text-caption tabular-nums text-ink-muted"
                        title={formatDateTime(alert.startedAt, locale)}
                      >
                        {formatRelativeTime(alert.startedAt, Date.now(), locale)}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-body">
                      <AlertTypeBadge type={alert.type} />
                      <div className="flex flex-wrap items-center gap-2 text-caption text-ink-muted">
                        <span className="font-medium text-ink">
                          {resolveRoomLabel(alert.roomId)}
                        </span>
                        {alert.hardwareId && (
                          <span className="font-mono text-caption text-ink-muted">
                            {alert.hardwareId}
                          </span>
                        )}
                        {spreadCount > 0 && (
                          <span className="text-caption text-ink-muted">
                            ({t.alerts.spreadCount(spreadCount)})
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <p className="text-body text-ink">{formattedMessage}</p>
                      {!isResolved && (
                        <p
                          data-testid={`alert-action-hint-${alert.id}`}
                          className="text-caption leading-snug text-ink-muted"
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
                      {!valueFmt.isOffline &&
                        (alert.currentValue != null ||
                          alert.threshold != null) && (
                          <p className="text-caption font-medium tabular-nums text-status-danger">
                            {formatThresholdComparison(
                              alert.currentValue,
                              alert.threshold,
                              valueFmt.decimals,
                              valueFmt.unit,
                              locale
                            )}
                          </p>
                        )}
                    </div>

                    {(alert.assignedTo || tagLabel || alert.handlingNote) && (
                      <div className="flex flex-wrap items-center gap-2 text-caption text-ink-muted">
                        {alert.assignedTo && <span>{alert.assignedTo}</span>}
                        {tagLabel && (
                          <span className="rounded-badge bg-status-ok-bg px-1.5 py-0.5 text-status-ok">
                            {tagLabel}
                          </span>
                        )}
                        {alert.handlingNote && <span>{alert.handlingNote}</span>}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                      <Button
                        variant="text"
                        size="sm"
                        data-testid={`bell-locate-${alert.id}`}
                        onClick={() => handleLocateOnMap(alert)}
                      >
                        {t.alerts.viewOnMap}
                      </Button>

                      {canAcknowledgeAlert && !isResolved && !isClaimed && (
                        <Button
                          variant="primary"
                          size="sm"
                          data-testid={`bell-ack-${alert.id}`}
                          disabled={isBusy}
                          onClick={() => void handleClaimAlert(alert)}
                        >
                          {t.alerts.claim}
                        </Button>
                      )}

                      {canResolveAlert && (
                        <Button
                          variant={isResolved ? 'secondary' : 'secondary'}
                          size="sm"
                          data-testid={`bell-resolve-${alert.id}`}
                          disabled={isBusy}
                          onClick={() =>
                            setPickingTagAlertId((prev) =>
                              prev === alert.id ? null : alert.id
                            )
                          }
                        >
                          {isResolved ? t.alerts.editLabel : t.alerts.resolve}
                        </Button>
                      )}

                      {canAcknowledgeAlert && (
                        <Button
                          variant="text"
                          size="sm"
                          data-testid={`bell-edit-workflow-${alert.id}`}
                          onClick={() => handleOpenWorkflowEdit(alert)}
                        >
                          {isEditing ? t.common.close : t.alerts.noteLabel}
                        </Button>
                      )}
                    </div>

                    {canResolveAlert && showQuickTags && (
                      <div
                        data-testid={`bell-quick-tags-${alert.id}`}
                        className="flex flex-wrap gap-2 rounded-control border border-border-base bg-page p-2"
                      >
                        {quickTags.map((tag) => (
                          <button
                            key={tag.code}
                            type="button"
                            disabled={isBusy}
                            data-testid={`bell-tag-${alert.id}-${tag.code}`}
                            onClick={() => void handleSelectQuickTag(alert, tag)}
                            className="h-8 rounded-control border border-border-input bg-surface px-3 text-caption font-medium text-ink transition-colors hover:border-primary hover:bg-primary-soft hover:text-primary disabled:opacity-50"
                          >
                            {tag.labelVi}
                          </button>
                        ))}
                      </div>
                    )}

                    {isEditing && (
                      <div className="space-y-3 rounded-control border border-border-base bg-page p-3">
                        {!isResolved && (
                          <div>
                            <label
                              htmlFor={`bell-assignee-${alert.id}`}
                              className="mb-1 block text-caption font-medium text-ink-muted"
                            >
                              {t.alerts.assigneeLabel}
                            </label>
                            <Input
                              id={`bell-assignee-${alert.id}`}
                              type="text"
                              value={assigneeDraft}
                              onChange={(e) => setAssigneeDraft(e.target.value)}
                              placeholder={t.alerts.assigneePlaceholder}
                            />
                          </div>
                        )}
                        <div>
                          <label
                            htmlFor={`bell-note-${alert.id}`}
                            className="mb-1 block text-caption font-medium text-ink-muted"
                          >
                            {t.alerts.noteLabel}
                          </label>
                          <Input
                            id={`bell-note-${alert.id}`}
                            type="text"
                            value={noteDraft}
                            onChange={(e) => setNoteDraft(e.target.value)}
                            placeholder={t.alerts.notePlaceholder}
                          />
                        </div>
                        <div className="flex items-center justify-end gap-2">
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => setEditingAlertId(null)}
                          >
                            {t.common.cancel}
                          </Button>
                          <Button
                            variant="primary"
                            size="sm"
                            data-testid={`bell-save-workflow-${alert.id}`}
                            disabled={isBusy}
                            onClick={() => void handleSaveWorkflow(alert)}
                          >
                            {t.common.save}
                          </Button>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })
            )}
          </div>

          <div className="flex items-center justify-between border-t border-border-base bg-surface px-4 py-3">
            <span className="text-caption text-ink-muted tabular-nums">
              {t.common.recordsCount(displayedAlerts.length)}
            </span>
            <Link
              href="/alerts"
              onClick={() => setOpen(false)}
              className="inline-flex items-center gap-1.5 text-body font-medium text-primary hover:text-primary-hover"
            >
              <span>{t.alerts.bellViewAll}</span>
              <ArrowRight size={16} strokeWidth={1.5} aria-hidden="true" />
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
