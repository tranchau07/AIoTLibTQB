import { ZOOM_CONFIG } from '@/config/floorplan-hmi.config';
import {
  TQB_BUILDING_DEPTH_M,
  TQB_BUILDING_WIDTH_M,
  resolveRoomPolygon,
} from '@/config/tqb-floorplan-presets';
import {
  computeVisualPolygonCenter,
  isPointInPolygon,
} from '@/lib/floorplan/polygon';
import type { Point2D, RoomResponse } from '@/types/api';

export function normalizedToPixel(
  point: Point2D,
  canvasWidth: number,
  canvasHeight: number
): Point2D {
  const safeW = Number.isFinite(canvasWidth) && canvasWidth > 0 ? canvasWidth : 0;
  const safeH = Number.isFinite(canvasHeight) && canvasHeight > 0 ? canvasHeight : 0;
  const safeX = Number.isFinite(point.x) ? Math.max(0, Math.min(1, point.x)) : 0;
  const safeY = Number.isFinite(point.y) ? Math.max(0, Math.min(1, point.y)) : 0;
  return {
    x: safeX * safeW,
    y: safeY * safeH,
  };
}

export function pixelToNormalized(
  pixel: Point2D,
  canvasWidth: number,
  canvasHeight: number
): Point2D {
  if (
    !Number.isFinite(canvasWidth) ||
    !Number.isFinite(canvasHeight) ||
    canvasWidth <= 0 ||
    canvasHeight <= 0 ||
    !Number.isFinite(pixel.x) ||
    !Number.isFinite(pixel.y)
  ) {
    return { x: 0, y: 0 };
  }
  return {
    x: Number(Math.max(0, Math.min(1, pixel.x / canvasWidth)).toFixed(4)),
    y: Number(Math.max(0, Math.min(1, pixel.y / canvasHeight)).toFixed(4)),
  };
}

export interface ViewportTransform {
  scale: number;
  tx: number;
  ty: number;
}

export function clampViewportTransform(
  scale: number,
  tx: number,
  ty: number,
  canvasWidth: number,
  canvasHeight: number,
  maxScale = 3
): ViewportTransform {
  if (
    !Number.isFinite(scale) ||
    !Number.isFinite(canvasWidth) ||
    !Number.isFinite(canvasHeight) ||
    canvasWidth <= 0 ||
    canvasHeight <= 0
  ) {
    return { scale: 1, tx: 0, ty: 0 };
  }
  const safeMax = Number.isFinite(maxScale) && maxScale >= 1 ? maxScale : 3;
  const safeScale = Math.max(1, Math.min(safeMax, scale));
  if (safeScale <= 1.001) {
    return { scale: 1, tx: 0, ty: 0 };
  }
  const roundedScale = Number(safeScale.toFixed(3));
  const safeTx = Number.isFinite(tx) ? tx : 0;
  const safeTy = Number.isFinite(ty) ? ty : 0;
  const minTx = canvasWidth * (1 - roundedScale);
  const minTy = canvasHeight * (1 - roundedScale);
  return {
    scale: roundedScale,
    tx: Math.max(minTx, Math.min(0, safeTx)),
    ty: Math.max(minTy, Math.min(0, safeTy)),
  };
}

export function computePinchScale(
  initialScale: number,
  initialDistancePx: number,
  currentDistancePx: number,
  maxScale = 3
): number {
  const safeMax = Number.isFinite(maxScale) && maxScale >= 1 ? maxScale : 3;
  const safeInitialScale = Number.isFinite(initialScale) ? initialScale : 1;
  if (
    !Number.isFinite(initialDistancePx) ||
    !Number.isFinite(currentDistancePx) ||
    initialDistancePx <= 1
  ) {
    return Math.max(1, Math.min(safeMax, safeInitialScale));
  }
  const ratio = currentDistancePx / initialDistancePx;
  return Number(
    Math.max(1, Math.min(safeMax, safeInitialScale * ratio)).toFixed(3)
  );
}

export function fitFloorToViewport(): ViewportTransform {
  return { scale: 1, tx: 0, ty: 0 };
}

export interface FitViewportOptions {
  readonly topInsetPx?: number;
  readonly bottomInsetPx?: number;
  readonly leftInsetPx?: number;
  readonly rightInsetPx?: number;
}

export function rescaleViewportTransform(
  viewport: ViewportTransform,
  prevWidth: number,
  prevHeight: number,
  nextWidth: number,
  nextHeight: number,
  maxScale: number = ZOOM_CONFIG.maxScale
): ViewportTransform {
  if (
    !Number.isFinite(prevWidth) ||
    !Number.isFinite(prevHeight) ||
    prevWidth <= 0 ||
    prevHeight <= 0 ||
    !Number.isFinite(nextWidth) ||
    !Number.isFinite(nextHeight) ||
    nextWidth <= 0 ||
    nextHeight <= 0
  ) {
    return clampViewportTransform(
      viewport.scale,
      viewport.tx,
      viewport.ty,
      nextWidth,
      nextHeight,
      maxScale
    );
  }
  if (viewport.scale <= 1.001) {
    return { scale: 1, tx: 0, ty: 0 };
  }
  const scaledTx = viewport.tx * (nextWidth / prevWidth);
  const scaledTy = viewport.ty * (nextHeight / prevHeight);
  return clampViewportTransform(
    viewport.scale,
    scaledTx,
    scaledTy,
    nextWidth,
    nextHeight,
    maxScale
  );
}

export function fitPolygonToViewport(
  polygon: readonly Point2D[] | undefined | null,
  canvasWidth: number,
  canvasHeight: number,
  paddingRatio: number = ZOOM_CONFIG.roomFitPaddingRatio,
  maxScale: number = ZOOM_CONFIG.maxScale,
  options?: FitViewportOptions
): ViewportTransform {
  if (
    !polygon ||
    polygon.length < 3 ||
    !Number.isFinite(canvasWidth) ||
    !Number.isFinite(canvasHeight) ||
    canvasWidth <= 0 ||
    canvasHeight <= 0
  ) {
    return { scale: 1, tx: 0, ty: 0 };
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (const pt of polygon) {
    if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue;
    const clampedX = Math.max(0, Math.min(1, pt.x));
    const clampedY = Math.max(0, Math.min(1, pt.y));
    if (clampedX < minX) minX = clampedX;
    if (clampedX > maxX) maxX = clampedX;
    if (clampedY < minY) minY = clampedY;
    if (clampedY > maxY) maxY = clampedY;
  }

  if (
    !Number.isFinite(minX) ||
    !Number.isFinite(maxX) ||
    maxX - minX <= 1e-6 ||
    maxY - minY <= 1e-6
  ) {
    return { scale: 1, tx: 0, ty: 0 };
  }

  const safePadding =
    Number.isFinite(paddingRatio) && paddingRatio >= 1
      ? paddingRatio
      : ZOOM_CONFIG.roomFitPaddingRatio;
  const safeTop = Math.max(
    0,
    Math.min(
      canvasHeight * 0.35,
      Number.isFinite(options?.topInsetPx) ? (options?.topInsetPx ?? 0) : 0
    )
  );
  const safeBottom = Math.max(
    0,
    Math.min(
      canvasHeight * 0.35,
      Number.isFinite(options?.bottomInsetPx) ? (options?.bottomInsetPx ?? 0) : 0
    )
  );
  const safeLeft = Math.max(
    0,
    Math.min(
      canvasWidth * 0.35,
      Number.isFinite(options?.leftInsetPx) ? (options?.leftInsetPx ?? 0) : 0
    )
  );
  const safeRight = Math.max(
    0,
    Math.min(
      canvasWidth * 0.35,
      Number.isFinite(options?.rightInsetPx) ? (options?.rightInsetPx ?? 0) : 0
    )
  );
  const availWidth = Math.max(1, canvasWidth - safeLeft - safeRight);
  const availHeight = Math.max(1, canvasHeight - safeTop - safeBottom);
  const spanX = Math.max(0.01, (maxX - minX) * safePadding);
  const spanY = Math.max(0.01, (maxY - minY) * safePadding);
  const rawScale = Math.min(
    availWidth / canvasWidth / spanX,
    availHeight / canvasHeight / spanY
  );
  const safeMax =
    Number.isFinite(maxScale) && maxScale >= ZOOM_CONFIG.minScale
      ? maxScale
      : ZOOM_CONFIG.maxScale;
  const basePxPerMeter = canvasWidth / TQB_BUILDING_WIDTH_M;
  const densityCapScale =
    basePxPerMeter > 0
      ? Math.max(
          ZOOM_CONFIG.intermediateMaxScale,
          ZOOM_CONFIG.maxAutoFitPxPerMeter / basePxPerMeter
        )
      : safeMax;
  const effectiveAutoMax = Math.min(safeMax, densityCapScale);
  const targetScale = Number(
    Math.max(
      ZOOM_CONFIG.minScale,
      Math.min(effectiveAutoMax, rawScale)
    ).toFixed(3)
  );

  if (targetScale <= 1.001) {
    return { scale: 1, tx: 0, ty: 0 };
  }

  const centerX = ((minX + maxX) * 0.5) * canvasWidth;
  const centerY = ((minY + maxY) * 0.5) * canvasHeight;
  const targetCenterX = safeLeft + availWidth * 0.5;
  const targetCenterY = safeTop + availHeight * 0.5;
  const rawTx = targetCenterX - centerX * targetScale;
  const rawTy = targetCenterY - centerY * targetScale;

  return clampViewportTransform(
    targetScale,
    rawTx,
    rawTy,
    canvasWidth,
    canvasHeight,
    safeMax
  );
}

export function zoomViewportAtPoint(
  current: ViewportTransform,
  nextScale: number,
  focalPx: Point2D,
  canvasWidth: number,
  canvasHeight: number,
  maxScale: number = ZOOM_CONFIG.maxScale
): ViewportTransform {
  if (
    !Number.isFinite(canvasWidth) ||
    !Number.isFinite(canvasHeight) ||
    canvasWidth <= 0 ||
    canvasHeight <= 0
  ) {
    return { scale: 1, tx: 0, ty: 0 };
  }

  const safeMax =
    Number.isFinite(maxScale) && maxScale >= ZOOM_CONFIG.minScale
      ? maxScale
      : ZOOM_CONFIG.maxScale;
  const rawNext = Number.isFinite(nextScale) ? nextScale : current.scale;
  const targetScale = Number(
    Math.max(ZOOM_CONFIG.minScale, Math.min(safeMax, rawNext)).toFixed(3)
  );

  if (targetScale <= 1.001) {
    return { scale: 1, tx: 0, ty: 0 };
  }

  const oldScale =
    Number.isFinite(current.scale) && current.scale > 0 ? current.scale : 1;
  const oldTx = Number.isFinite(current.tx) ? current.tx : 0;
  const oldTy = Number.isFinite(current.ty) ? current.ty : 0;
  const fx = Number.isFinite(focalPx.x) ? focalPx.x : canvasWidth * 0.5;
  const fy = Number.isFinite(focalPx.y) ? focalPx.y : canvasHeight * 0.5;

  const ratio = targetScale / oldScale;
  const rawTx = fx - (fx - oldTx) * ratio;
  const rawTy = fy - (fy - oldTy) * ratio;

  return clampViewportTransform(
    targetScale,
    rawTx,
    rawTy,
    canvasWidth,
    canvasHeight,
    safeMax
  );
}

export function minimapClickToViewport(
  clickNorm: Point2D,
  currentScale: number,
  canvasWidth: number,
  canvasHeight: number,
  maxScale: number = ZOOM_CONFIG.maxScale
): ViewportTransform {
  if (
    !Number.isFinite(canvasWidth) ||
    !Number.isFinite(canvasHeight) ||
    canvasWidth <= 0 ||
    canvasHeight <= 0
  ) {
    return { scale: 1, tx: 0, ty: 0 };
  }
  const safeMax =
    Number.isFinite(maxScale) && maxScale >= ZOOM_CONFIG.minScale
      ? maxScale
      : ZOOM_CONFIG.maxScale;
  const roundedScale = Number(
    Math.max(
      ZOOM_CONFIG.minScale,
      Math.min(safeMax, Number.isFinite(currentScale) ? currentScale : 1)
    ).toFixed(3)
  );
  if (roundedScale <= 1.001) {
    return { scale: 1, tx: 0, ty: 0 };
  }

  const nx = Math.max(0, Math.min(1, Number.isFinite(clickNorm.x) ? clickNorm.x : 0.5));
  const ny = Math.max(0, Math.min(1, Number.isFinite(clickNorm.y) ? clickNorm.y : 0.5));
  const targetPxX = nx * canvasWidth;
  const targetPxY = ny * canvasHeight;
  const rawTx = canvasWidth * 0.5 - targetPxX * roundedScale;
  const rawTy = canvasHeight * 0.5 - targetPxY * roundedScale;

  return clampViewportTransform(
    roundedScale,
    rawTx,
    rawTy,
    canvasWidth,
    canvasHeight,
    safeMax
  );
}

export interface RoomBoundsMeters {
  minXM: number;
  minYM: number;
  maxXM: number;
  maxYM: number;
  widthM: number;
  depthM: number;
}

function clampUnit(n: number): number {
  if (!Number.isFinite(n)) return 0.5;
  return Math.max(0, Math.min(1, n));
}

export function normalizedToFloorMeters(point: Point2D): Point2D {
  return {
    x: Number((clampUnit(point.x) * TQB_BUILDING_WIDTH_M).toFixed(2)),
    y: Number((clampUnit(point.y) * TQB_BUILDING_DEPTH_M).toFixed(2)),
  };
}

export function floorMetersToNormalized(pointM: Point2D): Point2D {
  const safeX = Number.isFinite(pointM.x) ? pointM.x : TQB_BUILDING_WIDTH_M * 0.5;
  const safeY = Number.isFinite(pointM.y) ? pointM.y : TQB_BUILDING_DEPTH_M * 0.5;
  return {
    x: Number(clampUnit(safeX / TQB_BUILDING_WIDTH_M).toFixed(4)),
    y: Number(clampUnit(safeY / TQB_BUILDING_DEPTH_M).toFixed(4)),
  };
}

export function getRoomBoundsMeters(
  polygon: readonly Point2D[] | undefined | null
): RoomBoundsMeters | null {
  if (!polygon || polygon.length < 3) return null;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (const pt of polygon) {
    if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue;
    const xM = clampUnit(pt.x) * TQB_BUILDING_WIDTH_M;
    const yM = clampUnit(pt.y) * TQB_BUILDING_DEPTH_M;
    if (xM < minX) minX = xM;
    if (xM > maxX) maxX = xM;
    if (yM < minY) minY = yM;
    if (yM > maxY) maxY = yM;
  }

  if (!Number.isFinite(minX) || !Number.isFinite(minY)) return null;
  const widthM = maxX - minX;
  const depthM = maxY - minY;
  if (widthM <= 0.05 || depthM <= 0.05) return null;

  return {
    minXM: Number(minX.toFixed(2)),
    minYM: Number(minY.toFixed(2)),
    maxXM: Number(maxX.toFixed(2)),
    maxYM: Number(maxY.toFixed(2)),
    widthM: Number(widthM.toFixed(2)),
    depthM: Number(depthM.toFixed(2)),
  };
}

export function normalizedToRoomLocalMeters(
  point: Point2D,
  polygon: readonly Point2D[] | undefined | null
): { localXM: number; localYM: number; bounds: RoomBoundsMeters } | null {
  const bounds = getRoomBoundsMeters(polygon);
  if (!bounds) return null;
  const floorM = normalizedToFloorMeters(point);
  return {
    localXM: Number((floorM.x - bounds.minXM).toFixed(2)),
    localYM: Number((floorM.y - bounds.minYM).toFixed(2)),
    bounds,
  };
}

export function roomLocalMetersToNormalized(
  localXM: number,
  localYM: number,
  polygon: readonly Point2D[] | undefined | null
): Point2D {
  const bounds = getRoomBoundsMeters(polygon);
  if (!bounds) {
    return floorMetersToNormalized({ x: localXM, y: localYM });
  }
  const safeLocalX = Number.isFinite(localXM) ? localXM : bounds.widthM * 0.5;
  const safeLocalY = Number.isFinite(localYM) ? localYM : bounds.depthM * 0.5;
  return floorMetersToNormalized({
    x: bounds.minXM + safeLocalX,
    y: bounds.minYM + safeLocalY,
  });
}

export function getDefaultDevicePositionForRoom(
  room: RoomResponse | null | undefined
): Point2D {
  if (!room) return { x: 0.5, y: 0.5 };
  const poly = resolveRoomPolygon(room, 0);
  if (Array.isArray(poly) && poly.length >= 3) {
    const center = computeVisualPolygonCenter(poly);
    return {
      x: Number(clampUnit(center.x).toFixed(4)),
      y: Number(clampUnit(center.y).toFixed(4)),
    };
  }
  return { x: 0.5, y: 0.5 };
}

export interface FormattedDevicePositionVi {
  primary: string;
  secondary: string | null;
  isRoomLocal: boolean;
}

export function formatDevicePositionMetersVi(
  point: Point2D | null | undefined,
  polygon?: readonly Point2D[] | null
): FormattedDevicePositionVi {
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) {
    return {
      primary: 'Chưa chấm tọa độ',
      secondary: null,
      isRoomLocal: false,
    };
  }

  const floorM = normalizedToFloorMeters(point);
  const floorLabel = `Sàn: ${floorM.x.toFixed(1)} m × ${floorM.y.toFixed(1)} m`;
  const roomLocal = normalizedToRoomLocalMeters(point, polygon);

  if (roomLocal) {
    return {
      primary: `Tây ${roomLocal.localXM.toFixed(1)} m · Bắc ${roomLocal.localYM.toFixed(1)} m`,
      secondary: floorLabel,
      isRoomLocal: true,
    };
  }

  return {
    primary: `X: ${floorM.x.toFixed(1)} m · Y: ${floorM.y.toFixed(1)} m`,
    secondary: `Toàn sàn ${TQB_BUILDING_WIDTH_M.toFixed(0)} × ${TQB_BUILDING_DEPTH_M.toFixed(1)} m`,
    isRoomLocal: false,
  };
}

export interface WallDistanceRay {
  readonly hitNorm: Point2D;
  readonly distanceM: number;
}

export interface RoomWallDistancesMeters {
  readonly west: WallDistanceRay;
  readonly east: WallDistanceRay;
  readonly north: WallDistanceRay;
  readonly south: WallDistanceRay;
  readonly inside: boolean;
  readonly hasPolygon: boolean;
}

export function computeRoomWallDistancesMeters(
  point: Point2D,
  polygon: readonly Point2D[] | undefined | null
): RoomWallDistancesMeters {
  const px = clampUnit(point.x);
  const py = clampUnit(point.y);
  const hasPolygon = Array.isArray(polygon) && polygon.length >= 3;
  const inside = hasPolygon ? isPointInPolygon({ x: px, y: py }, polygon) : true;

  let westX: number | null = null;
  let eastX: number | null = null;
  let northY: number | null = null;
  let southY: number | null = null;

  if (hasPolygon && inside) {
    const n = polygon.length;
    const eps = 1e-7;
    for (let i = 0; i < n; i += 1) {
      const a = polygon[i];
      const b = polygon[(i + 1) % n];

      const minEy = Math.min(a.y, b.y);
      const maxEy = Math.max(a.y, b.y);
      if (py >= minEy - eps && py <= maxEy + eps && Math.abs(b.y - a.y) > eps) {
        const t = (py - a.y) / (b.y - a.y);
        if (t >= -eps && t <= 1 + eps) {
          const ix = a.x + t * (b.x - a.x);
          if (ix <= px + eps && (westX === null || ix > westX)) {
            westX = ix;
          }
          if (ix >= px - eps && (eastX === null || ix < eastX)) {
            eastX = ix;
          }
        }
      } else if (Math.abs(a.y - py) <= eps && Math.abs(b.y - py) <= eps) {
        for (const candX of [a.x, b.x]) {
          if (candX <= px + eps && (westX === null || candX > westX)) {
            westX = candX;
          }
          if (candX >= px - eps && (eastX === null || candX < eastX)) {
            eastX = candX;
          }
        }
      }

      const minEx = Math.min(a.x, b.x);
      const maxEx = Math.max(a.x, b.x);
      if (px >= minEx - eps && px <= maxEx + eps && Math.abs(b.x - a.x) > eps) {
        const t = (px - a.x) / (b.x - a.x);
        if (t >= -eps && t <= 1 + eps) {
          const iy = a.y + t * (b.y - a.y);
          if (iy <= py + eps && (northY === null || iy > northY)) {
            northY = iy;
          }
          if (iy >= py - eps && (southY === null || iy < southY)) {
            southY = iy;
          }
        }
      } else if (Math.abs(a.x - px) <= eps && Math.abs(b.x - px) <= eps) {
        for (const candY of [a.y, b.y]) {
          if (candY <= py + eps && (northY === null || candY > northY)) {
            northY = candY;
          }
          if (candY >= py - eps && (southY === null || candY < southY)) {
            southY = candY;
          }
        }
      }
    }
  }

  const bounds = hasPolygon ? getRoomBoundsMeters(polygon) : null;
  const fallbackWestX = bounds ? bounds.minXM / TQB_BUILDING_WIDTH_M : 0;
  const fallbackEastX = bounds ? bounds.maxXM / TQB_BUILDING_WIDTH_M : 1;
  const fallbackNorthY = bounds ? bounds.minYM / TQB_BUILDING_DEPTH_M : 0;
  const fallbackSouthY = bounds ? bounds.maxYM / TQB_BUILDING_DEPTH_M : 1;

  const finalWestX = clampUnit(westX ?? fallbackWestX);
  const finalEastX = clampUnit(eastX ?? fallbackEastX);
  const finalNorthY = clampUnit(northY ?? fallbackNorthY);
  const finalSouthY = clampUnit(southY ?? fallbackSouthY);

  return {
    west: {
      hitNorm: { x: finalWestX, y: py },
      distanceM: Number(
        (Math.abs(px - finalWestX) * TQB_BUILDING_WIDTH_M).toFixed(2)
      ),
    },
    east: {
      hitNorm: { x: finalEastX, y: py },
      distanceM: Number(
        (Math.abs(finalEastX - px) * TQB_BUILDING_WIDTH_M).toFixed(2)
      ),
    },
    north: {
      hitNorm: { x: px, y: finalNorthY },
      distanceM: Number(
        (Math.abs(py - finalNorthY) * TQB_BUILDING_DEPTH_M).toFixed(2)
      ),
    },
    south: {
      hitNorm: { x: px, y: finalSouthY },
      distanceM: Number(
        (Math.abs(finalSouthY - py) * TQB_BUILDING_DEPTH_M).toFixed(2)
      ),
    },
    inside,
    hasPolygon,
  };
}

export function snapNormalizedToMeters(
  point: Point2D,
  stepM: number,
  polygon?: readonly Point2D[] | null
): Point2D {
  const safeStep = Number.isFinite(stepM) && stepM > 0 ? stepM : 0.25;
  const bounds = polygon && polygon.length >= 3 ? getRoomBoundsMeters(polygon) : null;
  const floorM = normalizedToFloorMeters(point);
  if (bounds) {
    const snappedLocalX = Math.round((floorM.x - bounds.minXM) / safeStep) * safeStep;
    const snappedLocalY = Math.round((floorM.y - bounds.minYM) / safeStep) * safeStep;
    return floorMetersToNormalized({
      x: bounds.minXM + snappedLocalX,
      y: bounds.minYM + snappedLocalY,
    });
  }
  const snappedX = Math.round(floorM.x / safeStep) * safeStep;
  const snappedY = Math.round(floorM.y / safeStep) * safeStep;
  return floorMetersToNormalized({ x: snappedX, y: snappedY });
}
