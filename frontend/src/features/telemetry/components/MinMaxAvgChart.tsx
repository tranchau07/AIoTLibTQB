'use client';

import React, { useCallback, useMemo, useState } from 'react';
import { EmptyState } from '@/components/ui/primitives';
import { useI18n } from '@/i18n';
import { formatChartAxisTick, formatDateTime } from '@/lib/format/datetime';
import { formatNumber } from '@/lib/format/metrics';
import type { BucketDataPoint, BucketInterval } from '@/types/api';

export type ChartMetricKey =
  | 'comfortScore'
  | 'temp'
  | 'humidity'
  | 'noise'
  | 'pm25'
  | 'lux'
  | 'co2';

interface MetricConfig {
  readonly key: ChartMetricKey;
  readonly unit: string;
  readonly decimals: number;
  readonly avgField: keyof BucketDataPoint;
  readonly minField: keyof BucketDataPoint;
  readonly maxField: keyof BucketDataPoint;
}

const CHART_METRICS: readonly MetricConfig[] = [
  {
    key: 'comfortScore',
    unit: 'pt',
    decimals: 0,
    avgField: 'comfortScoreAvg',
    minField: 'comfortScoreMin',
    maxField: 'comfortScoreMax',
  },
  {
    key: 'temp',
    unit: '°C',
    decimals: 1,
    avgField: 'tempAvg',
    minField: 'tempMin',
    maxField: 'tempMax',
  },
  {
    key: 'humidity',
    unit: '%RH',
    decimals: 0,
    avgField: 'humidityAvg',
    minField: 'humidityMin',
    maxField: 'humidityMax',
  },
  {
    key: 'noise',
    unit: 'dBA',
    decimals: 1,
    avgField: 'noiseAvg',
    minField: 'noiseMin',
    maxField: 'noiseMax',
  },
  {
    key: 'pm25',
    unit: 'µg/m³',
    decimals: 1,
    avgField: 'pm25Avg',
    minField: 'pm25Min',
    maxField: 'pm25Max',
  },
  {
    key: 'lux',
    unit: 'lx',
    decimals: 0,
    avgField: 'luxAvg',
    minField: 'luxMin',
    maxField: 'luxMax',
  },
  {
    key: 'co2',
    unit: 'ppm',
    decimals: 0,
    avgField: 'co2Avg',
    minField: 'co2Min',
    maxField: 'co2Max',
  },
];

export interface MinMaxAvgChartProps {
  dataPoints?: BucketDataPoint[];
  interval: BucketInterval;
  defaultMetric?: ChartMetricKey;
}

function toNumericValue(val: unknown): number | null {
  return typeof val === 'number' && Number.isFinite(val) ? val : null;
}

const SVG_WIDTH = 720;
const SVG_HEIGHT = 270;
const PAD_LEFT = 52;
const PAD_RIGHT = 18;
const PAD_TOP = 18;
const PAD_BOTTOM = 36;
const PLOT_W = SVG_WIDTH - PAD_LEFT - PAD_RIGHT;
const PLOT_H = SVG_HEIGHT - PAD_TOP - PAD_BOTTOM;

export function MinMaxAvgChart({
  dataPoints = [],
  interval,
  defaultMetric = 'comfortScore',
}: MinMaxAvgChartProps) {
  const { t, locale } = useI18n();
  const [selectedMetric, setSelectedMetric] =
    useState<ChartMetricKey>(defaultMetric);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  const metricCfg =
    CHART_METRICS.find((m) => m.key === selectedMetric) ?? CHART_METRICS[0];

  const metricLabel = (key: ChartMetricKey): string => {
    switch (key) {
      case 'comfortScore':
        return t.roomDetail.summaryComfort;
      case 'temp':
        return t.chart.temperature;
      case 'humidity':
        return t.chart.humidity;
      case 'noise':
        return t.chart.noise;
      case 'pm25':
        return t.chart.pm25;
      case 'lux':
        return t.chart.lux;
      case 'co2':
        return t.chart.co2;
    }
  };

  const series = useMemo(() => {
    return dataPoints
      .map((pt, idx) => {
        const avg = toNumericValue(pt[metricCfg.avgField]);
        const min = toNumericValue(pt[metricCfg.minField]) ?? avg;
        const max = toNumericValue(pt[metricCfg.maxField]) ?? avg;
        return {
          idx,
          bucketTime: pt.bucketTime,
          sampleCount: pt.sampleCount ?? 0,
          avg,
          min,
          max,
        };
      })
      .filter((pt) => pt.avg !== null && pt.min !== null && pt.max !== null);
  }, [dataPoints, metricCfg]);

  const { yMin, yMax, yTicks } = useMemo(() => {
    if (series.length === 0) {
      return { yMin: 0, yMax: 100, yTicks: [0, 25, 50, 75, 100] };
    }
    let lo = Infinity;
    let hi = -Infinity;
    for (const p of series) {
      lo = Math.min(lo, p.min!);
      hi = Math.max(hi, p.max!);
    }
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
      return { yMin: 0, yMax: 100, yTicks: [0, 25, 50, 75, 100] };
    }
    const isNonNegativeMetric = selectedMetric !== 'temp';
    const isPercentMetric =
      selectedMetric === 'comfortScore' || selectedMetric === 'humidity';
    if (lo === hi) {
      lo = isNonNegativeMetric ? Math.max(0, lo - 5) : lo - 5;
      hi = isPercentMetric ? Math.min(100, hi + 5) : hi + 5;
      if (lo === hi) {
        lo = isNonNegativeMetric ? Math.max(0, lo - 1) : lo - 1;
        hi = isPercentMetric ? Math.min(100, hi + 1) : hi + 1;
      }
    }
    const span = Math.max(1e-3, hi - lo);
    const pad = span * 0.12;
    const minBound = isNonNegativeMetric ? Math.max(0, lo - pad) : lo - pad;
    const maxBound = isPercentMetric ? Math.min(100, hi + pad) : hi + pad;
    const ticks: number[] = [];
    for (let i = 0; i <= 4; i++) {
      ticks.push(minBound + ((maxBound - minBound) * i) / 4);
    }
    return { yMin: minBound, yMax: maxBound, yTicks: ticks };
  }, [series, selectedMetric]);

  const mapX = (i: number, count: number): number => {
    if (count <= 1) return PAD_LEFT + PLOT_W / 2;
    return PAD_LEFT + (i / (count - 1)) * PLOT_W;
  };

  const mapY = useCallback(
    (val: number): number => {
      const ratio = yMax === yMin ? 0.5 : (val - yMin) / (yMax - yMin);
      return PAD_TOP + PLOT_H - ratio * PLOT_H;
    },
    [yMin, yMax]
  );

  const { bandPath, avgLinePath } = useMemo(() => {
    if (series.length === 0) {
      return { bandPath: '', avgLinePath: '' };
    }
    if (series.length === 1) {
      const x = mapX(0, 1);
      const yAvg = mapY(series[0].avg!);
      return {
        bandPath: '',
        avgLinePath: `M ${x - 8} ${yAvg} L ${x + 8} ${yAvg}`,
      };
    }

    const upper = series.map((p, i) => `${mapX(i, series.length)} ${mapY(p.max!)}`);
    const lower = [...series]
      .reverse()
      .map((p, i) => `${mapX(series.length - 1 - i, series.length)} ${mapY(p.min!)}`);
    const area = `M ${upper.join(' L ')} L ${lower.join(' L ')} Z`;
    const avg = series
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${mapX(i, series.length)} ${mapY(p.avg!)}`)
      .join(' ');
    return { bandPath: area, avgLinePath: avg };
  }, [series, mapY]);

  const activePoint =
    hoverIndex !== null && series[hoverIndex]
      ? series[hoverIndex]
      : series.length > 0
        ? series[series.length - 1]
        : null;

  const xAxisIndices = useMemo(() => {
    if (series.length <= 1) return series.map((_, i) => i);
    const step = Math.max(1, Math.floor((series.length - 1) / 4));
    const indices: number[] = [0];
    for (let i = step; i < series.length - 1; i += step) {
      indices.push(i);
    }
    if (indices[indices.length - 1] !== series.length - 1) {
      indices.push(series.length - 1);
    }
    return indices;
  }, [series]);

  return (
    <div className="space-y-3" data-testid="minmaxavg-chart">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5" role="tablist">
          {CHART_METRICS.map((m) => {
            const active = m.key === selectedMetric;
            return (
              <button
                key={m.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setSelectedMetric(m.key);
                  setHoverIndex(null);
                }}
                className={`h-8 rounded-control border px-2.5 text-caption font-medium transition-colors ${
                  active
                    ? 'border-primary bg-primary text-white'
                    : 'border-border-base bg-surface text-ink-muted hover:text-ink'
                }`}
              >
                {metricLabel(m.key)}
              </button>
            );
          })}
        </div>

        {activePoint && (
          <div className="flex flex-wrap items-center gap-3 text-caption text-ink-muted tabular-nums">
            <span className="font-medium text-ink">
              {formatDateTime(activePoint.bucketTime, locale)}
            </span>
            <span>
              {t.chart.minLabel}:{' '}
              <strong className="font-semibold text-ink">
                {formatNumber(activePoint.min, metricCfg.decimals, undefined, locale)}
              </strong>
            </span>
            <span>
              {t.chart.avgLabel}:{' '}
              <strong className="font-semibold text-primary">
                {formatNumber(activePoint.avg, metricCfg.decimals, metricCfg.unit, locale)}
              </strong>
            </span>
            <span>
              {t.chart.maxLabel}:{' '}
              <strong className="font-semibold text-ink">
                {formatNumber(activePoint.max, metricCfg.decimals, undefined, locale)}
              </strong>
            </span>
            <span>{t.chart.samplesCount(activePoint.sampleCount)}</span>
          </div>
        )}
      </div>

      {series.length === 0 ? (
        <EmptyState title={t.chart.emptyTitle} />
      ) : (
        <div className="rounded-control border border-border-base bg-surface p-2">
          <svg
            viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
            className="h-[250px] w-full overflow-visible"
            role="img"
            aria-label={metricLabel(selectedMetric)}
            onMouseLeave={() => setHoverIndex(null)}
          >
            {yTicks.map((tick, idx) => {
              const y = mapY(tick);
              return (
                <g key={`ytick-${idx}`}>
                  <line
                    x1={PAD_LEFT}
                    y1={y}
                    x2={SVG_WIDTH - PAD_RIGHT}
                    y2={y}
                    stroke="#E3E7EA"
                    strokeWidth={1}
                  />
                  <text
                    x={PAD_LEFT - 8}
                    y={y + 4}
                    textAnchor="end"
                    fill="#5B6770"
                    fontSize={12}
                    className="tabular-nums"
                  >
                    {formatNumber(tick, metricCfg.decimals, undefined, locale)}
                  </text>
                </g>
              );
            })}

            {bandPath && (
              <path
                d={bandPath}
                fill="#2F5D7C"
                fillOpacity={0.14}
                stroke="none"
              />
            )}

            {avgLinePath && (
              <path
                d={avgLinePath}
                fill="none"
                stroke="#2F5D7C"
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
                data-testid="minmaxavg-avg-line"
              />
            )}

            {hoverIndex !== null && series[hoverIndex] && (
              <g>
                <line
                  x1={mapX(hoverIndex, series.length)}
                  y1={PAD_TOP}
                  x2={mapX(hoverIndex, series.length)}
                  y2={PAD_TOP + PLOT_H}
                  stroke="#C9D0D6"
                  strokeWidth={1}
                  strokeDasharray="3 3"
                />
                <circle
                  cx={mapX(hoverIndex, series.length)}
                  cy={mapY(series[hoverIndex].avg!)}
                  r={4}
                  fill="#2F5D7C"
                  stroke="#FFFFFF"
                  strokeWidth={2}
                />
              </g>
            )}

            {xAxisIndices.map((idx) => {
              const p = series[idx];
              const x = mapX(idx, series.length);
              const firstMs = new Date(series[0].bucketTime).getTime();
              const lastMs = new Date(series[series.length - 1].bucketTime).getTime();
              const spanMs =
                Number.isFinite(firstMs) && Number.isFinite(lastMs)
                  ? Math.abs(lastMs - firstMs)
                  : 0;
              const isMultiDay = interval === '1d' || spanMs > 24 * 60 * 60 * 1000;
              const label = formatChartAxisTick(p.bucketTime, {
                showDate: isMultiDay,
                showTime: interval !== '1d',
                locale,
              });
              return (
                <text
                  key={`x-${idx}`}
                  x={x}
                  y={SVG_HEIGHT - 10}
                  textAnchor="middle"
                  fill="#5B6770"
                  fontSize={12}
                  className="tabular-nums"
                >
                  {label}
                </text>
              );
            })}

            {series.map((p, idx) => {
              const xCenter = mapX(idx, series.length);
              const stepW = series.length > 1 ? PLOT_W / (series.length - 1) : PLOT_W;
              return (
                <rect
                  key={`hit-${idx}`}
                  x={Math.max(PAD_LEFT, xCenter - stepW / 2)}
                  y={PAD_TOP}
                  width={stepW}
                  height={PLOT_H}
                  fill="transparent"
                  onMouseEnter={() => setHoverIndex(idx)}
                />
              );
            })}
          </svg>

          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-border-base px-2 pt-2 text-caption text-ink-muted">
            <div className="flex flex-wrap items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="inline-block h-2.5 w-4 rounded-badge border border-primary/30 bg-primary/15"
                  aria-hidden="true"
                />
                {t.chart.minMaxBand}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="inline-block h-0.5 w-4 bg-primary"
                  aria-hidden="true"
                />
                {t.chart.avgLine}
              </span>
            </div>
            <span className="tabular-nums">
              {t.chart.bucketsLabel(series.length, interval)}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
