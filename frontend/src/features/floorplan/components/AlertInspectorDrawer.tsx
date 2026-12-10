'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  MapPin,
  ShieldAlert,
  Tag,
  UserCheck,
} from 'lucide-react';
import {
  TIMING_CONFIG,
  isAlertOverdue,
  resolveEffectiveWorkflowStatus,
} from '@/config/floorplan-hmi.config';
import {
  type QuickResolutionTagOption,
  resolveQuickTagsForAlert,
  resolveResolutionTagLabel,
} from '@/features/alerts/quickTags';
import { resolveAlertActionHint } from '@/features/alerts/actionHints';
import {
  WORKFLOW_STEPS,
  WORKFLOW_STEP_INDEX,
  formatAlertAgeVi,
  groupAlertsByRoom,
  sortAlertsByOperationalPriority,
  summarizeAlertForManagerVi,
} from '@/lib/floorplan/alertWorkflow';
import { useFloorplanI18n, useI18n } from '@/i18n';
import type {
  AlertResponse,
  AlertSeverity,
  AlertWorkflowStatus,
  AlertWorkflowUpdateRequest,
  RoomResponse,
} from '@/types/api';

function severityBadgeClass(sev: AlertSeverity | undefined): string {
  switch (sev) {
    case 'CRITICAL':
    case 'HIGH':
      return 'border-status-danger-border bg-status-danger-bg text-status-danger';
    case 'MEDIUM':
      return 'border-status-warn-border bg-status-warn-bg text-status-warn';
    case 'LOW':
    default:
      return 'border-border-base bg-page text-ink-muted';
  }
}

export interface AlertWorkflowPayloadHandler {
  (alertId: string, body: AlertWorkflowUpdateRequest): void | Promise<unknown>;
}

export interface AlertWorkflowCardProps {
  alert: AlertResponse;
  room?: RoomResponse | null;
  nowMs?: number;
  overdueAlertMs?: number;
  canAcknowledge: boolean;
  canResolve: boolean;
  isSubmitting?: boolean;
  onUpdateWorkflow: AlertWorkflowPayloadHandler;
  onFlyToAlert: (alert: AlertResponse) => void;
}

export function AlertWorkflowCard({
  alert,
  room,
  nowMs = Date.now(),
  overdueAlertMs = TIMING_CONFIG.overdueAlertMs,
  canAcknowledge,
  canResolve,
  isSubmitting = false,
  onUpdateWorkflow,
  onFlyToAlert,
}: AlertWorkflowCardProps) {
  const { fp, locale } = useFloorplanI18n();
  const { t } = useI18n();
  const txt = fp.alerts;
  const sevLabels = fp.summary.severityLabels;
  const effectiveStatus = resolveEffectiveWorkflowStatus(alert);
  const currentStepIdx = WORKFLOW_STEP_INDEX[effectiveStatus];
  const age = formatAlertAgeVi(alert.startedAt, nowMs);
  const overdue = isAlertOverdue(alert, nowMs, overdueAlertMs);
  const summary = useMemo(
    () => summarizeAlertForManagerVi(alert, room),
    [alert, room]
  );

  const [draftStatus, setDraftStatus] =
    useState<AlertWorkflowStatus>(effectiveStatus);
  const [assigneeInput, setAssigneeInput] = useState<string>(
    alert.assignedTo ?? ''
  );
  const [noteInput, setNoteInput] = useState<string>(
    alert.handlingNote ?? ''
  );
  const [snoozeMinutes, setSnoozeMinutes] = useState<number | undefined>(
    undefined
  );
  const [showQuickTagDrawer, setShowQuickTagDrawer] = useState<boolean>(false);

  useEffect(() => {
    setDraftStatus(effectiveStatus);
  }, [alert.id, effectiveStatus]);

  useEffect(() => {
    setAssigneeInput(alert.assignedTo ?? '');
    setNoteInput(alert.handlingNote ?? '');
    setSnoozeMinutes(undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alert.id]);

  const canOperate = canAcknowledge || canResolve;
  const isClosed = effectiveStatus === 'RESOLVED';
  const quickTags = useMemo(
    () => resolveQuickTagsForAlert(alert, locale),
    [alert, locale]
  );
  const tagLabel = resolveResolutionTagLabel(alert.resolutionTag, locale);
  const spreadNodes = useMemo(
    () =>
      (alert.affectedNodes ?? []).filter(
        (n) => n && n.hardwareId && n.hardwareId !== alert.hardwareId
      ),
    [alert.affectedNodes, alert.hardwareId]
  );

  const handleSaveWorkflow = () => {
    const trimmedAssignee = assigneeInput.trim();
    const trimmedNote = noteInput.trim();
    const targetStatus: AlertWorkflowStatus =
      draftStatus === 'NEW' && trimmedAssignee
        ? 'IN_PROGRESS'
        : draftStatus;

    void onUpdateWorkflow(alert.id, {
      workflowStatus: targetStatus,
      assignedTo: trimmedAssignee,
      handlingNote: trimmedNote,
    });
  };

  const handleSelectQuickTag = (tag: QuickResolutionTagOption) => {
    const customNote = noteInput.trim();
    const payload: AlertWorkflowUpdateRequest = {
      workflowStatus: 'RESOLVED',
      resolutionTag: tag.code,
      assignedTo: isClosed ? undefined : assigneeInput.trim() || undefined,
      handlingNote: customNote || tag.defaultNoteVi,
    };
    if (!isClosed && typeof snoozeMinutes === 'number') {
      payload.snoozeMinutes = snoozeMinutes;
    }
    void onUpdateWorkflow(alert.id, payload);
    setShowQuickTagDrawer(false);
  };

  const showQuickTags =
    canResolve &&
    (showQuickTagDrawer ||
      (!isClosed &&
        (Boolean(alert.sensorRecovered) || effectiveStatus === 'IN_PROGRESS')));

  return (
    <article
      data-testid={`alert-workflow-card-${alert.id}`}
      className={`rounded-surface border p-3 text-caption transition-colors ${
        alert.sensorRecovered && !isClosed
          ? 'border-status-good-border bg-status-good-bg/40'
          : overdue
            ? 'border-status-danger-border bg-status-danger-bg/40'
            : 'border-border-base bg-surface'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={`rounded border px-1.5 py-0.5 text-caption font-semibold ${severityBadgeClass(
              alert.severity
            )}`}
          >
            {sevLabels[alert.severity ?? 'MEDIUM']}
          </span>
          <span
            data-testid={`alert-status-pill-${alert.id}`}
            className="rounded border border-border-base bg-page px-1.5 py-0.5 text-caption font-medium text-ink"
          >
            {txt.workflowLabels[effectiveStatus]}
          </span>
          {alert.sensorRecovered && !isClosed && (
            <span
              data-testid={`alert-recovered-pill-${alert.id}`}
              className="rounded border border-status-good-border bg-status-good-bg px-1.5 py-0.5 text-caption font-medium text-status-good"
            >
              {txt.recoveredPending}
            </span>
          )}
          {overdue && (
            <span
              data-testid={`alert-overdue-badge-${alert.id}`}
              className="inline-flex items-center gap-1 rounded border border-status-danger-border bg-status-danger px-1.5 py-0.5 text-caption font-semibold text-surface"
            >
              <Clock className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
              <span>{txt.overdueBadge(age.minutes)}</span>
            </span>
          )}
        </div>
        <span
          data-testid={`alert-age-${alert.id}`}
          className="inline-flex items-center gap-1 font-mono text-caption text-ink-muted tabular-nums"
        >
          <Clock className="h-3.5 w-3.5 text-ink-muted" strokeWidth={1.5} aria-hidden="true" />
          <span>{age.durationText}</span>
        </span>
      </div>

      <p className="mt-2 font-semibold leading-snug text-ink">
        {summary.headlineVi}
      </p>
      {!isClosed && (
        <p
          data-testid={`alert-action-hint-${alert.id}`}
          className="mt-1 text-caption leading-snug text-ink-muted"
        >
          <span className="font-medium text-ink">{txt.actionHintLabel}:</span>{' '}
          {resolveAlertActionHint(alert, room?.type ?? null, locale)}
        </p>
      )}
      {(alert.hardwareId || spreadNodes.length > 0) && (
        <p className="mt-0.5 font-mono text-caption text-ink-muted">
          {alert.hardwareId ? alert.hardwareId : ''}
          {spreadNodes.length > 0
            ? ` · ${spreadNodes.map((n) => n.hardwareId).join(', ')}`
            : ''}
        </p>
      )}

      {(alert.assignedTo || tagLabel) && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {alert.assignedTo && (
            <span
              data-testid={`alert-assignee-badge-${alert.id}`}
              className="inline-flex items-center gap-1 rounded border border-border-base bg-primary-soft px-2 py-0.5 text-caption font-medium text-primary"
            >
              <UserCheck className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
              <span>
                {txt.assigneePrefix}: {alert.assignedTo}
              </span>
            </span>
          )}
          {tagLabel && (
            <span
              data-testid={`alert-resolution-tag-badge-${alert.id}`}
              className="inline-flex items-center gap-1 rounded border border-status-good-border bg-status-good-bg px-2 py-0.5 text-caption font-medium text-status-good"
            >
              <Tag className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
              <span>{tagLabel}</span>
            </span>
          )}
        </div>
      )}

      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        {effectiveStatus === 'NEW' && canAcknowledge && (
          <button
            type="button"
            disabled={isSubmitting}
            data-testid={`alert-ack-btn-${alert.id}`}
            onClick={() => {
              void onUpdateWorkflow(alert.id, {
                workflowStatus: 'IN_PROGRESS',
                assignedTo: assigneeInput.trim() || undefined,
                handlingNote: noteInput.trim() || undefined,
              });
            }}
            className="inline-flex h-8 items-center gap-1.5 rounded-control bg-primary px-2.5 text-caption font-medium text-surface transition-colors hover:bg-primary/90 disabled:opacity-50"
          >
            <UserCheck className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
            <span>{txt.acknowledge}</span>
          </button>
        )}

        {canResolve && (
          <button
            type="button"
            disabled={isSubmitting}
            data-testid={`alert-resolve-btn-${alert.id}`}
            onClick={() => setShowQuickTagDrawer((prev) => !prev)}
            className={`inline-flex h-8 items-center gap-1.5 rounded-control border px-2.5 text-caption font-medium disabled:opacity-50 ${
              isClosed
                ? 'border-border-base bg-surface text-ink hover:bg-page'
                : 'border-status-good bg-status-good text-surface hover:bg-status-good/90'
            }`}
          >
            <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
            <span>{txt.resolve}</span>
          </button>
        )}

        <button
          type="button"
          data-testid={`alert-fly-to-btn-${alert.id}`}
          onClick={() => onFlyToAlert(alert)}
          className="inline-flex h-8 items-center gap-1 rounded-control border border-border-base bg-page px-2.5 text-caption font-medium text-ink hover:bg-border-subtle"
        >
          <MapPin className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
          <span>{txt.flyTo}</span>
        </button>
      </div>

      {showQuickTags && (
        <div
          data-testid={`alert-quick-tags-${alert.id}`}
          className="mt-2.5 space-y-1.5 rounded-control border border-status-good-border bg-status-good-bg/60 p-2.5"
        >
          <p className="text-caption font-medium text-status-good">
            {txt.quickResolutionTitle}:
          </p>
          <div className="flex flex-wrap gap-1.5">
            {quickTags.map((tag) => (
              <button
                key={tag.code}
                type="button"
                disabled={isSubmitting}
                data-testid={`alert-quick-tag-${alert.id}-${tag.code}`}
                onClick={() => handleSelectQuickTag(tag)}
                className="rounded-full border border-status-good-border bg-surface px-2.5 py-1 text-caption font-medium text-status-good transition-colors hover:bg-status-good hover:text-surface disabled:opacity-50"
              >
                {tag.labelVi}
              </button>
            ))}
          </div>
          {!isClosed && (
            <div className="flex items-center justify-between gap-2 pt-1">
              <label
                htmlFor={`wf-snooze-${alert.id}`}
                className="text-caption text-ink-muted"
              >
                {t.alerts.snoozeLabel}
              </label>
              <select
                id={`wf-snooze-${alert.id}`}
                value={snoozeMinutes === undefined ? '' : String(snoozeMinutes)}
                onChange={(e) =>
                  setSnoozeMinutes(
                    e.target.value === '' ? undefined : Number(e.target.value)
                  )
                }
                disabled={isSubmitting}
                className="h-7 rounded-control border border-border-strong bg-surface px-2 text-caption text-ink"
              >
                <option value="">{t.alerts.snoozeMinutesOption(30)}</option>
                {[0, 15, 30, 60, 120].map((m) => (
                  <option key={m} value={m}>
                    {t.alerts.snoozeMinutesOption(m)}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      )}

      {canOperate && !isClosed && (
        <div className="mt-2.5 space-y-2 border-t border-border-subtle pt-2.5">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div>
              <label
                htmlFor={`wf-status-${alert.id}`}
                className="mb-1 block text-caption font-medium text-ink-muted"
              >
                {txt.saveWorkflow}
              </label>
              <select
                id={`wf-status-${alert.id}`}
                aria-label={txt.saveWorkflow}
                data-testid={`alert-workflow-select-${alert.id}`}
                value={draftStatus}
                onChange={(e) =>
                  setDraftStatus(e.target.value as AlertWorkflowStatus)
                }
                disabled={isSubmitting}
                className="h-9 w-full rounded-control border border-border-strong bg-surface px-2.5 text-caption font-medium text-ink"
              >
                {WORKFLOW_STEPS.map((step) => {
                  const idx = WORKFLOW_STEP_INDEX[step.status];
                  const disabled =
                    idx < currentStepIdx ||
                    (step.status === 'RESOLVED' && !canResolve);
                  return (
                    <option
                      key={step.status}
                      value={step.status}
                      disabled={disabled}
                    >
                      {txt.workflowLabels[step.status]}
                    </option>
                  );
                })}
              </select>
            </div>
            <div>
              <label
                htmlFor={`wf-assignee-${alert.id}`}
                className="mb-1 block text-caption font-medium text-ink-muted"
              >
                {txt.assignLabel}
              </label>
              <input
                id={`wf-assignee-${alert.id}`}
                type="text"
                data-testid={`alert-assignee-input-${alert.id}`}
                aria-label={txt.assignLabel}
                placeholder={txt.assignPlaceholder}
                value={assigneeInput}
                onChange={(e) => setAssigneeInput(e.target.value)}
                disabled={isSubmitting}
                className="h-9 w-full rounded-control border border-border-strong bg-surface px-2.5 text-caption text-ink"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor={`wf-note-${alert.id}`}
              className="mb-1 block text-caption font-medium text-ink-muted"
            >
              {txt.noteLabel}
            </label>
            <textarea
              id={`wf-note-${alert.id}`}
              rows={2}
              data-testid={`alert-note-input-${alert.id}`}
              aria-label={txt.noteLabel}
              placeholder={txt.notePlaceholder}
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
              disabled={isSubmitting}
              className="min-h-[44px] w-full rounded-control border border-border-strong bg-surface px-2.5 py-1.5 text-caption text-ink"
            />
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={isSubmitting}
              data-testid={`alert-save-workflow-btn-${alert.id}`}
              onClick={handleSaveWorkflow}
              className="h-8 rounded-control border border-border-strong bg-surface px-3 text-caption font-medium text-ink hover:bg-page disabled:opacity-50"
            >
              {txt.saveWorkflow}
            </button>
          </div>
        </div>
      )}
    </article>
  );
}

export interface AlertInspectorDrawerProps {
  alerts: readonly AlertResponse[];
  room?: RoomResponse | null;
  nowMs?: number;
  overdueAlertMs?: number;
  canAcknowledge: boolean;
  canResolve: boolean;
  isSubmitting?: boolean;
  onUpdateWorkflow: AlertWorkflowPayloadHandler;
  onAcknowledgeRoomAlerts?: (alerts: readonly AlertResponse[]) => void | Promise<void>;
  onFlyToAlert: (alert: AlertResponse) => void;
}

export function AlertInspectorDrawer({
  alerts,
  room,
  nowMs = Date.now(),
  overdueAlertMs = TIMING_CONFIG.overdueAlertMs,
  canAcknowledge,
  canResolve,
  isSubmitting = false,
  onUpdateWorkflow,
  onAcknowledgeRoomAlerts,
  onFlyToAlert,
}: AlertInspectorDrawerProps) {
  const { fp } = useFloorplanI18n();
  const txt = fp.alerts;
  const sortedAlerts = useMemo(
    () => sortAlertsByOperationalPriority(alerts, nowMs, overdueAlertMs),
    [alerts, nowMs, overdueAlertMs]
  );
  const unacknowledged = useMemo(
    () =>
      sortedAlerts.filter((a) => resolveEffectiveWorkflowStatus(a) === 'NEW'),
    [sortedAlerts]
  );

  if (sortedAlerts.length === 0) return null;

  return (
    <section
      data-testid="alert-inspector-drawer"
      aria-label={txt.panelTitle}
      className="space-y-2.5 rounded-surface border border-status-danger-border bg-status-danger-bg/40 p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-caption font-semibold text-status-danger">
          <ShieldAlert className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
          <span>
            {txt.panelTitle} ({sortedAlerts.length})
          </span>
        </div>

        {canAcknowledge && unacknowledged.length > 0 && (
          <button
            type="button"
            disabled={isSubmitting}
            data-testid="ack-all-room-alerts-btn"
            onClick={() => {
              if (onAcknowledgeRoomAlerts) {
                void onAcknowledgeRoomAlerts(unacknowledged);
              } else {
                for (const a of unacknowledged) {
                  void onUpdateWorkflow(a.id, {
                    workflowStatus: 'IN_PROGRESS',
                  });
                }
              }
            }}
            className="h-8 rounded-control bg-primary px-2.5 text-caption font-medium text-surface hover:bg-primary/90 disabled:opacity-50"
          >
            {txt.acknowledgeAllRoom}
          </button>
        )}
      </div>

      <div className="space-y-2">
        {sortedAlerts.map((alert) => (
          <AlertWorkflowCard
            key={alert.id}
            alert={alert}
            room={room}
            nowMs={nowMs}
            overdueAlertMs={overdueAlertMs}
            canAcknowledge={canAcknowledge}
            canResolve={canResolve}
            isSubmitting={isSubmitting}
            onUpdateWorkflow={onUpdateWorkflow}
            onFlyToAlert={onFlyToAlert}
          />
        ))}
      </div>
    </section>
  );
}

export interface MapAlertQueuePanelProps {
  alerts: readonly AlertResponse[];
  rooms: readonly RoomResponse[];
  nowMs?: number;
  overdueAlertMs?: number;
  canAcknowledge: boolean;
  isSubmitting?: boolean;
  onFlyToAlert: (alert: AlertResponse) => void;
  onAcknowledgeRoomAlerts?: (alerts: readonly AlertResponse[]) => void | Promise<void>;
}

export function MapAlertQueuePanel({
  alerts,
  rooms,
  nowMs = Date.now(),
  overdueAlertMs = TIMING_CONFIG.overdueAlertMs,
  canAcknowledge,
  isSubmitting = false,
  onFlyToAlert,
  onAcknowledgeRoomAlerts,
}: MapAlertQueuePanelProps) {
  const { fp } = useFloorplanI18n();
  const txt = fp.alerts;
  const sevLabels = fp.summary.severityLabels;
  const groups = useMemo(
    () => groupAlertsByRoom(alerts, rooms, nowMs, overdueAlertMs),
    [alerts, rooms, nowMs, overdueAlertMs]
  );

  const [isPanelOpen, setIsPanelOpen] = useState<boolean>(true);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>(
    {}
  );

  if (groups.length === 0) return null;

  const totalAlerts = groups.reduce((sum, g) => sum + g.alerts.length, 0);
  const overdueGroups = groups.filter((g) => g.hasOverdue).length;

  return (
    <section
      data-testid="map-alert-queue-panel"
      aria-label={txt.panelTitle}
      className="rounded-surface border border-border-base bg-surface px-3 py-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          aria-expanded={isPanelOpen}
          data-testid="toggle-map-alert-queue-btn"
          onClick={() => setIsPanelOpen((v) => !v)}
          className="flex items-center gap-2 rounded text-left text-caption font-semibold text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          {isPanelOpen ? (
            <ChevronDown className="h-4 w-4 text-ink-muted" strokeWidth={1.5} aria-hidden="true" />
          ) : (
            <ChevronRight className="h-4 w-4 text-ink-muted" strokeWidth={1.5} aria-hidden="true" />
          )}
          <ShieldAlert className="h-4 w-4 text-status-danger" strokeWidth={1.5} aria-hidden="true" />
          <span>{txt.queuePanelTitle(groups.length, totalAlerts)}</span>
          {overdueGroups > 0 && (
            <span className="rounded bg-status-danger px-1.5 py-0.5 text-caption font-semibold text-surface">
              {txt.overdueGroupsBadge(overdueGroups)}
            </span>
          )}
        </button>
      </div>

      {isPanelOpen && (
        <div className="mt-2 max-h-52 space-y-2 overflow-y-auto pr-1">
          {groups.map((group) => {
            const isExpanded = Boolean(expandedGroups[group.groupKey]);
            const topAlert = group.alerts[0];
            const unackList = group.alerts.filter(
              (a) => resolveEffectiveWorkflowStatus(a) === 'NEW'
            );

            return (
              <div
                key={group.groupKey}
                data-testid={`alert-group-${group.groupKey}`}
                className={`rounded-control border px-3 py-2 text-caption ${
                  group.hasOverdue
                    ? 'border-status-danger-border bg-status-danger-bg/40'
                    : 'border-border-base bg-page'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                    <span
                      className={`rounded border px-1.5 py-0.5 text-caption font-semibold ${severityBadgeClass(
                        group.highestSeverity
                      )}`}
                    >
                      {sevLabels[group.highestSeverity]}
                    </span>
                    <span className="font-mono font-semibold text-ink">
                      {group.shortRoomCode} ({txt.groupCount(group.alerts.length)})
                    </span>
                    <span className="truncate font-medium text-ink-muted">
                      {group.roomName}
                      {group.floor !== null && group.floor !== undefined
                        ? ` · ${fp.floorOption(group.floor)}`
                        : ''}
                    </span>
                    {group.hasOverdue && (
                      <span
                        data-testid={`group-overdue-badge-${group.groupKey}`}
                        className="inline-flex items-center gap-1 rounded bg-status-danger px-1.5 py-0.5 text-caption font-semibold text-surface"
                      >
                        <Clock className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                        <span>{txt.overdueBadge(group.maxOverdueMinutes)}</span>
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {group.alerts.length > 1 && (
                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        data-testid={`toggle-group-${group.groupKey}`}
                        onClick={() =>
                          setExpandedGroups((prev) => ({
                            ...prev,
                            [group.groupKey]: !prev[group.groupKey],
                          }))
                        }
                        className="h-7 rounded-control border border-border-base bg-surface px-2 text-caption font-medium text-ink hover:bg-page"
                      >
                        {isExpanded ? '−' : `+ (${group.alerts.length})`}
                      </button>
                    )}

                    {canAcknowledge &&
                      unackList.length > 0 &&
                      onAcknowledgeRoomAlerts && (
                        <button
                          type="button"
                          disabled={isSubmitting}
                          onClick={() => void onAcknowledgeRoomAlerts(unackList)}
                          className="h-7 rounded-control bg-primary px-2 text-caption font-medium text-surface hover:bg-primary/90 disabled:opacity-50"
                        >
                          {txt.acknowledgeAllRoom}
                        </button>
                      )}

                    {topAlert && (
                      <button
                        type="button"
                        data-testid={`queue-fly-to-${topAlert.id}`}
                        onClick={() => onFlyToAlert(topAlert)}
                        className="inline-flex h-7 items-center gap-1 rounded-control border border-border-base bg-surface px-2 text-caption font-medium text-ink hover:bg-page"
                      >
                        <MapPin className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                        <span>{txt.flyTo}</span>
                      </button>
                    )}
                  </div>
                </div>

                {(isExpanded || group.alerts.length === 1) && (
                  <div className="mt-2 space-y-1.5 border-t border-border-subtle pt-2">
                    {group.alerts.map((alert) => {
                      const summary = summarizeAlertForManagerVi(
                        alert,
                        group.room
                      );
                      const age = formatAlertAgeVi(alert.startedAt, nowMs);
                      const isItemOverdue = isAlertOverdue(
                        alert,
                        nowMs,
                        overdueAlertMs
                      );
                      const wf = resolveEffectiveWorkflowStatus(alert);
                      return (
                        <div
                          key={alert.id}
                          data-testid={`queue-alert-item-${alert.id}`}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-border-base bg-surface px-2.5 py-1.5 text-caption"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`rounded border px-1.5 py-0.5 text-caption font-semibold ${severityBadgeClass(
                                  alert.severity
                                )}`}
                              >
                                {sevLabels[alert.severity ?? 'MEDIUM']}
                              </span>
                              <span className="rounded border border-border-base bg-page px-1.5 py-0.5 text-caption font-medium text-ink-muted">
                                {txt.workflowLabels[wf]}
                              </span>
                              {alert.sensorRecovered && (
                                <span className="rounded border border-status-good-border bg-status-good-bg px-1.5 py-0.5 text-caption font-medium text-status-good">
                                  {txt.recoveredPending}
                                </span>
                              )}
                              {isItemOverdue && (
                                <span
                                  data-testid={`queue-item-overdue-${alert.id}`}
                                  className="rounded bg-status-danger px-1.5 py-0.5 text-caption font-semibold text-surface"
                                >
                                  {txt.overdueBadge(age.minutes)}
                                </span>
                              )}
                              {alert.assignedTo && (
                                <span className="text-caption font-medium text-primary">
                                  {txt.assigneePrefix}: {alert.assignedTo}
                                </span>
                              )}
                              <span className="truncate font-medium text-ink">
                                {summary.headlineVi}
                              </span>
                            </div>
                          </div>
                          {group.alerts.length > 1 && (
                            <button
                              type="button"
                              data-testid={`queue-fly-to-child-${alert.id}`}
                              onClick={() => onFlyToAlert(alert)}
                              className="inline-flex h-7 shrink-0 items-center gap-1 rounded-control border border-border-base bg-page px-2 text-caption font-medium text-ink hover:bg-border-subtle"
                            >
                              <MapPin className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                              <span>{txt.flyTo}</span>
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
