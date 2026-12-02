'use client';

import React from 'react';
import {
  Check,
  Clock,
  Download,
  FileText,
  History,
  Link2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Sun,
} from 'lucide-react';
import type {
  EventPlaybackFrame,
  FloorplanTimeMode,
} from '@/lib/floorplan/timeAnalysis';
import { useFloorplanI18n } from '@/i18n';

export interface TimeComparisonBarProps {
  timeMode: FloorplanTimeMode;
  onTimeModeChange: (mode: FloorplanTimeMode) => void;
  frames?: readonly EventPlaybackFrame[];
  playbackIndex?: number;
  onPlaybackIndexChange?: (idx: number) => void;
  isPlaying?: boolean;
  onTogglePlay?: () => void;
  typicalHour?: number;
  onTypicalHourChange?: (hour: number) => void;
  typicalSummaryNote?: string;
  onCopyDeepLink?: () => void;
  deepLinkCopied?: boolean;
  onExportPng?: () => void;
  onExportPdf?: () => void;
  className?: string;
}

function formatClockHhMm(iso: string | null | undefined, locale: 'vi' | 'en'): string {
  if (!iso) return '--:--';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--:--';
  return new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
}

export function TimeComparisonBar({
  timeMode,
  onTimeModeChange,
  frames = [],
  playbackIndex = 0,
  onPlaybackIndexChange,
  isPlaying = false,
  onTogglePlay,
  typicalHour = 15,
  onTypicalHourChange,
  typicalSummaryNote,
  onCopyDeepLink,
  deepLinkCopied = false,
  onExportPng,
  onExportPdf,
  className = '',
}: TimeComparisonBarProps) {
  const { fp, locale } = useFloorplanI18n();
  const safeFrameIdx =
    frames.length > 0 ? Math.max(0, Math.min(frames.length - 1, playbackIndex)) : 0;
  const activeFrame = frames[safeFrameIdx] ?? null;
  const clampedHour = Math.max(7, Math.min(21, Math.round(typicalHour)));

  const timeModes: ReadonlyArray<{
    key: FloorplanTimeMode;
    label: string;
    icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  }> = [
    { key: 'live', label: fp.timeAnalysis.modes.live, icon: Clock },
    { key: 'compare_1h', label: fp.timeAnalysis.modes.compare_1h, icon: History },
    { key: 'playback', label: fp.timeAnalysis.modes.playback, icon: Play },
    { key: 'typical_day', label: fp.timeAnalysis.modes.typical_day, icon: Sun },
  ];

  return (
    <section
      data-testid="time-comparison-bar"
      aria-label={fp.timeAnalysis.groupAriaLabel}
      className={`rounded-surface border border-border-base bg-surface px-3 py-2 ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="group"
          aria-label={fp.timeAnalysis.modesGroupAriaLabel}
          className="flex flex-wrap items-center gap-1"
        >
          {timeModes.map(({ key, label, icon: Icon }) => {
            const active = timeMode === key;
            return (
              <button
                key={key}
                type="button"
                data-testid={`time-mode-${key}`}
                aria-pressed={active}
                onClick={() => onTimeModeChange(key)}
                className={`inline-flex h-8 items-center gap-1.5 rounded-control border px-2.5 text-caption font-medium transition-colors ${
                  active
                    ? 'border-primary bg-primary-soft text-primary'
                    : 'border-transparent bg-page text-ink-muted hover:border-border-base hover:text-ink'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {onCopyDeepLink && (
            <button
              type="button"
              data-testid="copy-deeplink-btn"
              onClick={onCopyDeepLink}
              className={`inline-flex h-8 items-center gap-1.5 rounded-control border px-2.5 text-caption font-medium transition-colors ${
                deepLinkCopied
                  ? 'border-status-good-border bg-status-good-bg text-status-good'
                  : 'border-border-strong bg-surface text-ink hover:bg-page'
              }`}
            >
              {deepLinkCopied ? (
                <Check className="h-4 w-4 text-status-good" strokeWidth={1.5} aria-hidden="true" />
              ) : (
                <Link2 className="h-4 w-4 text-ink-muted" strokeWidth={1.5} aria-hidden="true" />
              )}
              <span>
                {deepLinkCopied
                  ? fp.controls.deepLinkCopied
                  : fp.controls.copyDeepLink}
              </span>
            </button>
          )}

          {onExportPng && (
            <button
              type="button"
              data-testid="export-png-btn"
              onClick={onExportPng}
              className="inline-flex h-8 items-center gap-1.5 rounded-control border border-border-strong bg-surface px-2.5 text-caption font-medium text-ink transition-colors hover:bg-page"
            >
              <Download className="h-4 w-4 text-primary" strokeWidth={1.5} aria-hidden="true" />
              <span>{fp.controls.exportPng}</span>
            </button>
          )}

          {onExportPdf && (
            <button
              type="button"
              data-testid="export-pdf-btn"
              onClick={onExportPdf}
              className="inline-flex h-8 items-center gap-1.5 rounded-control border border-border-strong bg-surface px-2.5 text-caption font-medium text-ink transition-colors hover:bg-page"
            >
              <FileText className="h-4 w-4 text-status-danger" strokeWidth={1.5} aria-hidden="true" />
              <span>{fp.controls.exportPdf}</span>
            </button>
          )}
        </div>
      </div>

      {timeMode === 'playback' && (
        <div
          data-testid="playback-subbar"
          className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-2 text-caption"
        >
          <div className="flex min-w-[260px] flex-1 flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="playback-prev-btn"
              disabled={safeFrameIdx <= 0}
              onClick={() => onPlaybackIndexChange?.(Math.max(0, safeFrameIdx - 1))}
              aria-label={fp.timeAnalysis.playbackStepPrev}
              className="flex h-8 w-8 items-center justify-center rounded-control border border-border-strong bg-surface text-ink hover:bg-page disabled:opacity-40"
            >
              <SkipBack className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            </button>

            <button
              type="button"
              data-testid="playback-toggle-btn"
              disabled={frames.length < 2}
              onClick={() => onTogglePlay?.()}
              className="inline-flex h-8 items-center gap-1.5 rounded-control border border-primary bg-primary px-3 text-caption font-medium text-surface hover:bg-primary/90 disabled:opacity-40"
            >
              {isPlaying ? (
                <>
                  <Pause className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                  <span>{fp.timeAnalysis.playbackPause}</span>
                </>
              ) : (
                <>
                  <Play className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                  <span>{fp.timeAnalysis.playbackPlay}</span>
                </>
              )}
            </button>

            <button
              type="button"
              data-testid="playback-next-btn"
              disabled={frames.length === 0 || safeFrameIdx >= frames.length - 1}
              onClick={() =>
                onPlaybackIndexChange?.(
                  Math.min(frames.length - 1, safeFrameIdx + 1)
                )
              }
              aria-label={fp.timeAnalysis.playbackStepNext}
              className="flex h-8 w-8 items-center justify-center rounded-control border border-border-strong bg-surface text-ink hover:bg-page disabled:opacity-40"
            >
              <SkipForward className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            </button>

            <input
              type="range"
              data-testid="playback-slider"
              aria-label={fp.timeAnalysis.playbackSliderAria}
              min={0}
              max={Math.max(0, frames.length - 1)}
              step={1}
              value={safeFrameIdx}
              disabled={frames.length === 0}
              onChange={(e) =>
                onPlaybackIndexChange?.(Number(e.target.value) || 0)
              }
              className="h-1.5 min-w-[140px] flex-1 accent-primary"
            />

            <span
              data-testid="playback-timestamp"
              className="rounded border border-border-base bg-page px-2 py-0.5 font-mono text-caption font-medium text-ink tabular-nums"
            >
              {activeFrame
                ? `${formatClockHhMm(activeFrame.timestamp, locale)} (${safeFrameIdx + 1}/${frames.length})`
                : fp.timeAnalysis.playbackNoHistory}
            </span>
          </div>

          <div
            data-testid="playback-propagation-summary"
            className="flex flex-wrap items-center gap-1.5 text-caption"
          >
            {activeFrame && activeFrame.exceedingRooms.length > 0 ? (
              activeFrame.exceedingRooms.slice(0, 4).map((rm) => (
                <span
                  key={rm.roomId}
                  className={`rounded border px-2 py-0.5 font-medium ${
                    rm.propagationRole === 'ORIGIN'
                      ? 'border-status-danger-border bg-status-danger-bg text-status-danger'
                      : 'border-status-warn-border bg-status-warn-bg text-status-warn'
                  }`}
                >
                  {rm.shortCode}: {rm.propagationLabelVi}
                </span>
              ))
            ) : (
              <span className="text-ink-muted">
                {fp.timeAnalysis.playbackNoEvents}
              </span>
            )}
          </div>
        </div>
      )}

      {timeMode === 'typical_day' && (
        <div
          data-testid="typical-day-subbar"
          className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-2 text-caption"
        >
          <div className="flex min-w-[260px] flex-1 flex-wrap items-center gap-2.5">
            <span className="font-medium text-ink">
              {fp.timeAnalysis.typicalDayHourLabel} ({fp.timeAnalysis.typicalDayHourRange}):
            </span>
            <input
              type="range"
              data-testid="typical-hour-slider"
              aria-label={fp.timeAnalysis.typicalDaySliderAria}
              min={7}
              max={21}
              step={1}
              value={clampedHour}
              onChange={(e) =>
                onTypicalHourChange?.(Number(e.target.value) || 15)
              }
              className="h-1.5 min-w-[160px] flex-1 accent-primary"
            />
            <span
              data-testid="typical-hour-label"
              className="rounded border border-primary bg-primary-soft px-2 py-0.5 font-mono text-caption font-semibold text-primary tabular-nums"
            >
              {String(clampedHour).padStart(2, '0')}:00
            </span>
          </div>
          {typicalSummaryNote && (
            <span
              data-testid="typical-day-summary"
              className="text-caption font-medium text-ink-muted"
            >
              {typicalSummaryNote}
            </span>
          )}
        </div>
      )}
    </section>
  );
}
