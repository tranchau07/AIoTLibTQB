'use client';

import React from 'react';
import { useI18n } from '@/i18n';
import type { AlertSeverity } from '@/types/api';

export type StatusTone = 'ok' | 'warn' | 'danger' | 'empty';

const DOT_CLASSES: Record<StatusTone, string> = {
  ok: 'bg-status-ok',
  warn: 'bg-status-warn',
  danger: 'bg-status-danger',
  empty: 'bg-status-empty',
};

export interface StatusIndicatorProps {
  tone: StatusTone;
  label: string;
  className?: string;
}

export function StatusIndicator({
  tone,
  label,
  className = '',
}: StatusIndicatorProps) {
  return (
    <span
      className={`inline-flex items-center gap-2 whitespace-nowrap text-body text-ink ${className}`.trim()}
    >
      <span
        className={`h-2 w-2 shrink-0 rounded-full ${DOT_CLASSES[tone]}`}
        aria-hidden="true"
      />
      <span>{label}</span>
    </span>
  );
}

export interface SeverityBadgeProps {
  severity?: AlertSeverity;
}

export function SeverityBadge({ severity = 'MEDIUM' }: SeverityBadgeProps) {
  const { t } = useI18n();
  const label = t.alerts.severities[severity] ?? t.alerts.severities.MEDIUM;

  if (severity === 'CRITICAL') {
    return (
      <span className="inline-flex items-center whitespace-nowrap rounded-badge bg-status-danger-bg px-2 py-0.5 text-caption font-medium text-status-danger">
        {label}
      </span>
    );
  }

  return (
    <span
      className={`whitespace-nowrap text-body ${
        severity === 'HIGH' ? 'font-medium text-ink' : 'text-ink-muted'
      }`}
    >
      {label}
    </span>
  );
}

export interface SummaryStripItem {
  readonly key: string;
  readonly label: string;
  readonly value: React.ReactNode;
  readonly unit?: string;
  readonly valueTone?: 'default' | 'ok' | 'warn' | 'danger';
  readonly extra?: React.ReactNode;
}

const VALUE_TONE_CLASSES: Record<
  NonNullable<SummaryStripItem['valueTone']>,
  string
> = {
  default: 'text-ink',
  ok: 'text-status-ok',
  warn: 'text-status-warn',
  danger: 'text-status-danger',
};

export function SummaryStrip({
  items,
  ariaLabel,
  className = '',
}: {
  items: readonly SummaryStripItem[];
  ariaLabel?: string;
  className?: string;
}) {
  const colClass =
    items.length <= 2
      ? 'sm:grid-cols-2'
      : items.length === 3
        ? 'sm:grid-cols-3'
        : items.length >= 5
          ? 'sm:grid-cols-2 lg:grid-cols-5'
          : 'sm:grid-cols-2 lg:grid-cols-4';

  return (
    <section
      aria-label={ariaLabel}
      className={`grid grid-cols-1 divide-y divide-border-base rounded-surface border border-border-base bg-surface sm:divide-x sm:divide-y-0 ${colClass} ${className}`.trim()}
    >
      {items.map((item) => (
        <div
          key={item.key}
          className="flex flex-col justify-between gap-1 px-4 py-3"
        >
          <span className="text-caption font-medium text-ink-muted">
            {item.label}
          </span>
          <div className="flex items-baseline justify-between gap-2">
            <div className="flex items-baseline gap-1">
              <span
                className={`text-kpi font-semibold tabular-nums ${
                  VALUE_TONE_CLASSES[item.valueTone ?? 'default']
                }`}
              >
                {item.value}
              </span>
              {item.unit && (
                <span className="text-body text-ink-muted">{item.unit}</span>
              )}
            </div>
            {item.extra}
          </div>
        </div>
      ))}
    </section>
  );
}
