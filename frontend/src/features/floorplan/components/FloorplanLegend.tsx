'use client';

import React, { useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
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
  collapsible?: boolean;
  defaultOpen?: boolean;
  className?: string;
}

export function FloorplanLegend({
  layer,
  onlyExceedingThreshold = false,
  activeRoomTypes = [],
  showReliabilityKey = false,
  floating = false,
  collapsible,
  defaultOpen = true,
  className = '',
}: FloorplanLegendProps) {
  const { locale, fp } = useFloorplanI18n();
  const [isOpen, setIsOpen] = useState<boolean>(defaultOpen);
  const canCollapse = collapsible ?? floating;
  const meta = METRIC_LAYER_META[layer] ?? METRIC_LAYER_META.comfortScore;
  const stops = WEATHER_PALETTES[layer] ?? WEATHER_PALETTES.comfortScore;
  const gradientCss = getPaletteCssGradient(layer);
  const hasBookStorage = activeRoomTypes.includes('BOOK_STORAGE');

  const isComfort = layer === 'comfortScore';

  if (canCollapse && !isOpen) {
    return (
      <div
        data-testid="floorplan-legend"
        role="region"
        aria-label={fp.legend.ariaLabel}
        className={`w-fit rounded-[6px] border border-border-base bg-surface/95 px-2.5 py-1.5 text-caption text-ink shadow-overlay ${
          floating ? 'backdrop-blur-sm' : ''
        } ${className}`}
      >
        <button
          type="button"
          data-testid="floorplan-legend-toggle"
          aria-expanded={false}
          aria-label={fp.legend.expand}
          title={fp.legend.expand}
          onClick={() => setIsOpen(true)}
          className="flex items-center gap-1.5 text-caption font-medium text-ink transition-colors hover:text-primary"
        >
          <span
            aria-hidden="true"
            className="inline-block h-2.5 w-2.5 shrink-0 rounded-[2px] border border-border-base"
            style={{ background: isComfort ? '#A8D5BA' : gradientCss }}
          />
          <span>{fp.legend.collapsedLabel}</span>
          <span className="text-ink-muted" aria-hidden="true">
            ·
          </span>
          <span className="max-w-[160px] truncate text-ink-muted">
            {fp.metricShortLabels[layer] ?? meta.label}
          </span>
          <ChevronUp
            className="h-3.5 w-3.5 shrink-0 text-ink-muted"
            strokeWidth={1.75}
            aria-hidden="true"
          />
        </button>
      </div>
    );
  }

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

        <div className="ml-auto flex items-center gap-1.5">
          {onlyExceedingThreshold && (
            <span className="rounded border border-status-warn-border bg-status-warn-bg px-2 py-0.5 text-caption font-medium text-status-warn">
              {fp.controls.onlyExceedingThreshold}
            </span>
          )}
          {canCollapse && (
            <button
              type="button"
              data-testid="floorplan-legend-toggle"
              aria-expanded={true}
              aria-label={fp.legend.collapse}
              title={fp.legend.collapse}
              onClick={() => setIsOpen(false)}
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[4px] border border-transparent text-ink-muted transition-colors hover:border-border-base hover:bg-page hover:text-ink"
            >
              <ChevronDown
                className="h-3.5 w-3.5"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            </button>
          )}
        </div>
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
