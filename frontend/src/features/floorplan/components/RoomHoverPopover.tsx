'use client';

import React from 'react';
import { ArrowUpRight } from 'lucide-react';
import type { HeatmapLayerMetric } from '@/config/thresholds';
import { formatLayerMetricValue } from '@/features/floorplan/components/FloorplanCanvas';
import type { RoomReliabilitySummary } from '@/lib/floorplan/reliability';
import type {
  OneHourDeltaResult,
  PlaybackRoomState,
} from '@/lib/floorplan/timeAnalysis';
import {
  getMetricStatusSymbol,
  METRIC_LAYER_META,
} from '@/lib/floorplan/weatherPalette';
import { useFloorplanI18n } from '@/i18n';
import type { RoomResponse, RoomType } from '@/types/api';

export interface RoomHoverPopoverProps {
  room: RoomResponse;
  layer: HeatmapLayerMetric;
  value: number | null | undefined;
  historyValues?: readonly number[];
  oneHourDelta?: OneHourDeltaResult | null;
  playbackState?: PlaybackRoomState | null;
  openAlertsCount?: number;
  preset?: { areaM2?: number; roomType?: RoomType } | null;
  reliability?: RoomReliabilitySummary | null;
  onInspectRoom?: (room: RoomResponse) => void;
  className?: string;
}

function buildSparklinePoints(
  values: readonly number[],
  width: number,
  height: number
): string {
  if (values.length < 2) return '';
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const padY = 3;
  const usableH = Math.max(4, height - padY * 2);

  return values
    .map((val, idx) => {
      const x = (idx / (values.length - 1)) * width;
      const y = height - padY - ((val - min) / span) * usableH;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

function statusPillClasses(
  level: 'NORMAL' | 'WARNING' | 'CRITICAL' | 'NO_DATA'
): string {
  if (level === 'CRITICAL') {
    return 'border-status-danger-border bg-status-danger-bg text-status-danger';
  }
  if (level === 'WARNING') {
    return 'border-status-warn-border bg-status-warn-bg text-status-warn';
  }
  if (level === 'NORMAL') {
    return 'border-status-good-border bg-status-good-bg text-status-good';
  }
  return 'border-border-base bg-page text-ink-muted';
}

export function RoomHoverPopover({
  room,
  layer,
  value,
  historyValues = [],
  oneHourDelta,
  playbackState,
  openAlertsCount = 0,
  preset,
  reliability,
  onInspectRoom,
  className = '',
}: RoomHoverPopoverProps) {
  const { fp } = useFloorplanI18n();
  const roomType = room.type ?? preset?.roomType ?? 'STUDY_ROOM';
  const status = getMetricStatusSymbol(layer, value, roomType, room.thresholds);
  const meta = METRIC_LAYER_META[layer] ?? METRIC_LAYER_META.comfortScore;

  const sparklinePts = buildSparklinePoints(historyValues, 152, 26);
  const sparkStroke =
    status.level === 'CRITICAL'
      ? '#B53D3D'
      : status.level === 'WARNING'
        ? '#A66E1B'
        : '#2F5D7C';

  const reliabilityBadgeClass =
    reliability?.state === 'MEASURED'
      ? 'border-status-good-border bg-status-good-bg text-status-good'
      : reliability?.state === 'INTERPOLATED'
        ? 'border-border-base bg-primary-soft text-primary'
        : reliability?.state === 'BLINDSPOT' ||
            reliability?.subKind === 'BLINDSPOT_OFFLINE'
          ? 'border-status-warn-border bg-status-warn-bg text-status-warn'
          : 'border-border-base bg-page text-ink-muted';

  const isHigherBetter = layer === 'comfortScore' || layer === 'wifiRssi';
  const deltaPositive =
    oneHourDelta?.hasBaseline && oneHourDelta.trend !== 'STABLE'
      ? isHigherBetter
        ? oneHourDelta.trend === 'UP'
        : oneHourDelta.trend === 'DOWN'
      : null;

  return (
    <div
      data-testid="room-hover-popover"
      role="dialog"
      aria-label={`${room.code} — ${room.name}`}
      className={`w-[252px] rounded-surface border border-border-base bg-surface p-3 text-caption text-ink shadow-overlay ${className}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="font-mono text-caption font-semibold text-primary">
              {room.code}
            </span>
            <span className="text-caption text-ink-muted">
              · {fp.roomTypes[roomType]}
            </span>
          </div>
          <p className="mt-0.5 truncate text-xs font-semibold text-ink">
            {room.name}
          </p>
        </div>

        <span
          className={`inline-flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 text-caption font-medium ${statusPillClasses(
            status.level
          )}`}
        >
          <span aria-hidden="true">{status.symbol}</span>
          <span>{status.labelVi}</span>
        </span>
      </div>

      <div className="mt-2.5 flex items-baseline justify-between gap-2 border-t border-border-subtle pt-2">
        <div className="min-w-0">
          <p className="text-caption text-ink-muted">
            {fp.metricShortLabels[layer] ?? meta.label}
          </p>
          <p className="mt-0.5 font-mono text-base font-semibold text-ink tabular-nums">
            {formatLayerMetricValue(value, layer)}
          </p>
        </div>

        {oneHourDelta && oneHourDelta.hasBaseline && oneHourDelta.text && (
          <span
            data-testid="popover-delta-1h"
            className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-caption font-medium tabular-nums ${
              deltaPositive === true
                ? 'border-status-good-border bg-status-good-bg text-status-good'
                : deltaPositive === false
                  ? 'border-status-danger-border bg-status-danger-bg text-status-danger'
                  : 'border-border-base bg-page text-ink-muted'
            }`}
          >
            {oneHourDelta.text}
          </span>
        )}
      </div>

      {status.thresholdSummaryVi && (
        <p className="mt-1 text-caption text-ink-muted">
          {status.thresholdSummaryVi}
        </p>
      )}

      {playbackState && (
        <div
          data-testid="popover-playback-role"
          className="mt-2 rounded border border-border-base bg-page px-2 py-1 text-caption text-ink"
        >
          {playbackState.propagationLabelVi}
        </div>
      )}

      {sparklinePts && (
        <div className="mt-2 rounded border border-border-subtle bg-page px-2 py-1.5">
          <div className="mb-1 flex items-center justify-between text-caption text-ink-muted">
            <span>{fp.popover.trendTitle}</span>
            <span className="font-mono tabular-nums">
              {historyValues.length} pts
            </span>
          </div>
          <svg
            data-testid="popover-sparkline"
            viewBox="0 0 152 26"
            className="h-6 w-full overflow-visible"
            role="img"
            aria-label={fp.popover.trendTitle}
          >
            <polyline
              fill="none"
              stroke={sparkStroke}
              strokeWidth="1.75"
              strokeLinejoin="round"
              strokeLinecap="round"
              points={sparklinePts}
            />
          </svg>
        </div>
      )}

      {reliability && (
        <div
          data-testid="popover-reliability"
          className="mt-2 rounded border border-border-subtle bg-page p-2"
        >
          <div className="flex items-center justify-between gap-2">
            <span
              className={`rounded border px-1.5 py-0.5 text-caption font-medium ${reliabilityBadgeClass}`}
            >
              {reliability.badgeText}
            </span>
            <span className="text-caption font-medium text-ink-muted">
              {reliability.qualityLabel}
            </span>
          </div>
          <p className="mt-1 text-caption leading-snug text-ink-muted">
            {reliability.tooltipText}
          </p>
        </div>
      )}

      {onInspectRoom && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onInspectRoom(room);
          }}
          className="mt-2.5 flex h-9 w-full items-center justify-center gap-1.5 rounded-control bg-primary px-3 text-caption font-medium text-surface transition-colors hover:bg-primary/90"
        >
          <span>
            {status.isExceedingThreshold || openAlertsCount > 0
              ? fp.popover.handleAndInspect
              : fp.popover.openRoomDetail}
          </span>
          <ArrowUpRight className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
