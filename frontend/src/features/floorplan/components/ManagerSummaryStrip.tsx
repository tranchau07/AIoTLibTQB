'use client';

import React, { useMemo } from 'react';
import {
  AlertTriangle,
  Clock,
  FilterX,
  Radio,
  ShieldAlert,
} from 'lucide-react';
import {
  classifyManagerRoomStatus,
  isAlertOpen,
  isAlertOverdue,
  SUMMARY_STATUS_THRESHOLDS,
  TIMING_CONFIG,
  type ManagerStatusFilter,
} from '@/config/floorplan-hmi.config';
import { formatRelativeTime } from '@/lib/format/datetime';
import { useFloorplanI18n } from '@/i18n';
import type { AlertResponse, RoomResponse, TelemetryResponse } from '@/types/api';

export interface ManagerSummaryMetrics {
  totalOpenAlerts: number;
  bySeverity: Record<'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW', number>;
  overdueCount: number;
  roomCounts: {
    GOOD: number;
    ATTENTION: number;
    POOR: number;
    NO_DATA: number;
    total: number;
  };
  lastUpdatedAt: string | null;
}

export function computeBuildingSummaryMetrics(
  rooms: readonly RoomResponse[],
  roomTelemetryMap: Record<string, TelemetryResponse | null | undefined>,
  alerts: readonly AlertResponse[],
  nowMs: number = Date.now(),
  overdueAlertMs: number = TIMING_CONFIG.overdueAlertMs,
  thresholds: { goodMinScore: number; attentionMinScore: number } = SUMMARY_STATUS_THRESHOLDS
): ManagerSummaryMetrics {
  const uniqueAlerts = new Map<string, AlertResponse>();
  for (const alert of alerts) {
    if (!uniqueAlerts.has(alert.id)) {
      uniqueAlerts.set(alert.id, alert);
    }
  }
  const openAlerts = Array.from(uniqueAlerts.values()).filter(isAlertOpen);

  const bySeverity: ManagerSummaryMetrics['bySeverity'] = {
    CRITICAL: 0,
    HIGH: 0,
    MEDIUM: 0,
    LOW: 0,
  };
  const alertsByRoom = new Map<string, AlertResponse[]>();
  let overdueCount = 0;

  for (const alert of openAlerts) {
    const sev = alert.severity ?? 'MEDIUM';
    bySeverity[sev] = (bySeverity[sev] ?? 0) + 1;
    if (isAlertOverdue(alert, nowMs, overdueAlertMs)) {
      overdueCount += 1;
    }
    if (alert.roomId) {
      const list = alertsByRoom.get(alert.roomId) ?? [];
      list.push(alert);
      alertsByRoom.set(alert.roomId, list);
    }
  }

  const roomCounts: ManagerSummaryMetrics['roomCounts'] = {
    GOOD: 0,
    ATTENTION: 0,
    POOR: 0,
    NO_DATA: 0,
    total: rooms.length,
  };

  let latestMs = -Infinity;
  let lastUpdatedAt: string | null = null;

  for (const room of rooms) {
    const tel = roomTelemetryMap[room.id];
    const roomAlerts = alertsByRoom.get(room.id) ?? [];
    const health = classifyManagerRoomStatus(tel, roomAlerts, thresholds);
    roomCounts[health] += 1;

    if (tel?.timestamp && !tel.isSynthetic) {
      const parsed = Date.parse(tel.timestamp);
      if (Number.isFinite(parsed) && parsed > latestMs) {
        latestMs = parsed;
        lastUpdatedAt = tel.timestamp;
      }
    }
  }

  if (!lastUpdatedAt) {
    for (const tel of Object.values(roomTelemetryMap)) {
      if (tel?.timestamp && !tel.isSynthetic) {
        const parsed = Date.parse(tel.timestamp);
        if (Number.isFinite(parsed) && parsed > latestMs) {
          latestMs = parsed;
          lastUpdatedAt = tel.timestamp;
        }
      }
    }
  }

  return {
    totalOpenAlerts: openAlerts.length,
    bySeverity,
    overdueCount,
    roomCounts,
    lastUpdatedAt,
  };
}

function formatClockTime(isoString: string | null, locale: 'vi' | 'en'): string {
  if (!isoString) return '--:--:--';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '--:--:--';
  return new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date);
}

export interface ManagerSummaryStripProps {
  metrics: ManagerSummaryMetrics;
  activeFilter: ManagerStatusFilter;
  onFilterChange: (nextFilter: ManagerStatusFilter) => void;
  stompConnected: boolean;
  nowMs?: number;
}

export function ManagerSummaryStrip({
  metrics,
  activeFilter,
  onFilterChange,
  stompConnected,
  nowMs = Date.now(),
}: ManagerSummaryStripProps) {
  const { fp, locale } = useFloorplanI18n();
  const txt = fp.summary;

  const severityBreakdown = useMemo(() => {
    const parts: string[] = [];
    (['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'] as const).forEach((sev) => {
      const count = metrics.bySeverity[sev] ?? 0;
      if (count > 0) {
        parts.push(`${count} ${txt.severityLabels[sev]}`);
      }
    });
    return parts.join(' · ');
  }, [metrics.bySeverity, txt.severityLabels]);

  const toggleFilter = (key: ManagerStatusFilter) => {
    onFilterChange(activeFilter === key ? 'ALL' : key);
  };

  return (
    <section
      aria-label={txt.sectionAriaLabel}
      className="flex flex-wrap items-center justify-between gap-2 rounded-surface border border-border-base bg-surface px-3 py-2"
    >
      <div
        role="group"
        aria-label={txt.filterGroupAriaLabel}
        className="flex flex-wrap items-center gap-1.5"
      >
        <button
          type="button"
          onClick={() => toggleFilter('ALERTS')}
          aria-pressed={activeFilter === 'ALERTS'}
          data-testid="summary-filter-alerts"
          className={`inline-flex h-8 items-center gap-1.5 rounded-control border px-2.5 text-caption font-medium transition-colors ${
            activeFilter === 'ALERTS'
              ? 'border-status-danger bg-status-danger text-surface'
              : metrics.totalOpenAlerts > 0
                ? 'border-status-danger-border bg-status-danger-bg text-status-danger hover:bg-status-danger-bg/80'
                : 'border-border-base bg-page text-ink-muted hover:text-ink'
          }`}
        >
          <ShieldAlert className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
          <span className="tabular-nums">
            {metrics.totalOpenAlerts} {txt.openAlerts}
          </span>
          {severityBreakdown && (
            <span
              className={`hidden font-normal sm:inline ${
                activeFilter === 'ALERTS' ? 'text-surface/90' : 'text-status-danger'
              }`}
            >
              ({severityBreakdown})
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => toggleFilter('OVERDUE')}
          aria-pressed={activeFilter === 'OVERDUE'}
          data-testid="summary-filter-overdue"
          className={`inline-flex h-8 items-center gap-1.5 rounded-control border px-2.5 text-caption font-medium transition-colors ${
            activeFilter === 'OVERDUE'
              ? 'border-status-warn bg-status-warn text-surface'
              : metrics.overdueCount > 0
                ? 'border-status-warn-border bg-status-warn-bg text-status-warn hover:bg-status-warn-bg/80'
                : 'border-border-base bg-page text-ink-muted hover:text-ink'
          }`}
        >
          <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
          <span className="tabular-nums">
            {metrics.overdueCount} {txt.overdue}
          </span>
        </button>

        <span
          className="mx-0.5 hidden h-5 w-px bg-border-base sm:inline-block"
          aria-hidden="true"
        />

        <button
          type="button"
          onClick={() => toggleFilter('GOOD')}
          aria-pressed={activeFilter === 'GOOD'}
          data-testid="summary-filter-good"
          className={`inline-flex h-8 items-center gap-1.5 rounded-control border px-2.5 text-caption font-medium transition-colors ${
            activeFilter === 'GOOD'
              ? 'border-status-good bg-status-good text-surface'
              : 'border-status-good-border bg-status-good-bg text-status-good hover:bg-status-good-bg/80'
          }`}
        >
          <span aria-hidden="true">●</span>
          <span className="tabular-nums">
            {metrics.roomCounts.GOOD} {txt.good}
          </span>
        </button>

        <button
          type="button"
          onClick={() => toggleFilter('ATTENTION')}
          aria-pressed={activeFilter === 'ATTENTION'}
          data-testid="summary-filter-attention"
          className={`inline-flex h-8 items-center gap-1.5 rounded-control border px-2.5 text-caption font-medium transition-colors ${
            activeFilter === 'ATTENTION'
              ? 'border-status-warn bg-status-warn text-surface'
              : 'border-status-warn-border bg-status-warn-bg text-status-warn hover:bg-status-warn-bg/80'
          }`}
        >
          <span aria-hidden="true">▲</span>
          <span className="tabular-nums">
            {metrics.roomCounts.ATTENTION} {txt.attention}
          </span>
        </button>

        <button
          type="button"
          onClick={() => toggleFilter('POOR')}
          aria-pressed={activeFilter === 'POOR'}
          data-testid="summary-filter-poor"
          className={`inline-flex h-8 items-center gap-1.5 rounded-control border px-2.5 text-caption font-medium transition-colors ${
            activeFilter === 'POOR'
              ? 'border-status-danger bg-status-danger text-surface'
              : 'border-status-danger-border bg-status-danger-bg text-status-danger hover:bg-status-danger-bg/80'
          }`}
        >
          <span aria-hidden="true">◆</span>
          <span className="tabular-nums">
            {metrics.roomCounts.POOR} {txt.poor}
          </span>
        </button>

        {activeFilter !== 'ALL' && (
          <button
            type="button"
            onClick={() => onFilterChange('ALL')}
            data-testid="summary-filter-reset"
            className="inline-flex h-8 items-center gap-1.5 rounded-control border border-border-strong bg-surface px-2.5 text-caption font-medium text-ink hover:bg-page"
          >
            <FilterX className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            <span>{txt.allFilter}</span>
          </button>
        )}
      </div>

      <div className="flex items-center gap-3 text-caption text-ink-muted">
        <span className="inline-flex items-center gap-1.5 font-medium tabular-nums">
          <Clock className="h-4 w-4 text-ink-muted" strokeWidth={1.5} aria-hidden="true" />
          <span>
            {txt.lastUpdated}: {formatRelativeTime(metrics.lastUpdatedAt, nowMs, locale)}
          </span>
          <span className="hidden font-mono text-caption text-ink-subtle md:inline">
            ({formatClockTime(metrics.lastUpdatedAt, locale)})
          </span>
        </span>

        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-caption font-medium ${
            stompConnected
              ? 'border-status-good-border bg-status-good-bg text-status-good'
              : 'border-status-warn-border bg-status-warn-bg text-status-warn'
          }`}
        >
          <Radio className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
          <span>{stompConnected ? txt.realtimeOnline : txt.realtimeFallback}</span>
        </span>
      </div>
    </section>
  );
}
