'use client';

import React, { useEffect, useState } from 'react';
import {
  Button,
  ButtonLink,
  Drawer,
  FormField,
  Input,
  Select,
  Textarea,
} from '@/components/ui/primitives';
import {
  AlertSeverityBadge,
  AlertStatusBadge,
  AlertTypeBadge,
  resolveAlertValueFormat,
} from '@/features/alerts/components/AlertBadges';
import {
  type QuickResolutionTagOption,
  resolveQuickTagsForAlert,
  resolveResolutionTagLabel,
} from '@/features/alerts/quickTags';
import { useI18n } from '@/i18n';
import { formatDateTime, formatRelativeTime } from '@/lib/format/datetime';
import {
  formatBottleneckReason,
  formatNumber,
  formatThresholdComparison,
} from '@/lib/format/metrics';
import type { AlertResponse } from '@/types/api';

export interface AlertDetailDrawerProps {
  alert: AlertResponse | null;
  roomLabel: string;
  floorplanHref: string;
  canAcknowledge: boolean;
  canResolve: boolean;
  isPending: boolean;
  onClose: () => void;
  onClaim: (alert: AlertResponse) => Promise<void>;
  onSelectQuickTag: (
    alert: AlertResponse,
    tag: QuickResolutionTagOption,
    snoozeMinutes?: number
  ) => Promise<void>;
  onSaveWorkflow: (
    alert: AlertResponse,
    payload: { assignedTo?: string; handlingNote?: string }
  ) => Promise<void>;
}

export function AlertDetailDrawer({
  alert,
  roomLabel,
  floorplanHref,
  canAcknowledge,
  canResolve,
  isPending,
  onClose,
  onClaim,
  onSelectQuickTag,
  onSaveWorkflow,
}: AlertDetailDrawerProps) {
  const { locale, t } = useI18n();
  const [assignee, setAssignee] = useState('');
  const [note, setNote] = useState('');
  const [snoozeMinutes, setSnoozeMinutes] = useState<number | undefined>(
    undefined
  );
  const alertId = alert?.id ?? null;

  useEffect(() => {
    if (alert) {
      setAssignee(alert.assignedTo ?? '');
      setNote(alert.handlingNote ?? '');
      setSnoozeMinutes(undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alertId]);

  if (!alert) return null;

  const valueFmt = resolveAlertValueFormat(alert);
  const isResolved = alert.status === 'RESOLVED';
  const isClaimed =
    !isResolved &&
    (alert.workflowStatus === 'IN_PROGRESS' || Boolean(alert.assignedTo));
  const quickTags = resolveQuickTagsForAlert(alert, locale);
  const currentTagLabel = resolveResolutionTagLabel(alert.resolutionTag, locale);
  const description = alert.message
    ? formatBottleneckReason(alert.message, locale)
    : '--';
  const affectedNodes = alert.affectedNodes ?? [];

  const footer = (
    <div className="flex w-full items-center justify-between gap-2">
      <ButtonLink href={floorplanHref} variant="secondary" size="md">
        {t.alerts.viewOnMap}
      </ButtonLink>
      <div className="flex items-center gap-2">
        <Button variant="secondary" size="md" onClick={onClose}>
          {t.common.close}
        </Button>
        {canAcknowledge && !isResolved && !isClaimed && (
          <Button
            variant="primary"
            size="md"
            data-testid={`drawer-claim-${alert.id}`}
            disabled={isPending}
            onClick={() => void onClaim(alert)}
          >
            {t.alerts.claim}
          </Button>
        )}
      </div>
    </div>
  );

  return (
    <Drawer
      open={Boolean(alert)}
      title={t.alerts.drawerTitle}
      subtitle={roomLabel}
      onClose={onClose}
      footer={footer}
    >

      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-base pb-4">
        <div className="flex flex-wrap items-center gap-3">
          <AlertSeverityBadge severity={alert.severity} />
          <AlertStatusBadge status={alert.status} />
          {alert.sensorRecovered && !isResolved && (
            <span className="rounded-badge bg-status-ok-bg px-2 py-0.5 text-caption font-medium text-status-ok">
              {t.alerts.stabilized}
            </span>
          )}
        </div>
        <AlertTypeBadge type={alert.type} />
      </div>

      <dl className="grid grid-cols-2 gap-4 rounded-surface border border-border-base bg-page p-4">
        <div>
          <dt className="text-caption font-medium text-ink-muted">
            {t.alerts.columns.valueThreshold}
          </dt>
          <dd
            className={`mt-1 text-body font-semibold tabular-nums ${
              isResolved || alert.sensorRecovered
                ? 'text-ink'
                : 'text-status-danger'
            }`}
          >
            {valueFmt.isOffline
              ? t.alerts.disconnectedValue
              : formatThresholdComparison(
                  alert.currentValue,
                  alert.threshold,
                  valueFmt.decimals,
                  valueFmt.unit,
                  locale
                )}
          </dd>
        </div>
        <div>
          <dt className="text-caption font-medium text-ink-muted">
            {t.alerts.startedAtLabel}
          </dt>
          <dd className="mt-1 text-body tabular-nums text-ink">
            {formatDateTime(alert.startedAt, locale)}
          </dd>
          <dd className="text-caption text-ink-muted">
            {formatRelativeTime(alert.startedAt, Date.now(), locale)}
          </dd>
        </div>
        <div>
          <dt className="text-caption font-medium text-ink-muted">
            {t.alerts.sensorLabel}
          </dt>
          <dd className="mt-1 font-mono text-caption text-ink">
            {alert.hardwareId || alert.deviceId || '--'}
          </dd>
        </div>
        <div>
          <dt className="text-caption font-medium text-ink-muted">
            {t.alerts.assigneeLabel}
          </dt>
          <dd className="mt-1 text-body text-ink">
            {alert.assignedTo || '--'}
          </dd>
        </div>
      </dl>

      <div className="space-y-1">
        <p className="text-caption font-medium text-ink-muted">
          {t.alerts.descriptionLabel}
        </p>
        <p className="text-body text-ink">{description}</p>
      </div>

      {affectedNodes.length > 0 && (
        <div className="space-y-2">
          <p className="text-caption font-medium text-ink-muted">
            {t.alerts.affectedNodesLabel} ({affectedNodes.length})
          </p>
          <ul className="divide-y divide-border-base rounded-surface border border-border-base bg-surface">
            {affectedNodes.map((node, idx) => (
              <li
                key={node.deviceId ?? node.hardwareId ?? idx}
                className="flex items-center justify-between gap-2 px-3 py-2 text-caption"
              >
                <span className="font-mono text-ink">
                  {node.hardwareId ?? node.deviceId ?? '--'}
                </span>
                <span className="tabular-nums text-ink-muted">
                  {node.currentValue !== null && node.currentValue !== undefined
                    ? formatNumber(
                        node.currentValue,
                        valueFmt.decimals,
                        valueFmt.unit,
                        locale
                      )
                    : '--'}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {canResolve && (
        <div
          data-testid={`alerts-quick-tags-${alert.id}`}
          className="space-y-2 border-t border-border-base pt-4"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-caption font-medium text-ink-muted">
              {t.alerts.quickLabelsTitle}
            </p>
            {currentTagLabel && (
              <span className="rounded-badge bg-status-ok-bg px-2 py-0.5 text-caption font-medium text-status-ok">
                {currentTagLabel}
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {quickTags.map((tag) => {
              const selected = alert.resolutionTag === tag.code;
              return (
                <button
                  key={tag.code}
                  type="button"
                  disabled={isPending}
                  data-testid={`alerts-tag-${alert.id}-${tag.code}`}
                  onClick={() =>
                    void onSelectQuickTag(
                      alert,
                      tag,
                      isResolved ? undefined : snoozeMinutes
                    )
                  }
                  className={`h-8 rounded-control border px-3 text-caption font-medium transition-colors disabled:opacity-50 ${
                    selected
                      ? 'border-primary bg-primary-soft text-primary'
                      : 'border-border-input bg-surface text-ink hover:bg-page'
                  }`}
                >
                  {tag.labelVi}
                </button>
              );
            })}
          </div>
          {!isResolved && (
            <div className="flex items-center justify-between gap-2 pt-1">
              <label
                htmlFor={`drawer-snooze-${alert.id}`}
                className="text-caption text-ink-muted"
              >
                {t.alerts.snoozeLabel}
              </label>
              <Select
                id={`drawer-snooze-${alert.id}`}
                value={snoozeMinutes === undefined ? '' : String(snoozeMinutes)}
                onChange={(e) =>
                  setSnoozeMinutes(
                    e.target.value === '' ? undefined : Number(e.target.value)
                  )
                }
                className="h-8 w-32 text-caption"
              >
                <option value="">{t.alerts.snoozeMinutesOption(30)}</option>
                {[0, 15, 30, 60, 120].map((m) => (
                  <option key={m} value={m}>
                    {t.alerts.snoozeMinutesOption(m)}
                  </option>
                ))}
              </Select>
            </div>
          )}
        </div>
      )}

      {(canAcknowledge || canResolve) && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void onSaveWorkflow(alert, {
              assignedTo: isResolved ? undefined : assignee.trim(),
              handlingNote: note.trim(),
            });
          }}
          className="space-y-4 border-t border-border-base pt-4"
        >
          {!isResolved && (
            <FormField
              label={t.alerts.assigneeLabel}
              htmlFor={`drawer-assignee-${alert.id}`}
            >
              <Input
                id={`drawer-assignee-${alert.id}`}
                type="text"
                value={assignee}
                onChange={(e) => setAssignee(e.target.value)}
                placeholder={t.alerts.assigneePlaceholder}
              />
            </FormField>
          )}

          <FormField
            label={t.alerts.noteLabel}
            htmlFor={`drawer-note-${alert.id}`}
          >
            <Textarea
              id={`drawer-note-${alert.id}`}
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t.alerts.notePlaceholder}
            />
          </FormField>

          <div className="flex justify-end">
            <Button
              type="submit"
              variant="secondary"
              size="md"
              disabled={isPending}
            >
              {isPending ? t.common.saving : t.alerts.saveNote}
            </Button>
          </div>
        </form>
      )}
    </Drawer>
  );
}
