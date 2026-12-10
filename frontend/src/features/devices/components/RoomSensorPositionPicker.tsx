'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Crosshair, MapPin } from 'lucide-react';
import { Button } from '@/components/ui/primitives';
import {
  TQB_BUILDING_DEPTH_M,
  TQB_BUILDING_WIDTH_M,
  resolveRoomPolygon,
} from '@/config/tqb-floorplan-presets';
import { useI18n } from '@/i18n';
import {
  floorMetersToNormalized,
  formatDevicePositionMetersVi,
  getDefaultDevicePositionForRoom,
  getRoomBoundsMeters,
  normalizedToFloorMeters,
  normalizedToRoomLocalMeters,
  roomLocalMetersToNormalized,
} from '@/lib/floorplan/coords';
import { formatNumber } from '@/lib/format/metrics';
import { isPointInPolygon } from '@/lib/floorplan/polygon';
import type { DeviceResponse, Point2D, RoomResponse } from '@/types/api';

export interface RoomSensorPositionPickerProps {
  room?: RoomResponse | null;
  value: Point2D | null;
  onChange: (next: Point2D) => void;
  siblingDevices?: readonly DeviceResponse[];
  currentDeviceId?: string;
  disabled?: boolean;
  idPrefix?: string;
}

const SVG_VIEW_W = 360;
const SVG_VIEW_H = 228;
const PAD = 28;

export function RoomSensorPositionPicker({
  room,
  value,
  onChange,
  siblingDevices = [],
  currentDeviceId,
  disabled = false,
  idPrefix = 'sensor-pos',
}: RoomSensorPositionPickerProps) {
  const { t, locale } = useI18n();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [xDraft, setXDraft] = useState<string | null>(null);
  const [yDraft, setYDraft] = useState<string | null>(null);

  useEffect(() => {
    setXDraft(null);
    setYDraft(null);
  }, [room?.id]);

  const polygon = useMemo(() => {
    if (!room) return null;
    const resolved = resolveRoomPolygon(room, 0);
    return resolved && resolved.length >= 3 ? resolved : null;
  }, [room]);

  const roomBounds = useMemo(() => getRoomBoundsMeters(polygon), [polygon]);

  const activeNorm: Point2D = useMemo(() => {
    if (value && Number.isFinite(value.x) && Number.isFinite(value.y)) {
      return value;
    }
    return getDefaultDevicePositionForRoom(room);
  }, [value, room]);

  const isInside = useMemo(() => {
    if (!polygon) return true;
    return isPointInPolygon(activeNorm, polygon);
  }, [polygon, activeNorm]);

  const roomLocal = useMemo(
    () => normalizedToRoomLocalMeters(activeNorm, polygon),
    [activeNorm, polygon]
  );

  const floorMeters = useMemo(
    () => normalizedToFloorMeters(activeNorm),
    [activeNorm]
  );

  const xMetersValue = roomLocal ? roomLocal.localXM : floorMeters.x;
  const yMetersValue = roomLocal ? roomLocal.localYM : floorMeters.y;

  const viewportBounds = useMemo(() => {
    if (polygon && roomBounds) {
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const p of polygon) {
        minX = Math.min(minX, p.x);
        maxX = Math.max(maxX, p.x);
        minY = Math.min(minY, p.y);
        maxY = Math.max(maxY, p.y);
      }
      const spanX = Math.max(0.05, maxX - minX);
      const spanY = Math.max(0.05, maxY - minY);
      const padX = spanX * 0.14;
      const padY = spanY * 0.14;
      return {
        minX: minX - padX,
        maxX: maxX + padX,
        minY: minY - padY,
        maxY: maxY + padY,
      };
    }
    return { minX: 0, maxX: 1, minY: 0, maxY: 1 };
  }, [polygon, roomBounds]);

  const normToSvg = useCallback(
    (p: Point2D): { sx: number; sy: number } => {
      const drawW = SVG_VIEW_W - PAD * 2;
      const drawH = SVG_VIEW_H - PAD * 2;
      const rx =
        (p.x - viewportBounds.minX) /
        Math.max(1e-6, viewportBounds.maxX - viewportBounds.minX);
      const ry =
        (p.y - viewportBounds.minY) /
        Math.max(1e-6, viewportBounds.maxY - viewportBounds.minY);
      return {
        sx: PAD + rx * drawW,
        sy: PAD + ry * drawH,
      };
    },
    [viewportBounds]
  );

  const clientToNorm = (clientX: number, clientY: number): Point2D | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const vx = ((clientX - rect.left) / rect.width) * SVG_VIEW_W;
    const vy = ((clientY - rect.top) / rect.height) * SVG_VIEW_H;
    const drawW = SVG_VIEW_W - PAD * 2;
    const drawH = SVG_VIEW_H - PAD * 2;
    const rx = (vx - PAD) / drawW;
    const ry = (vy - PAD) / drawH;
    const nx =
      viewportBounds.minX + rx * (viewportBounds.maxX - viewportBounds.minX);
    const ny =
      viewportBounds.minY + ry * (viewportBounds.maxY - viewportBounds.minY);
    return {
      x: Number(Math.max(0, Math.min(1, nx)).toFixed(4)),
      y: Number(Math.max(0, Math.min(1, ny)).toFixed(4)),
    };
  };

  const isIntermediateNum = (raw: string): boolean => {
    const trimmed = raw.trim();
    return (
      trimmed === '' ||
      trimmed === '-' ||
      trimmed === '.' ||
      trimmed === '-.' ||
      trimmed.endsWith('.') ||
      trimmed.endsWith(',')
    );
  };

  const handleXMetersChange = (raw: string) => {
    setXDraft(raw);
    if (isIntermediateNum(raw)) {
      return;
    }
    const parsed = Number.parseFloat(raw);
    if (!Number.isFinite(parsed)) {
      return;
    }
    if (polygon) {
      onChange(roomLocalMetersToNormalized(parsed, yMetersValue, polygon));
    } else {
      onChange(floorMetersToNormalized({ x: parsed, y: yMetersValue }));
    }
  };

  const handleYMetersChange = (raw: string) => {
    setYDraft(raw);
    if (isIntermediateNum(raw)) {
      return;
    }
    const parsed = Number.parseFloat(raw);
    if (!Number.isFinite(parsed)) {
      return;
    }
    if (polygon) {
      onChange(roomLocalMetersToNormalized(xMetersValue, parsed, polygon));
    } else {
      onChange(floorMetersToNormalized({ x: xMetersValue, y: parsed }));
    }
  };

  const handleCenter = () => {
    if (disabled) return;
    setXDraft(null);
    setYDraft(null);
    onChange(getDefaultDevicePositionForRoom(room));
  };

  const polygonPointsAttr = useMemo(() => {
    if (!polygon) return '';
    return polygon
      .map((pt) => {
        const { sx, sy } = normToSvg(pt);
        return `${sx.toFixed(1)},${sy.toFixed(1)}`;
      })
      .join(' ');
  }, [polygon, normToSvg]);

  const activeSvg = normToSvg(activeNorm);

  const visibleSiblings = useMemo(() => {
    return siblingDevices.filter(
      (d) =>
        d.id !== currentDeviceId &&
        typeof d.posX === 'number' &&
        typeof d.posY === 'number' &&
        (room ? d.roomId === room.id : !d.roomId)
    );
  }, [siblingDevices, currentDeviceId, room]);

  const floorRefSummary = useMemo(() => {
    if (locale === 'vi') {
      const formatted = formatDevicePositionMetersVi(activeNorm, polygon);
      return formatted.secondary
        ? `${formatted.primary} · ${formatted.secondary}`
        : formatted.primary;
    }
    if (roomLocal) {
      return `${t.deviceAdmin.picker.westLabel} ${formatNumber(roomLocal.localXM, 1, 'm', locale)} · ${t.deviceAdmin.picker.northLabel} ${formatNumber(roomLocal.localYM, 1, 'm', locale)} · Floor ${formatNumber(floorMeters.x, 1, undefined, locale)} × ${formatNumber(floorMeters.y, 1, 'm', locale)}`;
    }
    return `X ${formatNumber(floorMeters.x, 1, 'm', locale)} · Y ${formatNumber(floorMeters.y, 1, 'm', locale)}`;
  }, [activeNorm, polygon, locale, roomLocal, floorMeters, t]);

  return (
    <div
      data-testid="sensor-position-picker"
      className="space-y-3 rounded-surface border border-border-base bg-page p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MapPin
            size={16}
            strokeWidth={1.5}
            className="text-primary"
            aria-hidden="true"
          />
          <span className="text-body font-medium text-ink">
            {t.deviceAdmin.picker.sectionTitle}
          </span>
          {roomBounds && (
            <span className="text-caption text-ink-muted tabular-nums">
              {t.deviceAdmin.picker.roomSizeTag(
                formatNumber(roomBounds.widthM, 1, undefined, locale),
                formatNumber(roomBounds.depthM, 1, undefined, locale)
              )}
            </span>
          )}
        </div>

        {!disabled && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={handleCenter}
            data-testid="sensor-pos-center-btn"
          >
            <Crosshair size={16} strokeWidth={1.5} aria-hidden="true" />
            {t.deviceAdmin.picker.centerButton}
          </Button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="space-y-2 lg:col-span-7">
          <div className="overflow-hidden rounded-surface border border-border-base bg-surface">
            <svg
              ref={svgRef}
              viewBox={`0 0 ${SVG_VIEW_W} ${SVG_VIEW_H}`}
              className={`h-[228px] w-full select-none ${
                disabled ? 'cursor-default' : 'cursor-crosshair'
              }`}
              data-testid="sensor-pos-minimap"
              onPointerDown={(e) => {
                if (disabled) return;
                try {
                  e.currentTarget.setPointerCapture?.(e.pointerId);
                } catch {

                }
                const pt = clientToNorm(e.clientX, e.clientY);
                if (pt) {
                  setXDraft(null);
                  setYDraft(null);
                  setIsDragging(true);
                  onChange(pt);
                }
              }}
              onPointerMove={(e) => {
                if (disabled || !isDragging) return;
                const pt = clientToNorm(e.clientX, e.clientY);
                if (pt) {
                  setXDraft(null);
                  setYDraft(null);
                  onChange(pt);
                }
              }}
              onPointerUp={(e) => {
                try {
                  if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
                    e.currentTarget.releasePointerCapture?.(e.pointerId);
                  }
                } catch {

                }
                setIsDragging(false);
              }}
              onPointerCancel={(e) => {
                try {
                  if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
                    e.currentTarget.releasePointerCapture?.(e.pointerId);
                  }
                } catch {

                }
                setIsDragging(false);
              }}
              onPointerLeave={() => {
                if (!svgRef.current) setIsDragging(false);
              }}
            >
              <defs>
                <pattern
                  id={`${idPrefix}-grid`}
                  width="24"
                  height="24"
                  patternUnits="userSpaceOnUse"
                >
                  <path
                    d="M 24 0 L 0 0 0 24"
                    fill="none"
                    stroke="#E3E7EA"
                    strokeWidth="0.75"
                  />
                </pattern>
              </defs>

              <rect
                x={0}
                y={0}
                width={SVG_VIEW_W}
                height={SVG_VIEW_H}
                fill="#FFFFFF"
              />
              <rect
                x={PAD}
                y={PAD}
                width={SVG_VIEW_W - PAD * 2}
                height={SVG_VIEW_H - PAD * 2}
                fill={`url(#${idPrefix}-grid)`}
                stroke="#E3E7EA"
                strokeWidth={1}
              />

              <text
                x={SVG_VIEW_W / 2}
                y={18}
                textAnchor="middle"
                fill="#5B6770"
                fontSize={12}
              >
                {t.deviceAdmin.picker.northLabel}
              </text>
              <text
                x={SVG_VIEW_W / 2}
                y={SVG_VIEW_H - 8}
                textAnchor="middle"
                fill="#5B6770"
                fontSize={12}
              >
                {t.deviceAdmin.picker.southLabel}
              </text>
              <text
                x={12}
                y={SVG_VIEW_H / 2 + 4}
                textAnchor="middle"
                fill="#5B6770"
                fontSize={12}
              >
                {t.deviceAdmin.picker.westLabel}
              </text>
              <text
                x={SVG_VIEW_W - 12}
                y={SVG_VIEW_H / 2 + 4}
                textAnchor="middle"
                fill="#5B6770"
                fontSize={12}
              >
                {t.deviceAdmin.picker.eastLabel}
              </text>

              {polygonPointsAttr && (
                <polygon
                  points={polygonPointsAttr}
                  fill="rgba(47, 93, 124, 0.10)"
                  stroke={isInside ? '#2F5D7C' : '#A33636'}
                  strokeWidth={2}
                />
              )}

              {visibleSiblings.map((sib) => {
                const { sx, sy } = normToSvg({ x: sib.posX!, y: sib.posY! });
                return (
                  <g key={sib.id}>
                    <circle
                      cx={sx}
                      cy={sy}
                      r={4}
                      fill="#8C97A0"
                      stroke="#FFFFFF"
                      strokeWidth={1.5}
                    />
                  </g>
                );
              })}

              <line
                x1={PAD}
                y1={activeSvg.sy}
                x2={SVG_VIEW_W - PAD}
                y2={activeSvg.sy}
                stroke={isInside ? '#2F5D7C' : '#A33636'}
                strokeOpacity={0.35}
                strokeDasharray="3 3"
              />
              <line
                x1={activeSvg.sx}
                y1={PAD}
                x2={activeSvg.sx}
                y2={SVG_VIEW_H - PAD}
                stroke={isInside ? '#2F5D7C' : '#A33636'}
                strokeOpacity={0.35}
                strokeDasharray="3 3"
              />
              <circle
                cx={activeSvg.sx}
                cy={activeSvg.sy}
                r={7}
                fill={isInside ? '#2F5D7C' : '#A33636'}
                fillOpacity={0.2}
              />
              <circle
                cx={activeSvg.sx}
                cy={activeSvg.sy}
                r={5}
                fill={isInside ? '#2F5D7C' : '#A33636'}
                stroke="#FFFFFF"
                strokeWidth={2}
              />
            </svg>
          </div>
          <p className="text-caption text-ink-muted">
            {t.deviceAdmin.picker.clickToPlaceHint}
          </p>
        </div>

        <div className="space-y-3 lg:col-span-5">
          <div>
            <label
              htmlFor={`${idPrefix}-x-input`}
              className="mb-1 block text-caption font-medium text-ink-muted"
            >
              {t.deviceAdmin.picker.axisEastWest}
            </label>
            <input
              id={`${idPrefix}-x-input`}
              data-testid="sensor-pos-x-input"
              type="number"
              step="any"
              min={0}
              max={roomBounds ? roomBounds.widthM + 5 : TQB_BUILDING_WIDTH_M}
              disabled={disabled}
              value={
                xDraft !== null
                  ? xDraft
                  : Number.isFinite(xMetersValue)
                    ? String(xMetersValue)
                    : '0'
              }
              onChange={(e) => handleXMetersChange(e.target.value)}
              onBlur={() => setXDraft(null)}
              className="block h-9 w-full rounded-control border border-border-input bg-surface px-3 text-body text-ink tabular-nums disabled:bg-status-empty-bg disabled:text-ink-muted"
            />
            <p className="mt-1 text-caption text-ink-muted">
              {t.deviceAdmin.picker.fromLeftWall}
            </p>
          </div>

          <div>
            <label
              htmlFor={`${idPrefix}-y-input`}
              className="mb-1 block text-caption font-medium text-ink-muted"
            >
              {t.deviceAdmin.picker.axisNorthSouth}
            </label>
            <input
              id={`${idPrefix}-y-input`}
              data-testid="sensor-pos-y-input"
              type="number"
              step="any"
              min={0}
              max={roomBounds ? roomBounds.depthM + 5 : TQB_BUILDING_DEPTH_M}
              disabled={disabled}
              value={
                yDraft !== null
                  ? yDraft
                  : Number.isFinite(yMetersValue)
                    ? String(yMetersValue)
                    : '0'
              }
              onChange={(e) => handleYMetersChange(e.target.value)}
              onBlur={() => setYDraft(null)}
              className="block h-9 w-full rounded-control border border-border-input bg-surface px-3 text-body text-ink tabular-nums disabled:bg-status-empty-bg disabled:text-ink-muted"
            />
            <p className="mt-1 text-caption text-ink-muted">
              {t.deviceAdmin.picker.fromTopWall}
            </p>
          </div>

          <div
            data-testid="sensor-pos-floor-ref"
            className="rounded-control border border-border-base bg-surface px-3 py-2 text-caption text-ink tabular-nums"
          >
            {floorRefSummary}
          </div>

          {!isInside && polygon && (
            <div
              data-testid="sensor-pos-outside-warning"
              className="flex items-start gap-2 rounded-control border border-status-danger/30 bg-status-danger-bg px-3 py-2 text-caption text-status-danger"
            >
              <AlertTriangle
                size={16}
                strokeWidth={1.5}
                className="mt-0.5 shrink-0"
                aria-hidden="true"
              />
              <span>{t.deviceAdmin.picker.outsideWarning}</span>
            </div>
          )}

          {visibleSiblings.length > 0 && (
            <p className="text-caption text-ink-muted">
              {t.deviceAdmin.picker.otherDevicesTag(visibleSiblings.length)}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
