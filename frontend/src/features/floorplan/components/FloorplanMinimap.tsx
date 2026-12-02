'use client';

import React, { useMemo, useRef } from 'react';
import { TQB_BUILDING_ASPECT_RATIO } from '@/config/tqb-floorplan-presets';
import {
  clampViewportTransform,
  type ViewportTransform,
} from '@/lib/floorplan/coords';
import { useFloorplanI18n } from '@/i18n';
import type { Point2D } from '@/types/api';

export interface MinimapRoomShape {
  id: string;
  code: string;
  polygon: readonly Point2D[];
  hasAlert: boolean;
  isSelected: boolean;
}

export interface FloorplanMinimapProps {
  viewport: ViewportTransform;
  canvasWidth: number;
  canvasHeight: number;
  rooms: readonly MinimapRoomShape[];
  activeFloor: number;
  onNavigate: (nextViewport: ViewportTransform) => void;
  positionCorner?: 'bottom-right' | 'bottom-left';
}

const SVG_W = 100;
const SVG_H = Number((100 * TQB_BUILDING_ASPECT_RATIO).toFixed(2));

export function FloorplanMinimap({
  viewport,
  canvasWidth,
  canvasHeight,
  rooms,
  activeFloor,
  onNavigate,
  positionCorner = 'bottom-right',
}: FloorplanMinimapProps) {
  const { fp } = useFloorplanI18n();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const draggingRef = useRef(false);

  const viewportBox = useMemo(() => {
    const safeW = Math.max(1, canvasWidth);
    const safeH = Math.max(1, canvasHeight);
    const safeScale = Math.max(1, viewport.scale);

    const viewLeftNorm = Math.max(
      0,
      Math.min(1, -viewport.tx / (safeW * safeScale))
    );
    const viewTopNorm = Math.max(
      0,
      Math.min(1, -viewport.ty / (safeH * safeScale))
    );
    const viewW = Math.min(1 - viewLeftNorm, 1 / safeScale);
    const viewH = Math.min(1 - viewTopNorm, 1 / safeScale);

    return {
      x: viewLeftNorm * SVG_W,
      y: viewTopNorm * SVG_H,
      w: Math.max(8, viewW * SVG_W),
      h: Math.max(6, viewH * SVG_H),
    };
  }, [viewport, canvasWidth, canvasHeight]);

  if (viewport.scale <= 1.01) {
    return null;
  }

  const navigateToClientPoint = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg || canvasWidth <= 0 || canvasHeight <= 0) return;

    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const normX = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const normY = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));

    const worldX = normX * canvasWidth;
    const worldY = normY * canvasHeight;

    const nextTx = canvasWidth / 2 - worldX * viewport.scale;
    const nextTy = canvasHeight / 2 - worldY * viewport.scale;

    onNavigate(
      clampViewportTransform(
        viewport.scale,
        nextTx,
        nextTy,
        canvasWidth,
        canvasHeight
      )
    );
  };

  return (
    <div
      data-testid="floorplan-minimap"
      data-corner={positionCorner}
      className={`pointer-events-auto absolute bottom-3 z-20 w-[148px] rounded-[6px] border border-border-base bg-surface/95 p-2 shadow-overlay backdrop-blur-sm ${
        positionCorner === 'bottom-left' ? 'left-3' : 'right-3'
      }`}
    >
      <div className="mb-1 flex items-center justify-between text-caption text-ink">
        <span className="font-medium">{fp.controls.minimapTitle}</span>
        <span className="font-mono text-ink-muted tabular-nums">
          {fp.floorPrefix[0]}
          {activeFloor} · {viewport.scale.toFixed(1)}x
        </span>
      </div>

      <svg
        ref={svgRef}
        data-testid="floorplan-minimap-svg"
        viewBox={`0 0 ${SVG_W} ${SVG_H}`}
        className="w-full cursor-crosshair rounded border border-border-base bg-page"
        onClick={(e) => {
          e.stopPropagation();
          navigateToClientPoint(e.clientX, e.clientY);
        }}
        onPointerDown={(e) => {
          e.stopPropagation();
          draggingRef.current = true;
          navigateToClientPoint(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => {
          if (!draggingRef.current) return;
          e.stopPropagation();
          navigateToClientPoint(e.clientX, e.clientY);
        }}
        onPointerUp={() => {
          draggingRef.current = false;
        }}
        onPointerLeave={() => {
          draggingRef.current = false;
        }}
        role="img"
        aria-label={`${fp.controls.minimapTitle} ${fp.floorOption(activeFloor)}`}
      >
        <rect
          x={0}
          y={0}
          width={SVG_W}
          height={SVG_H}
          fill="#F7F8F9"
          stroke="#E3E7EA"
          strokeWidth={0.6}
        />

        {rooms.map((rm) => {
          if (!rm.polygon || rm.polygon.length < 3) return null;
          const pts = rm.polygon
            .map(
              (p) => `${(p.x * SVG_W).toFixed(1)},${(p.y * SVG_H).toFixed(1)}`
            )
            .join(' ');
          return (
            <polygon
              key={rm.id}
              points={pts}
              fill={
                rm.hasAlert
                  ? 'rgba(181, 61, 61, 0.20)'
                  : rm.isSelected
                    ? 'rgba(47, 93, 124, 0.22)'
                    : '#FFFFFF'
              }
              stroke={
                rm.hasAlert
                  ? '#B53D3D'
                  : rm.isSelected
                    ? '#2F5D7C'
                    : '#6B7780'
              }
              strokeWidth={rm.isSelected || rm.hasAlert ? 1.1 : 0.7}
            />
          );
        })}

        <rect
          data-testid="minimap-viewport-rect"
          x={viewportBox.x}
          y={viewportBox.y}
          width={viewportBox.w}
          height={viewportBox.h}
          fill="rgba(47, 93, 124, 0.16)"
          stroke="#2F5D7C"
          strokeWidth={1.3}
          rx={1.5}
        />
      </svg>
    </div>
  );
}
