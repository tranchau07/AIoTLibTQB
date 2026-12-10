'use client';

import React from 'react';
import {
  getPaletteCssGradient,
  METRIC_LAYER_META,
  WEATHER_PALETTES,
} from '@/lib/floorplan/weatherPalette';
import { useFloorplanI18n } from '@/i18n';
import type { HeatmapLayerMetric } from '@/config/thresholds';
import type { RoomType } from '@/types/api';

export interface FloorplanLegendProps {
  layer: HeatmapLayerMetric;
  onlyExceedingThreshold?: boolean;
  activeRoomTypes?: readonly RoomType[];
  showReliabilityKey?: boolean;
  floating?: boolean;
  className?: string;
}

export function FloorplanLegend({
  layer,
  onlyExceedingThreshold = false,
  activeRoomTypes = [],
  showReliabilityKey = false,
  floating = false,
  className = '',
}: FloorplanLegendProps) {
  const { locale, fp } = useFloorplanI18n();
  const meta = METRIC_LAYER_META[layer] ?? METRIC_LAYER_META.comfortScore;
  const stops = WEATHER_PALETTES[layer] ?? WEATHER_PALETTES.comfortScore;
  const gradientCss = getPaletteCssGradient(layer);
  const hasBookStorage = activeRoomTypes.includes('BOOK_STORAGE');

  const isComfort = layer === 'comfortScore';

  return (
    <div
      data-testid="floorplan-legend"
      role="region"
      aria-label={fp.legend.ariaLabel}
      className={`rounded-[6px] border border-border-base bg-surface/95 px-3 py-2 text-caption text-ink ${
        floating ? 'backdrop-blur-sm' : ''
      } ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <span className="font-medium text-ink">
            {fp.metricFullLabels[layer] ?? meta.label}
          </span>{' '}
          <span
            data-testid="legend-metric-unit"
            className="rounded border border-border-base bg-page px-1.5 py-0.5 font-mono text-caption text-ink-muted tabular-nums"
          >
            ({fp.metricUnits[layer] ?? meta.unitLabel})
          </span>
        </div>

        {onlyExceedingThreshold && (
          <span className="rounded border border-status-warn-border bg-status-warn-bg px-2 py-0.5 text-caption font-medium text-status-warn">
            {fp.controls.onlyExceedingThreshold}
          </span>
        )}
      </div>

      {isComfort ? (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-caption text-ink">
            <span
              aria-hidden="true"
              className="inline-block h-3 w-3 rounded-[2px] border border-border-base"
              style={{ backgroundColor: '#A8D5BA' }}
            />
            <span>● {fp.legend.comfortGood}</span>
          </span>
          <span className="inline-flex items-center gap-1.5 text-caption text-ink">
            <span
              aria-hidden="true"
              className="inline-block h-3 w-3 rounded-[2px] border border-border-base"
              style={{ backgroundColor: '#F2D58A' }}
            />
            <span>▲ {fp.legend.comfortModerate}</span>
          </span>
          <span className="inline-flex items-center gap-1.5 text-caption text-ink">
            <span
              aria-hidden="true"
              className="inline-block h-3 w-3 rounded-[2px] border border-border-base"
              style={{ backgroundColor: '#E9A39B' }}
            />
            <span>◆ {fp.legend.comfortPoor}</span>
          </span>
          <span className="inline-flex items-center gap-1.5 text-caption text-ink-muted">
            <span
              aria-hidden="true"
              className="inline-block h-3 w-3 rounded-[2px] border border-dashed border-ink-muted"
              style={{ backgroundColor: '#F1F3F4' }}
            />
            <span>○ {fp.legend.noData}</span>
          </span>
          <div className="sr-only">
            {stops
              .filter((s) => Boolean(s.label))
              .map((stop) => (
                <span key={`${stop.val}-${stop.label}`}>{stop.label}</span>
              ))}
          </div>
        </div>
      ) : (
        <div className="mt-2 space-y-1.5">
          <div
            className="h-2.5 w-full rounded-[4px] border border-border-base"
            style={{ background: gradientCss }}
          />
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 font-mono text-caption text-ink-muted tabular-nums">
            {stops.map((stop) => (
              <span key={`${stop.val}-${stop.label ?? ''}`}>
                {stop.label ?? String(stop.val)}
              </span>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-ink-muted">
            <span className="inline-flex items-center gap-1 text-ink">
              <span aria-hidden="true" className="text-status-good">●</span>
              <span>
                {fp.legend.statusNormal}: {fp.metricNormalRanges[layer]}
              </span>
            </span>
            <span className="inline-flex items-center gap-1 text-ink">
              <span aria-hidden="true" className="text-status-warn">▲</span>
              <span>
                {fp.legend.statusAttention}: {fp.metricAttentionRanges[layer]}
              </span>
            </span>
            <span className="inline-flex items-center gap-1 text-ink">
              <span aria-hidden="true" className="text-status-danger">◆</span>
              <span>
                {fp.legend.statusCritical}: {fp.metricCriticalRanges[layer]}
              </span>
            </span>
          </div>
          {hasBookStorage &&
            layer === 'humidity' &&
            (meta.storageNoteVi || meta.storageNoteEn) && (
              <p className="text-caption text-status-warn">
                {locale === 'en'
                  ? (meta.storageNoteEn ?? meta.storageNoteVi)
                  : meta.storageNoteVi}
              </p>
            )}
        </div>
      )}

      {showReliabilityKey && (
        <div
          data-testid="legend-reliability-key"
          className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border-subtle pt-1.5 text-caption text-ink-muted"
        >
          <span>{fp.reliability.MEASURED.badge}</span>
          <span>·</span>
          <span>{fp.reliability.BLINDSPOT.badge}</span>
          <span>·</span>
          <span>{fp.reliability.STALE.badge}</span>
        </div>
      )}
    </div>
  );
}
