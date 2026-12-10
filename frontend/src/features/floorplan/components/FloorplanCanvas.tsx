'use client';

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ChevronDown,
  ChevronUp,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  RotateCcw,
  Scan,
  SlidersHorizontal,
} from 'lucide-react';
import {
  TQB_BUILDING_ASPECT_RATIO,
  TQB_BUILDING_DEPTH_M,
  TQB_BUILDING_WIDTH_M,
  getFloorCadSvgPath,
  getFloorLandmarks,
  resolveRoomPolygon,
  resolveRoomPreset,
  synthesizeAnonymousMicroZones,
  type AnonymousMicroZone,
  type TqbLandmark,
} from '@/config/tqb-floorplan-presets';
import { type HeatmapLayerMetric } from '@/config/thresholds';
import {
  FLOORPLAN_INTERACTION_CONFIG,
  TIMING_CONFIG,
  ZOOM_CONFIG,
  type ManagerStatusFilter,
} from '@/config/floorplan-hmi.config';
import {
  clampViewportTransform,
  computePinchScale,
  fitFloorToViewport,
  fitPolygonToViewport,
  formatDevicePositionMetersVi,
  normalizedToPixel,
  pixelToNormalized,
  rescaleViewportTransform,
  zoomViewportAtPoint,
  type ViewportTransform,
} from '@/lib/floorplan/coords';
import { type IdwSamplePoint } from '@/lib/floorplan/idw';
import {
  computePolygonSignedArea,
  computeVisualPolygonCenter,
  isPointInPolygon,
} from '@/lib/floorplan/polygon';
import {
  computeLabelPlacements,
  computeRoomLabelPriority,
  getLodConfig,
  type LabelDensity,
  type LabelRequest,
  type LabelStyleTier,
  type Obstacle,
  type RoomLabelStyle,
} from '@/lib/floorplan/labelLayout';
import {
  clusterDeviceNodes,
  type DeviceCluster,
} from '@/lib/floorplan/clustering';
import { computePopoverPlacement } from '@/lib/floorplan/popoverPosition';
import {
  METRIC_LAYER_META,
  clearHeatmapBitmapCache,
  computeRoomBlindspotRatio,
  getContinuousMetricColorCss,
  getMetricStatusSymbol,
  renderWeatherDiffusionHeatmap,
} from '@/lib/floorplan/weatherPalette';
import {
  evaluateAnimatedMetricState,
  isReducedMotionPreferred,
  updateAnimatedMetricState,
  type AnimatedMetricState,
} from '@/lib/floorplan/metricTransition';
import {
  evaluateRoomReliability,
  type RoomReliabilitySummary,
} from '@/lib/floorplan/reliability';
import {
  FURNITURE_CATALOG,
  filterVisibleFurnitureItems,
  resolveFurnitureCatalogEntry,
  type FurnitureCatalogEntry,
} from '@/config/furniture-catalog';
import {
  STRUCTURAL_COLUMN_SIZE_M,
  computeSmartDragPosition,
  findTopmostFurnitureAtPoint,
  furnitureMetersToPixelSize,
  getFurnitureObbCornersNorm,
  snapNormalizedPointToGrid,
  type AlignmentGuide,
} from '@/lib/floorplan/furnitureGeometry';
import type {
  OneHourDeltaResult,
  PlaybackRoomState,
} from '@/lib/floorplan/timeAnalysis';
import { formatMetrics } from '@/lib/format/metrics';
import { formatRelativeTime, isTelemetryStale } from '@/lib/format/datetime';
import { useFloorplanI18n } from '@/i18n';
import type {
  AlertSeverity,
  DeviceResponse,
  FurnitureItem,
  Point2D,
  RoomResponse,
  TelemetryResponse,
} from '@/types/api';

export function extractLayerMetricValue(
  telemetry: TelemetryResponse | null | undefined,
  layer: HeatmapLayerMetric
): number | null {
  if (!telemetry) return null;
  switch (layer) {
    case 'comfortScore':
      return telemetry.comfortScore?.overall ?? null;
    case 'noiseAvg':
      return telemetry.acoustics?.noiseAvg ?? null;
    case 'pm2_5':
      return telemetry.airQuality?.pm2_5 ?? null;
    case 'temperature':
      return telemetry.environment?.temperature ?? null;
    case 'humidity':
      return telemetry.environment?.humidity ?? null;
    case 'lux':
      return telemetry.environment?.lux ?? null;
    case 'co2':
      return telemetry.environment?.co2 ?? null;
    case 'wifiRssi':
      return telemetry.wifiRssi ?? null;
  }
}

export function formatLayerMetricValue(
  value: number | null | undefined,
  layer: HeatmapLayerMetric
): string {
  switch (layer) {
    case 'comfortScore':
      return formatMetrics.comfortScore(value);
    case 'noiseAvg':
      return formatMetrics.noise(value);
    case 'pm2_5':
      return formatMetrics.pm(value);
    case 'temperature':
      return formatMetrics.temperature(value);
    case 'humidity':
      return formatMetrics.humidity(value);
    case 'lux':
      return formatMetrics.lux(value);
    case 'co2':
      return formatMetrics.co2(value);
    case 'wifiRssi':
      return formatMetrics.rssi(value);
  }
}

function resolveDeviceTelemetry(
  dev: DeviceResponse,
  deviceTelemetryMap: Record<string, TelemetryResponse | null | undefined>,
  roomTelemetryMap: Record<string, TelemetryResponse | null | undefined>,
  roomDeviceCount: number
): TelemetryResponse | null | undefined {
  const direct = deviceTelemetryMap[dev.id];
  if (direct) return direct;
  if (!dev.roomId) return undefined;
  const roomLatest = roomTelemetryMap[dev.roomId];
  if (!roomLatest) return undefined;
  if (roomLatest.metadata?.deviceId === dev.id || roomDeviceCount <= 1) {
    return roomLatest;
  }
  return undefined;
}

function computePolygonCentroid(vertices: readonly Point2D[]): Point2D {
  return computeVisualPolygonCenter(vertices);
}

export interface FloorplanCanvasProps {
  rooms: RoomResponse[];
  devices: DeviceResponse[];
  roomTelemetryMap: Record<string, TelemetryResponse | null | undefined>;
  deviceTelemetryMap?: Record<string, TelemetryResponse | null | undefined>;
  activeFloor?: number;
  layer: HeatmapLayerMetric;
  selectedRoomId: string | null;
  onSelectRoom: (room: RoomResponse) => void;
  onSelectDevice?: (device: DeviceResponse, room?: RoomResponse) => void;

  zoomedRoomId?: string | null;
  onZoomRoomChange?: (roomId: string | null) => void;

  selectedBayId?: string | null;
  onSelectBay?: (bay: AnonymousMicroZone, room: RoomResponse) => void;

  showBlindspots?: boolean;

  showReliabilityLayer?: boolean;

  roomReliabilityMap?: Record<string, RoomReliabilitySummary>;

  showTechOverlay?: boolean;

  highlightedZoneIds?: readonly string[];

  firingRoomIds?: readonly string[];

  focusedDeviceId?: string | null;

  alertingDeviceIds?: readonly string[];

  defaultLabelDensity?: LabelDensity;

  roomAlertCounts?: Record<string, number>;

  roomAlertSeverities?: Record<string, AlertSeverity | undefined>;

  overdueRoomIds?: ReadonlySet<string> | readonly string[];

  activeStatusFilter?: ManagerStatusFilter;

  roomMatchesFilterMap?: Record<string, boolean>;

  viewport?: ViewportTransform;

  initialViewport?: ViewportTransform | null;
  onViewportChange?: (viewport: ViewportTransform) => void;

  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;

  maxViewportHeightPx?: number;

  onHoverRoomChange?: (room: RoomResponse | null) => void;

  showFurnitureLayer?: boolean;

  furnitureItems?: readonly FurnitureItem[];

  furnitureOpacity?: number;

  furnitureEditMode?: boolean;

  selectedFurnitureIds?: readonly string[];

  invalidFurnitureIds?: ReadonlySet<string> | readonly string[];

  hideSensitiveFurniture?: boolean;

  furnitureCatalog?: readonly FurnitureCatalogEntry[];

  snapFurnitureGrid?: boolean;

  snapStepM?: number;

  invalidFurnitureReasons?: Record<string, readonly string[]>;
  onSelectFurnitureIds?: (ids: string[]) => void;
  onUpdateFurnitureItems?: (items: FurnitureItem[]) => void;
  onCommitFurnitureItems?: (items: FurnitureItem[]) => void;

  onlyExceedingThreshold?: boolean;

  roomTelemetryHistoryMap?: Record<string, readonly number[]>;

  roomDeltaMap?: Record<string, OneHourDeltaResult>;

  playbackRoomStateMap?: Record<string, PlaybackRoomState>;

  showHoverPopover?: boolean;

  nowMs?: number;
}

const EMPTY_FURNITURE_ITEMS: readonly FurnitureItem[] = [];
const EMPTY_STRING_IDS: readonly string[] = [];
const EMPTY_DEVICE_TELEMETRY_MAP: Record<string, TelemetryResponse | null | undefined> = {};

function FloorplanCanvasInner({
  rooms,
  devices,
  roomTelemetryMap,
  deviceTelemetryMap = EMPTY_DEVICE_TELEMETRY_MAP,
  activeFloor: activeFloorProp,
  layer,
  selectedRoomId,
  onSelectRoom,
  onSelectDevice,
  zoomedRoomId: controlledZoomedRoomId,
  onZoomRoomChange,
  selectedBayId,
  onSelectBay,
  showBlindspots = false,
  showReliabilityLayer = false,
  roomReliabilityMap,
  showTechOverlay = false,
  highlightedZoneIds,
  firingRoomIds = EMPTY_STRING_IDS,
  focusedDeviceId = null,
  alertingDeviceIds = EMPTY_STRING_IDS,
  defaultLabelDensity,
  roomAlertCounts,
  roomAlertSeverities,
  overdueRoomIds,
  activeStatusFilter = 'ALL',
  roomMatchesFilterMap,
  viewport: controlledViewport,
  initialViewport = null,
  onViewportChange,
  isFullscreen: controlledFullscreen,
  onToggleFullscreen,
  maxViewportHeightPx,
  onHoverRoomChange,
  showFurnitureLayer = true,
  furnitureItems = EMPTY_FURNITURE_ITEMS,
  furnitureOpacity = 0.65,
  furnitureEditMode = false,
  selectedFurnitureIds = EMPTY_STRING_IDS,
  invalidFurnitureIds,
  invalidFurnitureReasons,
  hideSensitiveFurniture = false,
  furnitureCatalog = FURNITURE_CATALOG,
  snapFurnitureGrid = true,
  snapStepM = 0.25,
  nowMs,
  onSelectFurnitureIds,
  onUpdateFurnitureItems,
  onCommitFurnitureItems,
  onlyExceedingThreshold = false,
  roomTelemetryHistoryMap,
  roomDeltaMap,
  playbackRoomStateMap,
}: FloorplanCanvasProps) {
  const { fp, locale } = useFloorplanI18n();
  const containerRef = useRef<HTMLDivElement>(null);
  const staticCanvasRef = useRef<HTMLCanvasElement>(null);
  const dynamicCanvasRef = useRef<HTMLCanvasElement>(null);
  const editOverlayRef = useRef<HTMLDivElement>(null);

  const [canvasSize, setCanvasSize] = useState<{
    width: number;
    height: number;
  }>({
    width: 960,
    height: Math.round(960 * TQB_BUILDING_ASPECT_RATIO),
  });
  const [hoveredDeviceId, setHoveredDeviceId] = useState<string | null>(null);
  const [hoveredBayId, setHoveredBayId] = useState<string | null>(null);
  const [hoveredRoomId, setHoveredRoomId] = useState<string | null>(null);
  const [hoveredFurnitureId, setHoveredFurnitureId] = useState<string | null>(
    null
  );
  const [hoveredEditFurnitureId, setHoveredEditFurnitureId] = useState<
    string | null
  >(null);
  const [hoverCursorPx, setHoverCursorPx] = useState<Point2D | null>(null);
  const hoverRafRef = useRef<number | null>(null);
  const pendingHoverCursorRef = useRef<Point2D | null>(null);
  const lastCommittedHoverPxRef = useRef<Point2D | null>(null);
  const [activeAlignGuides, setActiveAlignGuides] = useState<
    readonly AlignmentGuide[]
  >([]);
  const [inlineRenameId, setInlineRenameId] = useState<string | null>(null);
  const [inlineRenameValue, setInlineRenameValue] = useState<string>('');
  const [marqueeBoxPx, setMarqueeBoxPx] = useState<{
    startX: number;
    startY: number;
    currX: number;
    currY: number;
  } | null>(null);
  const [labelDensity, setLabelDensity] = useState<LabelDensity>(
    defaultLabelDensity ?? 'clean'
  );
  const [internalZoomedRoomId, setInternalZoomedRoomId] = useState<
    string | null
  >(null);
  const [showCadUnderlay, setShowCadUnderlay] = useState<boolean>(true);
  const [cadImageLoadedFloor, setCadImageLoadedFloor] = useState<number | null>(
    null
  );
  const [internalViewport, setInternalViewport] = useState<ViewportTransform>(
    () => initialViewport ?? { scale: 1, tx: 0, ty: 0 }
  );
  const [internalFullscreen, setInternalFullscreen] = useState<boolean>(false);
  const [toolbarExpanded, setToolbarExpanded] = useState<boolean>(true);
  const [roomBadgeAnchors, setRoomBadgeAnchors] = useState<
    Array<{
      roomId: string;
      code: string;
      count: number;
      severity: AlertSeverity | undefined;
      x: number;
      y: number;
    }>
  >([]);

  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(
    new Map()
  );
  const pinchStartRef = useRef<{ dist: number; scale: number } | null>(null);
  const dragMovedDistRef = useRef<number>(0);
  const lastClickedRoomRef = useRef<{ room: RoomResponse; ts: number } | null>(
    null
  );
  const furnitureDragRef = useRef<{
    itemId: string;
    startClientX: number;
    startClientY: number;
    startNormX: number;
    startNormY: number;
    latestItems: FurnitureItem[];
    moved: boolean;
  } | null>(null);
  const editPanRef = useRef<{
    startClientX: number;
    startClientY: number;
    startTx: number;
    startTy: number;
    moved: boolean;
  } | null>(null);

  const visibleFurnitureItems = useMemo(
    () =>
      filterVisibleFurnitureItems(
        furnitureItems,
        furnitureCatalog,
        hideSensitiveFurniture
      ),
    [furnitureItems, furnitureCatalog, hideSensitiveFurniture]
  );

  const selectedFurnitureSet = useMemo(
    () => new Set(selectedFurnitureIds),
    [selectedFurnitureIds]
  );

  const invalidFurnitureSet = useMemo(
    () =>
      invalidFurnitureIds instanceof Set
        ? invalidFurnitureIds
        : new Set(invalidFurnitureIds ?? []),
    [invalidFurnitureIds]
  );

  useEffect(() => {
    if (defaultLabelDensity) {
      setLabelDensity(defaultLabelDensity);
    }
  }, [defaultLabelDensity]);

  const zoomedRoomId =
    controlledZoomedRoomId !== undefined
      ? controlledZoomedRoomId
      : internalZoomedRoomId;

  const setZoomedRoomId = useCallback(
    (nextId: string | null) => {
      setInternalZoomedRoomId(nextId);
      onZoomRoomChange?.(nextId);
    },
    [onZoomRoomChange]
  );

  useEffect(() => {
    if (typeof document === 'undefined' || onToggleFullscreen) return;
    const handleFsChange = () => {
      setInternalFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFsChange);
    };
  }, [onToggleFullscreen]);

  const isFullscreen =
    controlledFullscreen !== undefined
      ? controlledFullscreen
      : internalFullscreen;

  const handleFullscreenToggle = useCallback(async () => {
    if (onToggleFullscreen) {
      onToggleFullscreen();
      return;
    }
    try {
      if (typeof document === 'undefined') return;
      if (document.fullscreenElement) {
        await document.exitFullscreen?.();
        setInternalFullscreen(false);
      } else if (containerRef.current?.requestFullscreen) {
        await containerRef.current.requestFullscreen();
        setInternalFullscreen(true);
      }
    } catch {

    }
  }, [onToggleFullscreen]);

  const activeFloor = useMemo(() => {
    if (typeof activeFloorProp === 'number' && Number.isFinite(activeFloorProp)) {
      return activeFloorProp === 0 ? 1 : activeFloorProp;
    }
    if (rooms.length === 0) return 1;
    const f = rooms[0].floor;
    return f === 0 ? 1 : f;
  }, [activeFloorProp, rooms]);

  const cadImagesRef = useRef<Map<string, HTMLImageElement>>(new Map());
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let cancelled = false;
    const svgPath = getFloorCadSvgPath(activeFloor);
    if (cadImagesRef.current.has(svgPath)) {
      setCadImageLoadedFloor(activeFloor);
      return;
    }
    const img = new window.Image();
    img.onload = () => {
      if (cancelled) return;
      if (cadImagesRef.current.size >= 12) {
        const oldestKey = cadImagesRef.current.keys().next().value;
        if (oldestKey) {
          cadImagesRef.current.delete(oldestKey);
        }
      }
      cadImagesRef.current.set(svgPath, img);
      setCadImageLoadedFloor(activeFloor);
    };
    img.src = svgPath;
    return () => {
      cancelled = true;
    };
  }, [activeFloor]);

  useEffect(() => {
    const cadMap = cadImagesRef.current;
    return () => {
      cadMap.clear();
      clearHeatmapBitmapCache();
    };
  }, []);

  const enrichedRooms = useMemo(() => {
    return rooms
      .map((room, idx) => {
        const preset = resolveRoomPreset(room, idx);
        const polygon = resolveRoomPolygon(room, idx);
        const roomLatest = roomTelemetryMap[room.id];
        const microZones = synthesizeAnonymousMicroZones(
          room,
          roomLatest,
          idx
        );
        return {
          room,
          idx,
          preset,
          polygon,
          microZones,
        };
      })
      .filter(
        (
          item
        ): item is typeof item & {
          polygon: readonly Point2D[];
        } => Boolean(item.polygon && item.polygon.length >= 3)
      );
  }, [rooms, roomTelemetryMap]);

  const roomById = useMemo(() => {
    const map = new Map<string, RoomResponse>();
    for (const r of rooms) {
      map.set(r.id, r);
    }
    return map;
  }, [rooms]);

  const firingRoomSet = useMemo(
    () => new Set(firingRoomIds),
    [firingRoomIds]
  );

  const zoomViewport = useMemo(() => {
    const base = controlledViewport ?? internalViewport;
    const clamped = clampViewportTransform(
      base.scale,
      base.tx,
      base.ty,
      canvasSize.width,
      canvasSize.height,
      ZOOM_CONFIG.maxScale
    );
    return {
      ...clamped,
      isZoomed: clamped.scale > 1.01,
    };
  }, [
    controlledViewport,
    internalViewport,
    canvasSize.width,
    canvasSize.height,
  ]);

  const latestViewportRef = useRef<ViewportTransform & { isZoomed: boolean }>(
    zoomViewport
  );
  latestViewportRef.current = zoomViewport;

  const userManipulatedViewportRef = useRef<boolean>(false);
  const prevCanvasSizeRef = useRef<{ width: number; height: number }>(canvasSize);
  const rawInternalViewportRef = useRef<ViewportTransform>(internalViewport);
  rawInternalViewportRef.current = internalViewport;

  const commitViewport = useCallback(
    (
      next: ViewportTransform,
      options?: { userInitiated?: boolean }
    ) => {
      if (options?.userInitiated !== false) {
        userManipulatedViewportRef.current = true;
      }
      const clamped = clampViewportTransform(
        next.scale,
        next.tx,
        next.ty,
        canvasSize.width,
        canvasSize.height,
        ZOOM_CONFIG.maxScale
      );
      latestViewportRef.current = {
        ...clamped,
        isZoomed: clamped.scale > 1.01,
      };
      if (!controlledViewport) {
        rawInternalViewportRef.current = clamped;
        setInternalViewport(clamped);
      }
      onViewportChange?.(clamped);
    },
    [
      canvasSize.width,
      canvasSize.height,
      controlledViewport,
      onViewportChange,
    ]
  );

  const roomFitSafeInsets = useMemo(
    () => ({ topInsetPx: 48, bottomInsetPx: 12 }) as const,
    []
  );

  const prevZoomedRoomIdRef = useRef<string | null>(null);
  const prevFloorRef = useRef<number>(activeFloor);
  const appliedInitialViewportSigRef = useRef<string | null>(null);

  useEffect(() => {
    if (!initialViewport || controlledViewport) return;
    const sig = `${initialViewport.scale.toFixed(3)}:${initialViewport.tx.toFixed(2)}:${initialViewport.ty.toFixed(2)}`;
    if (appliedInitialViewportSigRef.current === sig) return;
    appliedInitialViewportSigRef.current = sig;
    prevZoomedRoomIdRef.current = zoomedRoomId ?? null;
    prevFloorRef.current = activeFloor;
    commitViewport(initialViewport, { userInitiated: true });
  }, [
    initialViewport,
    controlledViewport,
    zoomedRoomId,
    activeFloor,
    commitViewport,
  ]);

  const roomPolygonsSignature = useMemo(
    () => enrichedRooms.map((er) => er.room.id).join(','),
    [enrichedRooms]
  );

  useEffect(() => {
    const prevSize = prevCanvasSizeRef.current;
    const sizeChanged =
      prevSize.width !== canvasSize.width ||
      prevSize.height !== canvasSize.height;
    prevCanvasSizeRef.current = canvasSize;

    if (controlledViewport) return;

    if (!zoomedRoomId) {
      if (prevZoomedRoomIdRef.current !== null) {
        prevZoomedRoomIdRef.current = null;
        userManipulatedViewportRef.current = false;
        commitViewport(fitFloorToViewport(), { userInitiated: false });
        return;
      }
      if (sizeChanged && rawInternalViewportRef.current.scale > 1.001) {
        commitViewport(
          rescaleViewportTransform(
            rawInternalViewportRef.current,
            prevSize.width,
            prevSize.height,
            canvasSize.width,
            canvasSize.height,
            ZOOM_CONFIG.maxScale
          ),
          { userInitiated: false }
        );
      }
      return;
    }

    const target = enrichedRooms.find((er) => er.room.id === zoomedRoomId);
    if (!target) {
      if (sizeChanged && rawInternalViewportRef.current.scale > 1.001) {
        commitViewport(
          rescaleViewportTransform(
            rawInternalViewportRef.current,
            prevSize.width,
            prevSize.height,
            canvasSize.width,
            canvasSize.height,
            ZOOM_CONFIG.maxScale
          ),
          { userInitiated: false }
        );
      }
      return;
    }

    if (prevZoomedRoomIdRef.current !== zoomedRoomId) {
      prevZoomedRoomIdRef.current = zoomedRoomId;
      userManipulatedViewportRef.current = false;
      commitViewport(
        fitPolygonToViewport(
          target.polygon,
          canvasSize.width,
          canvasSize.height,
          ZOOM_CONFIG.roomFitPaddingRatio,
          ZOOM_CONFIG.maxScale,
          roomFitSafeInsets
        ),
        { userInitiated: false }
      );
      return;
    }

    if (sizeChanged) {
      if (!userManipulatedViewportRef.current) {
        commitViewport(
          fitPolygonToViewport(
            target.polygon,
            canvasSize.width,
            canvasSize.height,
            ZOOM_CONFIG.roomFitPaddingRatio,
            ZOOM_CONFIG.maxScale,
            roomFitSafeInsets
          ),
          { userInitiated: false }
        );
      } else if (rawInternalViewportRef.current.scale > 1.001) {
        commitViewport(
          rescaleViewportTransform(
            rawInternalViewportRef.current,
            prevSize.width,
            prevSize.height,
            canvasSize.width,
            canvasSize.height,
            ZOOM_CONFIG.maxScale
          ),
          { userInitiated: false }
        );
      }
    }
  }, [
    zoomedRoomId,
    roomPolygonsSignature,
    enrichedRooms,
    canvasSize,
    controlledViewport,
    commitViewport,
    roomFitSafeInsets,
  ]);

  useEffect(() => {
    if (prevFloorRef.current !== activeFloor) {
      prevFloorRef.current = activeFloor;
      clearHeatmapBitmapCache();
      if (!zoomedRoomId && !controlledViewport) {
        userManipulatedViewportRef.current = false;
        commitViewport(fitFloorToViewport(), { userInitiated: false });
      }
    }
  }, [activeFloor, zoomedRoomId, controlledViewport, commitViewport]);

  const toScreenPx = useCallback(
    (normPt: Point2D): Point2D => {
      const base = normalizedToPixel(normPt, canvasSize.width, canvasSize.height);
      return {
        x: base.x * zoomViewport.scale + zoomViewport.tx,
        y: base.y * zoomViewport.scale + zoomViewport.ty,
      };
    },
    [canvasSize.width, canvasSize.height, zoomViewport]
  );

  const lodConfig = useMemo(
    () => getLodConfig(labelDensity, zoomViewport.scale),
    [labelDensity, zoomViewport.scale]
  );

  const positionedDevices = useMemo(() => {
    const polygonByRoomId = new Map<string, readonly Point2D[]>();
    for (const item of enrichedRooms) {
      polygonByRoomId.set(item.room.id, item.polygon);
    }
    const perRoomIdx = new Map<string, number>();

    return devices
      .filter((d) => d.roomId && roomById.has(d.roomId))
      .map((d) => {
        if (typeof d.posX === 'number' && typeof d.posY === 'number') {
          return d;
        }
        const poly = polygonByRoomId.get(d.roomId!);
        const center =
          poly && poly.length >= 3
            ? computePolygonCentroid(poly)
            : { x: 0.5, y: 0.5 };
        const idxInRoom = perRoomIdx.get(d.roomId!) ?? 0;
        perRoomIdx.set(d.roomId!, idxInRoom + 1);
        const angle = idxInRoom * 1.25;
        const radius = idxInRoom === 0 ? 0 : 0.022;
        return {
          ...d,
          posX: Number(
            Math.max(0.02, Math.min(0.98, center.x + Math.cos(angle) * radius)).toFixed(4)
          ),
          posY: Number(
            Math.max(0.02, Math.min(0.98, center.y + Math.sin(angle) * radius)).toFixed(4)
          ),
        };
      });
  }, [devices, roomById, enrichedRooms]);

  const alertingDeviceSet = useMemo(
    () => new Set(alertingDeviceIds),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [alertingDeviceIds.join('|')]
  );

  const overdueRoomSet = useMemo(
    () =>
      overdueRoomIds instanceof Set
        ? overdueRoomIds
        : new Set(overdueRoomIds ?? []),
    [overdueRoomIds]
  );

  const deviceClusters = useMemo<Array<DeviceCluster<DeviceResponse>>>(() => {
    const inputs = positionedDevices.map((device) => {
      const screenPx = toScreenPx({ x: device.posX!, y: device.posY! });
      const isAlerting =
        alertingDeviceSet.has(device.id) ||
        alertingDeviceSet.has(device.hardwareId);
      const roomHasAlert = Boolean(
        device.roomId &&
          ((roomAlertCounts?.[device.roomId] ?? 0) > 0 ||
            firingRoomSet.has(device.roomId))
      );
      const roomSeverity = device.roomId
        ? roomAlertSeverities?.[device.roomId]
        : undefined;
      const severity =
        isAlerting || (roomHasAlert && alertingDeviceSet.size === 0)
          ? (roomSeverity ?? 'HIGH')
          : null;
      const isFocused = Boolean(
        focusedDeviceId &&
          (device.id === focusedDeviceId ||
            device.hardwareId === focusedDeviceId)
      );

      return {
        device,
        screenPx,
        severity,
        isAlerting: isAlerting || Boolean(severity),
        isFocused,
      };
    });

    return clusterDeviceNodes(inputs, zoomViewport.scale, {
      clusterRadiusPx: FLOORPLAN_INTERACTION_CONFIG.clusterRadiusPx,
      maxClusterScale: lodConfig.clusterSensors
        ? FLOORPLAN_INTERACTION_CONFIG.clusterMaxScale
        : 0,
      canvasWidth: canvasSize.width,
      canvasHeight: canvasSize.height,
    });
  }, [
    positionedDevices,
    toScreenPx,
    alertingDeviceSet,
    roomAlertCounts,
    roomAlertSeverities,
    firingRoomSet,
    focusedDeviceId,
    zoomViewport.scale,
    lodConfig.clusterSensors,
    canvasSize.width,
    canvasSize.height,
  ]);

  const handleClusterExpand = useCallback(
    (centroidNorm: Point2D, targetScale: number) => {
      const basePx = normalizedToPixel(
        centroidNorm,
        canvasSize.width,
        canvasSize.height
      );
      const rawTx = canvasSize.width * 0.5 - basePx.x * targetScale;
      const rawTy = canvasSize.height * 0.5 - basePx.y * targetScale;
      commitViewport(
        clampViewportTransform(
          targetScale,
          rawTx,
          rawTy,
          canvasSize.width,
          canvasSize.height,
          ZOOM_CONFIG.maxScale
        )
      );
    },
    [canvasSize.width, canvasSize.height, commitViewport]
  );

  const floorLandmarks = useMemo(
    () =>
      getFloorLandmarks(activeFloor).filter((lm) => lm.kind !== 'ATRIUM'),
    [activeFloor]
  );

  const visibleAnonymousBays = useMemo(() => {
    const items: Array<{ bay: AnonymousMicroZone; room: RoomResponse }> = [];
    for (const { room, preset, microZones } of enrichedRooms) {
      const roomHasDevices = positionedDevices.some(
        (d) => d.roomId === room.id
      );
      const isFocused = room.id === zoomedRoomId || room.id === selectedRoomId;
      const isLargeRoom = (preset?.areaM2 ?? 100) >= 120;

      if (!roomHasDevices && (isLargeRoom || isFocused)) {
        for (const bay of microZones) {
          items.push({ bay, room });
        }
      }
    }
    return items;
  }, [enrichedRooms, positionedDevices, zoomedRoomId, selectedRoomId]);

  const roomsWithRealFurnitureSet = useMemo(() => {
    const set = new Set<string>();
    if (!showFurnitureLayer || visibleFurnitureItems.length === 0) return set;
    for (const { room, polygon } of enrichedRooms) {
      if (
        visibleFurnitureItems.some((item) =>
          isPointInPolygon({ x: item.x, y: item.y }, polygon)
        )
      ) {
        set.add(room.id);
      }
    }
    return set;
  }, [enrichedRooms, showFurnitureLayer, visibleFurnitureItems]);

  const animValuesRef = useRef<Map<string, AnimatedMetricState>>(new Map());
  const prevLayerRef = useRef(layer);

  useEffect(() => {
    const animMap = animValuesRef.current;
    return () => {
      animMap.clear();
    };
  }, []);

  useEffect(() => {
    const layerChanged = prevLayerRef.current !== layer;
    prevLayerRef.current = layer;

    const activeDeviceIds = new Set(devices.map((d) => d.id));
    for (const existingId of animValuesRef.current.keys()) {
      if (!activeDeviceIds.has(existingId)) {
        animValuesRef.current.delete(existingId);
      }
    }

    const prefersReducedMotion = isReducedMotionPreferred();
    const now = performance.now();
    const roomCounts = new Map<string, number>();
    for (const d of devices) {
      if (d.roomId) {
        roomCounts.set(d.roomId, (roomCounts.get(d.roomId) ?? 0) + 1);
      }
    }
    for (const dev of devices) {
      const devTel = resolveDeviceTelemetry(
        dev,
        deviceTelemetryMap,
        roomTelemetryMap,
        dev.roomId ? (roomCounts.get(dev.roomId) ?? 1) : 1
      );
      const targetVal = extractLayerMetricValue(devTel, layer);
      if (targetVal !== null && Number.isFinite(targetVal)) {
        const nextState = updateAnimatedMetricState(
          animValuesRef.current.get(dev.id),
          targetVal,
          now,
          prefersReducedMotion,
          TIMING_CONFIG.transitionDurationMs,
          layerChanged
        );
        animValuesRef.current.set(dev.id, nextState);
      }
    }
  }, [devices, deviceTelemetryMap, roomTelemetryMap, layer]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 && (!maxViewportHeightPx || maxViewportHeightPx <= 320)) {
        return;
      }
      const rawWidth =
        rect.width > 0
          ? rect.width
          : typeof window !== 'undefined' && window.innerWidth > 0
            ? Math.max(320, window.innerWidth - 320)
            : 960;
      const containerW = Math.max(320, Math.floor(rawWidth));
      const maxH =
        maxViewportHeightPx && maxViewportHeightPx > 320
          ? maxViewportHeightPx
          : Infinity;
      let width = containerW;
      let height = Math.max(
        240,
        Math.floor(width * TQB_BUILDING_ASPECT_RATIO)
      );
      if (height > maxH) {
        height = Math.floor(maxH);
        width = Math.max(320, Math.floor(height / TQB_BUILDING_ASPECT_RATIO));
      }
      setCanvasSize((prev) =>
        prev.width === width && prev.height === height
          ? prev
          : { width, height }
      );
    };

    updateSize();
    const observer =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(updateSize)
        : null;
    observer?.observe(el);
    window.addEventListener('resize', updateSize);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', updateSize);
    };
  }, [maxViewportHeightPx]);

  useEffect(() => {
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const targetW = Math.floor(canvasSize.width * dpr);
    const targetH = Math.floor(canvasSize.height * dpr);

    for (const c of [staticCanvasRef.current, dynamicCanvasRef.current]) {
      if (!c) continue;
      if (c.width !== targetW) c.width = targetW;
      if (c.height !== targetH) c.height = targetH;
      c.style.width = `${canvasSize.width}px`;
      c.style.height = `${canvasSize.height}px`;
    }
  }, [canvasSize]);

  useEffect(() => {
    const canvas = dynamicCanvasRef.current;
    const overlay = editOverlayRef.current;
    if (!canvas && !overlay) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const targetEl = overlay ?? canvas;
      if (!targetEl) return;
      const rect = targetEl.getBoundingClientRect();
      const focalPx: Point2D = {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
      };
      const current = latestViewportRef.current;
      const factor =
        e.deltaY < 0
          ? 1 + ZOOM_CONFIG.wheelStep
          : 1 / (1 + ZOOM_CONFIG.wheelStep);
      const nextScale = current.scale * factor;
      const nextVp = zoomViewportAtPoint(
        current,
        nextScale,
        focalPx,
        canvasSize.width,
        canvasSize.height,
        ZOOM_CONFIG.maxScale
      );
      if (nextVp.scale <= 1.001 && zoomedRoomId && !furnitureEditMode) {
        setZoomedRoomId(null);
      }
      commitViewport(nextVp);
    };

    canvas?.addEventListener('wheel', handleWheel, { passive: false });
    overlay?.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      canvas?.removeEventListener('wheel', handleWheel);
      overlay?.removeEventListener('wheel', handleWheel);
    };
  }, [
    canvasSize.width,
    canvasSize.height,
    commitViewport,
    zoomedRoomId,
    setZoomedRoomId,
    furnitureEditMode,
    showFurnitureLayer,
  ]);

  useEffect(() => {
    const canvas = staticCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const { width, height } = canvasSize;
    const targetW = Math.floor(width * dpr);
    const targetH = Math.floor(height * dpr);
    if (canvas.width !== targetW) canvas.width = targetW;
    if (canvas.height !== targetH) canvas.height = targetH;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);

    ctx.save();
    ctx.translate(zoomViewport.tx, zoomViewport.ty);
    ctx.scale(zoomViewport.scale, zoomViewport.scale);

    if (activeFloor >= 2 && activeFloor <= 5) {
      const atriumX = 0.312 * width;
      const atriumY = 0.405 * height;
      const atriumW = 0.376 * width;
      const atriumH = 0.254 * height;
      const radius = Math.min(atriumW, atriumH) * 0.46;

      ctx.save();
      ctx.beginPath();
      ctx.roundRect?.(atriumX, atriumY, atriumW, atriumH, radius);
      ctx.fillStyle = '#F7F8F9';
      ctx.fill();
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1 / zoomViewport.scale;
      ctx.strokeStyle = '#C9D0D6';
      ctx.stroke();
      ctx.setLineDash([]);

      if (lodConfig.showAtriumText) {
        const fontPx = Math.max(11, Math.round(12 / Math.sqrt(zoomViewport.scale)));
        ctx.font = `500 ${fontPx}px Inter, system-ui, sans-serif`;
        ctx.fillStyle = '#5B6770';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('GIẾNG TRỜI', 0.5 * width, 0.532 * height);
      }
      ctx.restore();
    }

    if (showCadUnderlay) {
      const svgPath = getFloorCadSvgPath(activeFloor);
      const cadImg = cadImagesRef.current.get(svgPath);
      if (cadImg) {
        ctx.save();
        ctx.globalAlpha = zoomViewport.isZoomed ? 0.68 : 0.52;
        ctx.drawImage(cadImg, 0, 0, width, height);
        ctx.restore();
      }
    }

    if (showFurnitureLayer && visibleFurnitureItems.length > 0) {
      const clampedOpacity = Math.max(0, Math.min(1, furnitureOpacity));
      const detailLevel = furnitureEditMode || lodConfig.showDetailedFurniture;

      for (const item of visibleFurnitureItems) {
        const entry = resolveFurnitureCatalogEntry(item.typeId, furnitureCatalog);
        const cornersNorm = getFurnitureObbCornersNorm(item);
        const cornersPx = cornersNorm.map((pt) =>
          normalizedToPixel(pt, width, height)
        );
        const centerPx = normalizedToPixel({ x: item.x, y: item.y }, width, height);
        const isSelected = selectedFurnitureSet.has(item.id);
        const isInvalid = invalidFurnitureSet.has(item.id);

        ctx.save();
        ctx.globalAlpha = clampedOpacity;

        ctx.beginPath();
        ctx.moveTo(cornersPx[0].x, cornersPx[0].y);
        ctx.lineTo(cornersPx[1].x, cornersPx[1].y);
        ctx.lineTo(cornersPx[2].x, cornersPx[2].y);
        ctx.lineTo(cornersPx[3].x, cornersPx[3].y);
        ctx.closePath();

        ctx.fillStyle = isInvalid
          ? 'rgba(127, 29, 29, 0.72)'
          : entry.fillColor;
        ctx.fill();

        ctx.lineWidth = (isSelected || isInvalid ? 2.2 : 1.1) / zoomViewport.scale;
        ctx.strokeStyle = isInvalid
          ? '#EF4444'
          : isSelected
            ? '#38BDF8'
            : item.locked
              ? '#F59E0B'
              : entry.strokeColor;
        ctx.stroke();

        if (detailLevel) {
          if (entry.shape === 'bookshelf') {
            const midLeftX = (cornersPx[0].x + cornersPx[3].x) * 0.5;
            const midLeftY = (cornersPx[0].y + cornersPx[3].y) * 0.5;
            const midRightX = (cornersPx[1].x + cornersPx[2].x) * 0.5;
            const midRightY = (cornersPx[1].y + cornersPx[2].y) * 0.5;
            ctx.beginPath();
            ctx.moveTo(midLeftX, midLeftY);
            ctx.lineTo(midRightX, midRightY);
            ctx.stroke();
          } else if (entry.shape === 'desk_cluster') {
            const topMidX = (cornersPx[0].x + cornersPx[1].x) * 0.5;
            const topMidY = (cornersPx[0].y + cornersPx[1].y) * 0.5;
            const botMidX = (cornersPx[3].x + cornersPx[2].x) * 0.5;
            const botMidY = (cornersPx[3].y + cornersPx[2].y) * 0.5;
            ctx.beginPath();
            ctx.moveTo(topMidX, topMidY);
            ctx.lineTo(botMidX, botMidY);
            ctx.stroke();
          } else if (entry.shape === 'door_swing') {
            ctx.beginPath();
            ctx.moveTo(cornersPx[0].x, cornersPx[0].y);
            ctx.lineTo(cornersPx[2].x, cornersPx[2].y);
            ctx.stroke();
          } else if (entry.shape === 'sensor_node') {
            const rPx = Math.max(
              3,
              Math.min(
                10,
                Math.hypot(
                  cornersPx[1].x - cornersPx[0].x,
                  cornersPx[1].y - cornersPx[0].y
                ) * 0.38
              )
            );
            ctx.beginPath();
            ctx.arc(centerPx.x, centerPx.y, rPx, 0, Math.PI * 2);
            ctx.stroke();
          }
        }

        ctx.restore();
      }
    }

    ctx.restore();
    ctx.restore();
  }, [
    canvasSize,
    activeFloor,
    showCadUnderlay,
    cadImageLoadedFloor,
    zoomViewport,
    lodConfig.showAtriumText,
    lodConfig.showFurniture,
    lodConfig.showDetailedFurniture,
    labelDensity,
    showFurnitureLayer,
    visibleFurnitureItems,
    furnitureOpacity,
    furnitureEditMode,
    selectedFurnitureSet,
    invalidFurnitureSet,
    furnitureCatalog,
  ]);

  useEffect(() => {
    const canvas = dynamicCanvasRef.current;
    if (!canvas) return;

    let rafId = 0;
    let isCancelled = false;

    const render = () => {
      if (isCancelled) return;

      const now = performance.now();
      let isTransitioning = false;
      for (const state of animValuesRef.current.values()) {
        if (evaluateAnimatedMetricState(state, now).transitioning) {
          isTransitioning = true;
        }
      }

      const dpr =
        typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
      const { width, height } = canvasSize;
      const targetW = Math.floor(width * dpr);
      const targetH = Math.floor(height * dpr);
      if (canvas.width !== targetW) canvas.width = targetW;
      if (canvas.height !== targetH) canvas.height = targetH;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const normToScreen = (normPt: Point2D): Point2D => {
        const base = normalizedToPixel(normPt, width, height);
        return {
          x: base.x * zoomViewport.scale + zoomViewport.tx,
          y: base.y * zoomViewport.scale + zoomViewport.ty,
        };
      };

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      ctx.save();
      ctx.translate(zoomViewport.tx, zoomViewport.ty);
      ctx.scale(zoomViewport.scale, zoomViewport.scale);

      interface PreparedRoomLabel {
        roomId: string;
        anchorScreen: Point2D;
        screenPolygon: Point2D[];
        areaM2: number;
        isSelected: boolean;
        isZoomTarget: boolean;
        hasAlert: boolean;
        alertCount: number;
        alertSeverity: AlertSeverity | undefined;
        hasOnlineTelemetry: boolean;
        isDimmed: boolean;
        style: RoomLabelStyle;
        shouldPlaceInPass: boolean;
        shortCode: string;
        compactText: string;
        titleLine: string;
        subLine: string;
        techWarningText: string | null;
        priority: number;
      }

      const preparedLabels: PreparedRoomLabel[] = [];
      const alertingRoomOutlines: Array<{
        roomId: string;
        pixelVertices: Point2D[];
        severity: AlertSeverity | undefined;
      }> = [];
      const playbackRoomOutlines: Array<{
        roomId: string;
        pixelVertices: Point2D[];
        role: 'ORIGIN' | 'SPREAD';
      }> = [];

      for (const {
        room,
        preset,
        polygon,
        microZones,
      } of enrichedRooms) {
        const pixelVertices = polygon.map((pt) =>
          normalizedToPixel(pt, width, height)
        );

        const roomDevices = devices.filter((d) => d.roomId === room.id);
        const onlineDevices = roomDevices.filter(
          (d) => d.online || d.connectionState === 'ONLINE'
        );
        const roomLatest = roomTelemetryMap[room.id];
        const roomMetricValue = extractLayerMetricValue(roomLatest, layer);
        const roomReliability = roomReliabilityMap?.[room.id];
        const oneHourDelta = roomDeltaMap?.[room.id];
        const playbackState = playbackRoomStateMap?.[room.id];
        const isSyntheticRoom =
          room.id.startsWith('PRESET_') || Boolean(roomLatest?.isSynthetic);
        const roomIsStale = Boolean(
          roomLatest?.stale === true ||
            (roomReliability
              ? roomReliability.isStale || roomReliability.state === 'STALE'
              : isTelemetryStale(
                  roomLatest?.timestamp,
                  nowMs ?? Date.now(),
                  isSyntheticRoom
                ))
        );
        const roomIsOffline =
          roomReliability?.subKind === 'BLINDSPOT_OFFLINE' ||
          (roomDevices.length > 0 && onlineDevices.length === 0);
        const roomIsBlindspot =
          roomReliability?.state === 'BLINDSPOT' || roomIsOffline;

        const idwSamples: IdwSamplePoint[] = [];
        for (const dev of onlineDevices) {
          if (typeof dev.posX === 'number' && typeof dev.posY === 'number') {
            const devTel = resolveDeviceTelemetry(
              dev,
              deviceTelemetryMap,
              roomTelemetryMap,
              roomDevices.length
            );
            const val = extractLayerMetricValue(devTel, layer);
            const animEntry = animValuesRef.current.get(dev.id);
            const smoothVal = animEntry ? animEntry.current : val;

            if (smoothVal !== null && Number.isFinite(smoothVal)) {
              idwSamples.push({
                x: dev.posX,
                y: dev.posY,
                value: smoothVal,
                online: true,
              });
            }
          }
        }

        const hasOnlineTelemetry =
          !roomIsOffline &&
          ((roomDevices.length === 0 && roomMetricValue !== null) ||
            (onlineDevices.length > 0 &&
              (idwSamples.length > 0 || roomMetricValue !== null)));

        const openAlertCount =
          roomAlertCounts?.[room.id] ?? (firingRoomSet.has(room.id) ? 1 : 0);
        const hasAlert = openAlertCount > 0 || firingRoomSet.has(room.id);
        const alertSeverity = roomAlertSeverities?.[room.id];

        const primaryValue =
          idwSamples.length > 0
            ? idwSamples.reduce((sum, s) => sum + s.value, 0) /
              idwSamples.length
            : roomMetricValue;

        const effectiveRoomType =
          preset?.roomType ?? room.type ?? 'STUDY_ROOM';
        const metricStatus = getMetricStatusSymbol(
          layer,
          primaryValue,
          effectiveRoomType,
          room.thresholds
        );
        const roomExceedsThreshold =
          metricStatus.isExceedingThreshold || hasAlert;
        const isSuppressedNormalRoom =
          onlyExceedingThreshold && !roomExceedsThreshold;

        const isDimmed = Boolean(
          (activeStatusFilter &&
            activeStatusFilter !== 'ALL' &&
            roomMatchesFilterMap &&
            roomMatchesFilterMap[room.id] === false) ||
            isSuppressedNormalRoom
        );

        ctx.save();
        if (isDimmed) {
          ctx.globalAlpha = isSuppressedNormalRoom
            ? 0.35
            : FLOORPLAN_INTERACTION_CONFIG.dimmedRoomOpacity;
        }

        ctx.save();
        if (furnitureEditMode) {
          ctx.globalAlpha = 0.38;
        }
        renderWeatherDiffusionHeatmap(
          ctx,
          pixelVertices,
          idwSamples,
          layer,
          width,
          height,
          roomMetricValue,
          0.26,
          {
            normalizedPolygon: polygon,
            showBlindspots,
            reliabilityMode: showReliabilityLayer,
            roomIsStale,
            roomIsReferencePreset: isSyntheticRoom,
            roomIsBlindspot,
            skipDarkBase: true,
            onlyExceedingThreshold,
            roomExceedsThreshold,
            skipCache: isTransitioning,
          }
        );
        ctx.restore();

        if (showReliabilityLayer && !roomIsStale && onlineDevices.length > 0) {
          ctx.save();
          const scaleFactor = Math.sqrt(zoomViewport.scale);
          for (const dev of onlineDevices) {
            if (typeof dev.posX !== 'number' || typeof dev.posY !== 'number') {
              continue;
            }
            const devPx = normalizedToPixel(
              { x: dev.posX, y: dev.posY },
              width,
              height
            );
            ctx.setLineDash([]);
            ctx.lineWidth = 1.2 / scaleFactor;
            ctx.strokeStyle = 'rgba(47, 93, 124, 0.45)';
            ctx.beginPath();
            ctx.arc(devPx.x, devPx.y, 11 / scaleFactor, 0, Math.PI * 2);
            ctx.stroke();

            ctx.setLineDash([2, 2]);
            ctx.strokeStyle = 'rgba(111, 159, 196, 0.35)';
            ctx.beginPath();
            ctx.arc(devPx.x, devPx.y, 18 / scaleFactor, 0, Math.PI * 2);
            ctx.stroke();
          }
          ctx.setLineDash([]);
          ctx.restore();
        }

        const isSelected = room.id === selectedRoomId;
        const isZoomTarget = room.id === zoomedRoomId;
        const isZoneHighlighted =
          highlightedZoneIds &&
          highlightedZoneIds.length > 0 &&
          preset &&
          highlightedZoneIds.includes(preset.zoneCode);

        const wallColor = isSuppressedNormalRoom ? '#9CA5AE' : '#6B7780';

        ctx.beginPath();
        pixelVertices.forEach((p, vIdx) => {
          if (vIdx === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        });
        ctx.closePath();

        const useDashedReliabilityBorder =
          !hasOnlineTelemetry ||
          roomIsStale ||
          (showReliabilityLayer &&
            (roomReliability?.state === 'BLINDSPOT' ||
              roomReliability?.state === 'INTERPOLATED' ||
              roomIsBlindspot));

        if (isSelected || isZoomTarget) {
          ctx.setLineDash([]);
          ctx.lineWidth = 2.0 / Math.sqrt(zoomViewport.scale);
          ctx.strokeStyle = '#2F5D7C';
        } else if (isZoneHighlighted) {
          ctx.setLineDash([]);
          ctx.lineWidth = 2.0 / Math.sqrt(zoomViewport.scale);
          ctx.strokeStyle = '#A66E1B';
        } else {
          ctx.setLineDash(useDashedReliabilityBorder ? [5, 4] : []);
          ctx.lineWidth = 1.5 / Math.sqrt(zoomViewport.scale);
          ctx.strokeStyle = wallColor;
        }
        ctx.stroke();
        ctx.setLineDash([]);

        if (hasAlert) {
          alertingRoomOutlines.push({
            roomId: room.id,
            pixelVertices,
            severity: alertSeverity,
          });
        }
        if (
          playbackState?.propagationRole === 'ORIGIN' ||
          playbackState?.propagationRole === 'SPREAD'
        ) {
          playbackRoomOutlines.push({
            roomId: room.id,
            pixelVertices,
            role: playbackState.propagationRole,
          });
        }

        if (
          preset?.structuralColumns &&
          (zoomViewport.isZoomed || furnitureEditMode || preset.areaM2 >= 250)
        ) {
          const colSizeWorld = furnitureMetersToPixelSize(
            STRUCTURAL_COLUMN_SIZE_M,
            STRUCTURAL_COLUMN_SIZE_M,
            width,
            height,
            1.0
          );
          const colW = Math.max(4, colSizeWorld.widthPx);
          const colH = Math.max(4, colSizeWorld.heightPx);
          const halfColW = colW * 0.5;
          const halfColH = colH * 0.5;
          for (const colPt of preset.structuralColumns) {
            const colPx = normalizedToPixel(colPt, width, height);
            const left = colPx.x - halfColW;
            const top = colPx.y - halfColH;
            ctx.save();
            if (furnitureEditMode) {
              const pad = 2 / zoomViewport.scale;
              ctx.fillStyle = 'rgba(217, 119, 6, 0.12)';
              ctx.strokeStyle = 'rgba(217, 119, 6, 0.50)';
              ctx.lineWidth = 1 / zoomViewport.scale;
              ctx.beginPath();
              ctx.moveTo(left - pad, top - pad);
              ctx.lineTo(left + colW + pad, top - pad);
              ctx.lineTo(left + colW + pad, top + colH + pad);
              ctx.lineTo(left - pad, top + colH + pad);
              ctx.closePath();
              ctx.fill();
              ctx.stroke();
            }
            ctx.fillStyle = '#F7F8F9';
            ctx.lineWidth = 1 / zoomViewport.scale;
            ctx.strokeStyle = furnitureEditMode ? '#A66E1B' : '#B8C0C7';
            ctx.beginPath();
            ctx.moveTo(left, top);
            ctx.lineTo(left + colW, top);
            ctx.lineTo(left + colW, top + colH);
            ctx.lineTo(left, top + colH);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(left, top);
            ctx.lineTo(left + colW, top + colH);
            ctx.moveTo(left + colW, top);
            ctx.lineTo(left, top + colH);
            ctx.lineWidth = 1 / zoomViewport.scale;
            ctx.strokeStyle = furnitureEditMode ? 'rgba(166, 110, 27, 0.65)' : '#B8C0C7';
            ctx.stroke();
            ctx.restore();
          }
        }

        if (preset?.doorPosition && (zoomViewport.isZoomed || isSelected)) {
          const doorPx = normalizedToPixel(preset.doorPosition, width, height);
          ctx.beginPath();
          ctx.arc(doorPx.x, doorPx.y, 4.5, 0, Math.PI * 2);
          ctx.fillStyle = '#FFFFFF';
          ctx.fill();
          ctx.lineWidth = 1 / zoomViewport.scale;
          ctx.strokeStyle = '#6B7780';
          ctx.stroke();
        }

        if (isZoomTarget && microZones.length > 1) {
          for (const bay of microZones) {
            const bayPx = normalizedToPixel(
              { x: bay.posX, y: bay.posY },
              width,
              height
            );
            const isBaySelected = bay.bayId === selectedBayId;
            ctx.save();
            ctx.beginPath();
            ctx.arc(bayPx.x, bayPx.y, isBaySelected ? 34 : 26, 0, Math.PI * 2);
            ctx.setLineDash([4, 3]);
            ctx.lineWidth = (isBaySelected ? 2 : 1) / zoomViewport.scale;
            ctx.strokeStyle = isBaySelected ? '#2F5D7C' : '#B8C0C7';
            ctx.stroke();
            ctx.restore();
          }
        }

        ctx.restore();

        const centroidNorm = computePolygonCentroid(polygon);
        const anchorScreen = normToScreen(centroidNorm);
        const screenPolygon = polygon.map(normToScreen);
        const areaM2 =
          preset?.areaM2 ??
          Math.round(Math.abs(computePolygonSignedArea(polygon)) * 4347.2);

        const codeLabel = preset?.code ?? room.code;
        const shortCode = codeLabel.replace(/^TQB_/, 'P.');
        const offlineText = locale === 'en' ? 'Offline' : 'Mất tín hiệu';
        const isNoSensorBlindspot =
          (roomReliability?.state === 'BLINDSPOT' &&
            roomReliability?.subKind !== 'BLINDSPOT_OFFLINE') ||
          (!roomIsOffline && roomDevices.length === 0 && primaryValue === null);
        const metricLabel = hasOnlineTelemetry
          ? formatLayerMetricValue(primaryValue, layer)
          : isNoSensorBlindspot
            ? '--'
            : offlineText;
        const statusPrefix =
          metricStatus.level !== 'NO_DATA' && metricStatus.level !== 'NORMAL'
            ? `${metricStatus.symbol} `
            : '';
        const stalePrefix =
          roomIsStale && (showReliabilityLayer || !isSyntheticRoom) ? '⌛ ' : '';
        const playbackPrefix =
          playbackState?.propagationRole === 'ORIGIN'
            ? '★#1 '
            : playbackState?.propagationRole === 'SPREAD' && playbackState.rank
              ? `#${playbackState.rank} `
              : '';
        const deltaSuffix = oneHourDelta?.hasBaseline
          ? ` ${oneHourDelta.text}`
          : '';
        const compactText = isSyntheticRoom
          ? `${playbackPrefix}${stalePrefix}${statusPrefix}${shortCode} · ${metricLabel}${deltaSuffix} (MP)`
          : `${playbackPrefix}${stalePrefix}${statusPrefix}${shortCode} · ${metricLabel}${deltaSuffix}`;

        const values = idwSamples.map((s) => s.value);
        const minVal = values.length > 1 ? Math.min(...values) : null;
        const maxVal = values.length > 1 ? Math.max(...values) : null;
        const spreadText =
          minVal !== null &&
          maxVal !== null &&
          Math.abs(maxVal - minVal) >= 0.3
            ? `${minVal.toFixed(1)}–${maxVal.toFixed(1)}`
            : `${areaM2.toFixed(0)} m²`;

        let techWarningText: string | null = null;
        if (showTechOverlay && (lodConfig.showTechWarning || isSelected)) {
          const blindspot = computeRoomBlindspotRatio(polygon, idwSamples);
          if (blindspot.isUnderCovered) {
            techWarningText = `Vùng mù ${Math.round(blindspot.blindspotRatio * 100)}%`;
          } else if (
            layer === 'temperature' &&
            minVal !== null &&
            maxVal !== null &&
            maxVal - minVal >= 2.2
          ) {
            techWarningText = `ΔT ${(maxVal - minVal).toFixed(1)}°C`;
          }
        }

        const titleLine = isSyntheticRoom
          ? `${playbackPrefix}${codeLabel} · Mô phỏng`
          : `${playbackPrefix}${codeLabel}`;
        const baseSubLine = oneHourDelta
          ? `${stalePrefix}${statusPrefix}${metricLabel} (${oneHourDelta.text})`
          : zoomViewport.scale >= ZOOM_CONFIG.overviewMaxScale && spreadText
            ? `${stalePrefix}${statusPrefix}${metricLabel} · ${spreadText}`
            : `${stalePrefix}${statusPrefix}${metricLabel}`;
        const subLine = playbackState?.propagationLabelVi
          ? `${baseSubLine} · ${playbackState.propagationLabelVi}`
          : baseSubLine;

        let effectiveStyle: RoomLabelStyle = lodConfig.roomLabel;
        if (zoomedRoomId) {
          effectiveStyle = isZoomTarget
            ? labelDensity === 'clean'
              ? 'pill'
              : 'rich'
            : 'code';
        } else if (isSelected && effectiveStyle === 'code') {
          effectiveStyle = 'pill';
        }

        const shouldPlaceInPass =
          isZoomTarget ||
          isSelected ||
          hasAlert ||
          playbackState?.propagationRole === 'ORIGIN' ||
          playbackState?.propagationRole === 'SPREAD' ||
          areaM2 >= lodConfig.hideSmallRoomsUnderM2;

        const priority = computeRoomLabelPriority({
          isZoomTarget,
          alertSeverity:
            playbackState?.propagationRole === 'ORIGIN'
              ? 'CRITICAL'
              : alertSeverity,
          hasAlert:
            hasAlert ||
            playbackState?.propagationRole === 'ORIGIN' ||
            playbackState?.propagationRole === 'SPREAD',
          isSelected,
          areaM2,
        });

        preparedLabels.push({
          roomId: room.id,
          anchorScreen,
          screenPolygon,
          areaM2,
          isSelected,
          isZoomTarget,
          hasAlert,
          alertCount: openAlertCount,
          alertSeverity,
          hasOnlineTelemetry,
          isDimmed,
          style: effectiveStyle,
          shouldPlaceInPass,
          shortCode,
          compactText,
          titleLine,
          subLine,
          techWarningText,
          priority,
        });
      }

      for (const pbOutline of playbackRoomOutlines) {
        const isOrigin = pbOutline.role === 'ORIGIN';
        ctx.save();
        ctx.beginPath();
        pbOutline.pixelVertices.forEach((p, vIdx) => {
          if (vIdx === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        });
        ctx.closePath();
        ctx.lineWidth = (isOrigin ? 5.5 : 3.5) / Math.sqrt(zoomViewport.scale);
        ctx.strokeStyle = isOrigin
          ? 'rgba(244, 63, 94, 0.5)'
          : 'rgba(245, 158, 11, 0.35)';
        ctx.stroke();

        ctx.setLineDash(isOrigin ? [] : [5, 3]);
        ctx.lineWidth = (isOrigin ? 2.6 : 2.0) / Math.sqrt(zoomViewport.scale);
        ctx.strokeStyle = isOrigin ? '#E11D48' : '#D97706';
        ctx.stroke();
        ctx.restore();
      }

      for (const alertOutline of alertingRoomOutlines) {
        const isSevere =
          alertOutline.severity === 'CRITICAL' ||
          alertOutline.severity === 'HIGH' ||
          !alertOutline.severity;
        const mainColor = isSevere ? '#EF4444' : '#F59E0B';
        const haloColor = isSevere
          ? 'rgba(239, 68, 68, 0.36)'
          : 'rgba(245, 158, 11, 0.32)';

        ctx.save();
        ctx.beginPath();
        alertOutline.pixelVertices.forEach((p, vIdx) => {
          if (vIdx === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        });
        ctx.closePath();

        ctx.lineWidth = 7.0 / Math.sqrt(zoomViewport.scale);
        ctx.strokeStyle = haloColor;
        ctx.stroke();

        ctx.lineWidth = 2.6 / Math.sqrt(zoomViewport.scale);
        ctx.strokeStyle = mainColor;
        ctx.stroke();

        ctx.lineWidth = 1.0 / Math.sqrt(zoomViewport.scale);
        ctx.strokeStyle = '#FEE2E2';
        ctx.stroke();
        ctx.restore();
      }

      ctx.restore();

      const obstacles: Obstacle[] = [];

      if (lodConfig.showSensors) {
        for (const cluster of deviceClusters) {
          const px = cluster.centroidScreen;
          if (px.x < -20 || px.x > width + 20 || px.y < -20 || px.y > height + 20)
            continue;
          if (cluster.isCluster) {
            obstacles.push({
              x: px.x,
              y: px.y,
              r: Math.max(16, Math.round(lodConfig.nodeVisualSizePx * 0.5) + 6),
            });
          } else {
            const dev = cluster.devices[0];
            const isInZoomedRoom =
              zoomViewport.isZoomed && dev.roomId === zoomedRoomId;
            const isPin = zoomedRoomId
              ? isInZoomedRoom
              : lodConfig.sensorStyle === 'pin';
            obstacles.push({
              x: px.x,
              y: isPin ? px.y + 6 : px.y,
              r: isPin
                ? Math.max(18, Math.round(lodConfig.nodeVisualSizePx * 0.5) + 8)
                : Math.round(lodConfig.nodeVisualSizePx * 0.5) + 4,
            });
          }
        }
      }

      if (lodConfig.bayStyle !== 'hidden') {
        for (const { bay } of visibleAnonymousBays) {
          const px = normToScreen({ x: bay.posX, y: bay.posY });
          if (px.x < 0 || px.x > width || px.y < 0 || px.y > height) continue;
          const isPill =
            lodConfig.bayStyle === 'pill' || bay.bayId === selectedBayId;
          obstacles.push({
            x: px.x,
            y: px.y,
            r: isPill ? 24 : 9,
          });
        }
      }

      for (const lm of floorLandmarks) {
        const px = normToScreen(lm.position);
        if (px.x < 0 || px.x > width || px.y < 0 || px.y > height) continue;
        obstacles.push({
          x: px.x,
          y: px.y,
          r: lodConfig.showLandmarkText ? 22 : 12,
        });
      }

      const labelFontPx = lodConfig.fontSizePx;
      const richTitleFontPx = Math.min(14, Number((labelFontPx + 1.5).toFixed(1)));
      const warnFontPx = Math.max(10, Number((labelFontPx - 0.5).toFixed(1)));

      const measureRoomLabelBox = (
        item: PreparedRoomLabel,
        style: RoomLabelStyle
      ): { width: number; height: number } => {
        if (style === 'code') {
          ctx.font = `700 ${labelFontPx}px JetBrains Mono, monospace`;
          return {
            width: Math.ceil(
              (ctx.measureText?.(item.shortCode)?.width ??
                item.shortCode.length * (labelFontPx * 0.62)) + 8
            ),
            height: Math.max(16, Math.round(labelFontPx * 1.45)),
          };
        }
        if (style === 'pill') {
          ctx.font = `700 ${labelFontPx}px JetBrains Mono, monospace`;
          return {
            width: Math.max(
              54,
              Math.ceil(
                (ctx.measureText?.(item.compactText)?.width ??
                  item.compactText.length * (labelFontPx * 0.62)) + 14
              )
            ),
            height: Math.max(20, Math.round(labelFontPx * 1.8)),
          };
        }
        ctx.font = `bold ${richTitleFontPx}px Inter, system-ui, sans-serif`;
        const titleW =
          ctx.measureText?.(item.titleLine)?.width ??
          item.titleLine.length * (richTitleFontPx * 0.58);
        ctx.font = `600 ${labelFontPx}px JetBrains Mono, monospace`;
        const subW =
          ctx.measureText?.(item.subLine)?.width ??
          item.subLine.length * (labelFontPx * 0.62);
        let warnW = 0;
        if (item.techWarningText) {
          ctx.font = `bold ${warnFontPx}px Inter, system-ui, sans-serif`;
          warnW =
            ctx.measureText?.(item.techWarningText)?.width ??
            item.techWarningText.length * (warnFontPx * 0.58);
        }
        return {
          width: Math.ceil(Math.max(titleW, subW, warnW) + 18),
          height: item.techWarningText
            ? Math.max(48, Math.round(labelFontPx * 4.2))
            : Math.max(36, Math.round(labelFontPx * 3.2)),
        };
      };

      const drawRoomLabelAt = (
        item: PreparedRoomLabel,
        style: RoomLabelStyle,
        cx: number,
        cy: number,
        boxW: number,
        boxH: number,
        isHoverCard = false
      ) => {
        ctx.save();
        if (item.isDimmed && !isHoverCard) {
          ctx.globalAlpha = 0.35;
        }
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        if (style === 'code') {
          ctx.font = `500 ${labelFontPx}px Inter, system-ui, sans-serif`;
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.90)';
          ctx.lineWidth = 2.6;
          ctx.lineJoin = 'round';
          ctx.strokeText?.(item.shortCode, cx, cy);
          ctx.fillStyle = item.hasAlert
            ? '#B53D3D'
            : item.isSelected
              ? '#2F5D7C'
              : '#1F2933';
          ctx.fillText(item.shortCode, cx, cy);
          ctx.restore();
          return;
        }

        if (style === 'pill') {
          if (isHoverCard || item.isSelected || item.hasAlert) {
            ctx.fillStyle = item.hasAlert ? '#FDF3F3' : '#FFFFFF';
            ctx.strokeStyle = item.hasAlert ? '#B53D3D' : '#2F5D7C';
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.roundRect?.(cx - boxW / 2, cy - boxH / 2, boxW, boxH, 4);
            ctx.fill();
            ctx.stroke();
          } else {
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
            ctx.lineWidth = 2.6;
            ctx.lineJoin = 'round';
            ctx.font = `500 ${labelFontPx}px Inter, system-ui, sans-serif`;
            ctx.strokeText?.(item.compactText, cx, cy);
          }

          ctx.font = `500 ${labelFontPx}px Inter, system-ui, sans-serif`;
          ctx.fillStyle = item.hasAlert ? '#B53D3D' : '#1F2933';
          ctx.fillText(item.compactText, cx, cy);
          ctx.restore();
          return;
        }

        if (isHoverCard) {
          ctx.shadowColor = 'rgba(31, 41, 51, 0.14)';
          ctx.shadowBlur = 10;
        }
        ctx.fillStyle = item.hasAlert ? '#FDF3F3' : '#FFFFFF';
        ctx.strokeStyle = item.hasAlert
          ? '#B53D3D'
          : isHoverCard || item.isSelected || item.isZoomTarget
            ? '#2F5D7C'
            : item.techWarningText
              ? '#A66E1B'
              : '#C9D0D6';
        ctx.lineWidth =
          item.hasAlert || isHoverCard || item.isSelected || item.isZoomTarget
            ? 1.5
            : 1;
        ctx.beginPath();
        ctx.roundRect?.(cx - boxW / 2, cy - boxH / 2, boxW, boxH, 4);
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.stroke();

        ctx.font = `600 ${richTitleFontPx}px Inter, system-ui, sans-serif`;
        ctx.fillStyle = '#1F2933';
        ctx.fillText(
          item.titleLine,
          cx,
          cy - (item.techWarningText ? 13 : 7)
        );

        ctx.font = `500 ${labelFontPx}px Inter, system-ui, sans-serif`;
        ctx.fillStyle = item.hasAlert
          ? '#B53D3D'
          : item.hasOnlineTelemetry
            ? '#2F5D7C'
            : '#5B6770';
        ctx.fillText(
          item.subLine,
          cx,
          cy + (item.techWarningText ? 1 : 8)
        );

        if (item.techWarningText) {
          ctx.font = `600 ${warnFontPx}px Inter, system-ui, sans-serif`;
          ctx.fillStyle = '#A66E1B';
          ctx.fillText(item.techWarningText, cx, cy + 15);
        }
        ctx.restore();
      };

      const activeCandidates = preparedLabels.filter(
        (item) => item.shouldPlaceInPass
      );
      const labelRequests: LabelRequest[] = activeCandidates.map((item) => {
        const dims = measureRoomLabelBox(item, item.style);
        const fallbackTiers: LabelStyleTier[] = [];
        if (item.style === 'rich') {
          const pillDims = measureRoomLabelBox(item, 'pill');
          const codeDims = measureRoomLabelBox(item, 'code');
          fallbackTiers.push(
            { style: 'pill', ...pillDims },
            { style: 'code', ...codeDims }
          );
        } else if (item.style === 'pill') {
          const codeDims = measureRoomLabelBox(item, 'code');
          fallbackTiers.push({ style: 'code', ...codeDims });
        }
        return {
          id: item.roomId,
          anchor: item.anchorScreen,
          width: dims.width,
          height: dims.height,
          polygon: item.screenPolygon,
          priority: item.priority,
          style: item.style,
          fallbackTiers,
        };
      });

      const placements = computeLabelPlacements(labelRequests, obstacles, {
        width,
        height,
      });

      const computedBadges: Array<{
        roomId: string;
        code: string;
        count: number;
        severity: AlertSeverity | undefined;
        x: number;
        y: number;
      }> = [];

      const renderOrderIndices = activeCandidates
        .map((_, idx) => idx)
        .sort((a, b) => {
          const ha = activeCandidates[a].hasAlert ? 1 : 0;
          const hb = activeCandidates[b].hasAlert ? 1 : 0;
          return ha - hb;
        });

      for (const i of renderOrderIndices) {
        const item = activeCandidates[i];
        const placement = placements[i];
        const req = labelRequests[i];
        const actualStyle = placement?.placedStyle ?? item.style;
        const actualWidth = placement?.width ?? req.width;
        const actualHeight = placement?.height ?? req.height;

        if (item.hasAlert && item.alertCount > 0) {
          const bx = placement?.visible
            ? placement.x + actualWidth * 0.5
            : item.anchorScreen.x + 18;
          const by = placement?.visible
            ? placement.y - actualHeight * 0.5
            : item.anchorScreen.y - 14;
          computedBadges.push({
            roomId: item.roomId,
            code: item.shortCode,
            count: item.alertCount,
            severity: item.alertSeverity,
            x: Math.max(22, Math.min(width - 22, bx)),
            y: Math.max(22, Math.min(height - 22, by)),
          });
        }

        if (!placement || !placement.visible) continue;
        drawRoomLabelAt(
          item,
          actualStyle,
          placement.x,
          placement.y,
          actualWidth,
          actualHeight,
          false
        );
      }

      setRoomBadgeAnchors((prev) => {
        if (
          prev.length === computedBadges.length &&
          prev.every(
            (p, idx) =>
              p.roomId === computedBadges[idx].roomId &&
              p.count === computedBadges[idx].count &&
              p.severity === computedBadges[idx].severity &&
              p.code === computedBadges[idx].code &&
              Math.abs(p.x - computedBadges[idx].x) < 1 &&
              Math.abs(p.y - computedBadges[idx].y) < 1
          )
        ) {
          return prev;
        }
        return computedBadges;
      });

      ctx.restore();

      if (isTransitioning) {
        rafId = window.requestAnimationFrame(render);
      }
    };

    rafId = window.requestAnimationFrame(render);

    return () => {
      isCancelled = true;
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [
    canvasSize,
    enrichedRooms,
    devices,
    deviceClusters,
    nowMs,
    visibleAnonymousBays,
    floorLandmarks,
    roomTelemetryMap,
    deviceTelemetryMap,
    layer,
    selectedRoomId,
    zoomedRoomId,
    selectedBayId,
    labelDensity,
    lodConfig,
    showBlindspots,
    showReliabilityLayer,
    roomReliabilityMap,
    showTechOverlay,
    zoomViewport,
    highlightedZoneIds,
    firingRoomSet,
    roomAlertCounts,
    roomAlertSeverities,
    activeStatusFilter,
    roomMatchesFilterMap,
    onlyExceedingThreshold,
    roomDeltaMap,
    playbackRoomStateMap,
    furnitureEditMode,
    locale,
  ]);

  useEffect(() => {
    return () => {
      if (hoverRafRef.current !== null) {
        window.cancelAnimationFrame(hoverRafRef.current);
        hoverRafRef.current = null;
      }
    };
  }, []);

  const handleCanvasMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = dynamicCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const screenPt: Point2D = {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };

    const rawPx: Point2D = {
      x: (screenPt.x - zoomViewport.tx) / zoomViewport.scale,
      y: (screenPt.y - zoomViewport.ty) / zoomViewport.scale,
    };
    const normPt = pixelToNormalized(
      rawPx,
      canvasSize.width,
      canvasSize.height
    );

    let nextFurnId: string | null = null;
    if (showFurnitureLayer && !furnitureEditMode && visibleFurnitureItems.length > 0) {
      const hitFurniture = findTopmostFurnitureAtPoint(
        normPt,
        visibleFurnitureItems,
        0.08
      );
      nextFurnId = hitFurniture?.id ?? null;
      if (nextFurnId !== hoveredFurnitureId) {
        setHoveredFurnitureId(nextFurnId);
      }
    } else if (hoveredFurnitureId !== null) {
      setHoveredFurnitureId(null);
    }

    let foundRoom: RoomResponse | null = null;
    for (const { room, polygon } of enrichedRooms) {
      if (isPointInPolygon(normPt, polygon)) {
        foundRoom = room;
        break;
      }
    }
    const foundRoomId = foundRoom?.id ?? null;
    if (foundRoomId !== hoveredRoomId) {
      setHoveredRoomId(foundRoomId);
      onHoverRoomChange?.(foundRoom);
    }

    const needsCursorTooltip = Boolean(
      (nextFurnId !== null && showFurnitureLayer && !furnitureEditMode) ||
        (foundRoomId !== null && !furnitureEditMode && zoomViewport.scale < 1.6)
    );

    if (!needsCursorTooltip) {
      pendingHoverCursorRef.current = null;
      if (hoverRafRef.current !== null) {
        window.cancelAnimationFrame(hoverRafRef.current);
        hoverRafRef.current = null;
      }
      if (lastCommittedHoverPxRef.current !== null) {
        lastCommittedHoverPxRef.current = null;
        setHoverCursorPx(null);
      }
      return;
    }

    const prevCommitted = lastCommittedHoverPxRef.current;
    if (!prevCommitted) {
      lastCommittedHoverPxRef.current = screenPt;
      setHoverCursorPx(screenPt);
      return;
    }

    if (
      Math.abs(screenPt.x - prevCommitted.x) +
        Math.abs(screenPt.y - prevCommitted.y) <
      8
    ) {
      return;
    }

    pendingHoverCursorRef.current = screenPt;
    if (hoverRafRef.current === null) {
      hoverRafRef.current = window.requestAnimationFrame(() => {
        hoverRafRef.current = null;
        const nextPt = pendingHoverCursorRef.current;
        if (nextPt) {
          lastCommittedHoverPxRef.current = nextPt;
          setHoverCursorPx(nextPt);
        }
      });
    }
  };

  const handleCanvasMouseLeave = () => {
    pendingHoverCursorRef.current = null;
    if (hoverRafRef.current !== null) {
      window.cancelAnimationFrame(hoverRafRef.current);
      hoverRafRef.current = null;
    }
    if (lastCommittedHoverPxRef.current !== null || hoverCursorPx !== null) {
      lastCommittedHoverPxRef.current = null;
      setHoverCursorPx(null);
    }
    if (hoveredFurnitureId !== null) {
      setHoveredFurnitureId(null);
    }
    if (hoveredRoomId !== null) {
      setHoveredRoomId(null);
      onHoverRoomChange?.(null);
    }
  };

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (dragMovedDistRef.current > 6) {
      dragMovedDistRef.current = 0;
      return;
    }
    if (e.detail >= 2) {
      return;
    }
    const canvas = dynamicCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const rawClickPx: Point2D = {
      x: (e.clientX - rect.left - zoomViewport.tx) / zoomViewport.scale,
      y: (e.clientY - rect.top - zoomViewport.ty) / zoomViewport.scale,
    };
    const normPt = pixelToNormalized(
      rawClickPx,
      canvasSize.width,
      canvasSize.height
    );

    for (const { room, polygon } of enrichedRooms) {
      if (isPointInPolygon(normPt, polygon)) {
        lastClickedRoomRef.current = { room, ts: Date.now() };
        onSelectRoom(room);
        return;
      }
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    dragMovedDistRef.current = 0;
    const pointerId = e.pointerId ?? 1;
    try {
      e.currentTarget.setPointerCapture?.(pointerId);
    } catch {

    }
    activePointersRef.current.set(pointerId, {
      x: e.clientX,
      y: e.clientY,
    });
    if (activePointersRef.current.size === 2) {
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      pinchStartRef.current = {
        dist,
        scale: latestViewportRef.current.scale,
      };
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pointerId = e.pointerId ?? 1;
    const prev = activePointersRef.current.get(pointerId);
    if (!prev) return;
    activePointersRef.current.set(pointerId, {
      x: e.clientX,
      y: e.clientY,
    });

    const current = latestViewportRef.current;

    if (activePointersRef.current.size === 2 && pinchStartRef.current) {
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const nextScale = computePinchScale(
        pinchStartRef.current.scale,
        pinchStartRef.current.dist,
        dist,
        ZOOM_CONFIG.maxScale
      );
      const rect = e.currentTarget.getBoundingClientRect();
      const midPx: Point2D = {
        x: (pts[0].x + pts[1].x) * 0.5 - rect.left,
        y: (pts[0].y + pts[1].y) * 0.5 - rect.top,
      };
      commitViewport(
        zoomViewportAtPoint(
          current,
          nextScale,
          midPx,
          canvasSize.width,
          canvasSize.height,
          ZOOM_CONFIG.maxScale
        )
      );
    } else if (
      activePointersRef.current.size === 1 &&
      current.scale > 1.01
    ) {
      const dx = e.clientX - prev.x;
      const dy = e.clientY - prev.y;
      dragMovedDistRef.current += Math.hypot(dx, dy);
      if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
        commitViewport(
          clampViewportTransform(
            current.scale,
            current.tx + dx,
            current.ty + dy,
            canvasSize.width,
            canvasSize.height,
            ZOOM_CONFIG.maxScale
          )
        );
      }
    }
  };

  const handlePointerUpOrCancel = (
    e: React.PointerEvent<HTMLCanvasElement>
  ) => {
    const pointerId = e.pointerId ?? 1;
    activePointersRef.current.delete(pointerId);
    try {
      e.currentTarget.releasePointerCapture?.(pointerId);
    } catch {

    }
    if (activePointersRef.current.size < 2) {
      pinchStartRef.current = null;
    }
  };

  const handleCanvasDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const recent = lastClickedRoomRef.current;
    if (recent && Date.now() - recent.ts < 450) {
      lastClickedRoomRef.current = null;
      onSelectRoom(recent.room);
      setZoomedRoomId(
        zoomedRoomId === recent.room.id ? null : recent.room.id
      );
      return;
    }

    const canvas = dynamicCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const rawClickPx: Point2D = {
      x: (e.clientX - rect.left - zoomViewport.tx) / zoomViewport.scale,
      y: (e.clientY - rect.top - zoomViewport.ty) / zoomViewport.scale,
    };
    const normPt = pixelToNormalized(
      rawClickPx,
      canvasSize.width,
      canvasSize.height
    );

    for (const { room, polygon } of enrichedRooms) {
      if (isPointInPolygon(normPt, polygon)) {
        onSelectRoom(room);
        setZoomedRoomId(zoomedRoomId === room.id ? null : room.id);
        return;
      }
    }
  };

  const handleZoomByStep = (delta: number) => {
    const current = latestViewportRef.current;
    const nextScale = Number(
      Math.max(
        ZOOM_CONFIG.minScale,
        Math.min(ZOOM_CONFIG.maxScale, current.scale + delta)
      ).toFixed(3)
    );
    const nextVp = zoomViewportAtPoint(
      current,
      nextScale,
      { x: canvasSize.width * 0.5, y: canvasSize.height * 0.5 },
      canvasSize.width,
      canvasSize.height,
      ZOOM_CONFIG.maxScale
    );
    if (nextVp.scale <= 1.001 && zoomedRoomId) {
      setZoomedRoomId(null);
    }
    commitViewport(nextVp);
  };

  const handleResetView = () => {
    prevZoomedRoomIdRef.current = null;
    userManipulatedViewportRef.current = false;
    setZoomedRoomId(null);
    commitViewport(fitFloorToViewport(), { userInitiated: false });
  };

  const handleFitRoomOrFloor = () => {
    if (selectedRoomId && zoomedRoomId !== selectedRoomId) {
      userManipulatedViewportRef.current = false;
      setZoomedRoomId(selectedRoomId);
    } else {
      handleResetView();
    }
  };

  const landmarkCode = (kind: TqbLandmark['kind']) => {
    switch (kind) {
      case 'ELEVATOR':
        return 'TM';
      case 'STAIRS':
        return 'TH';
      case 'WC':
        return 'WC';
      case 'ENTRANCE':
        return 'CỬA';
      default:
        return 'MỐC';
    }
  };

  const selectedRoomObj = selectedRoomId
    ? roomById.get(selectedRoomId) ?? null
    : null;

  const alertingScreenOutlines = useMemo(() => {
    return enrichedRooms
      .filter(
        (er) =>
          (roomAlertCounts?.[er.room.id] ?? 0) > 0 ||
          firingRoomSet.has(er.room.id)
      )
      .map((er) => {
        const sev = roomAlertSeverities?.[er.room.id];
        const isSevere = sev === 'CRITICAL' || sev === 'HIGH' || !sev;
        const points = er.polygon
          .map((pt) => {
            const sp = toScreenPx(pt);
            return `${sp.x.toFixed(1)},${sp.y.toFixed(1)}`;
          })
          .join(' ');
        return {
          roomId: er.room.id,
          points,
          isSevere,
        };
      });
  }, [
    enrichedRooms,
    roomAlertCounts,
    firingRoomSet,
    roomAlertSeverities,
    toScreenPx,
  ]);

  const hoveredBayTooltipData = useMemo(() => {
    if (!hoveredBayId) return null;
    const found = visibleAnonymousBays.find((b) => b.bay.bayId === hoveredBayId);
    if (!found) return null;
    const px = toScreenPx({ x: found.bay.posX, y: found.bay.posY });
    const pos = computePopoverPlacement(
      px,
      { width: 224, height: 152 },
      canvasSize,
      {
        margin: FLOORPLAN_INTERACTION_CONFIG.viewportMarginPx,
        gap: 18,
        preferredPlacement: 'top',
      }
    );
    return { bay: found.bay, ...pos };
  }, [hoveredBayId, visibleAnonymousBays, toScreenPx, canvasSize]);

  const hoveredDeviceTooltipData = useMemo(() => {
    const targetCluster = deviceClusters.find((cluster) => {
      if (cluster.isCluster) return false;
      const d = cluster.devices[0];
      return (
        d.id === hoveredDeviceId ||
        (focusedDeviceId &&
          (d.id === focusedDeviceId || d.hardwareId === focusedDeviceId))
      );
    });
    if (!targetCluster) return null;
    const device = targetCluster.devices[0];
    const room = device.roomId ? roomById.get(device.roomId) : undefined;
    const roomDeviceCount = device.roomId
      ? devices.filter((d) => d.roomId === device.roomId).length
      : 1;
    const devTel = resolveDeviceTelemetry(
      device,
      deviceTelemetryMap,
      roomTelemetryMap,
      roomDeviceCount
    );
    const isFocusedDevice = Boolean(
      focusedDeviceId &&
        (device.id === focusedDeviceId ||
          device.hardwareId === focusedDeviceId)
    );
    const pos = computePopoverPlacement(
      targetCluster.centroidScreen,
      { width: 256, height: 248 },
      canvasSize,
      {
        margin: FLOORPLAN_INTERACTION_CONFIG.viewportMarginPx,
        gap: 16,
        preferredPlacement: 'top',
      }
    );
    return {
      device,
      room,
      devTel,
      isFocusedDevice,
      ...pos,
    };
  }, [
    deviceClusters,
    hoveredDeviceId,
    focusedDeviceId,
    roomById,
    devices,
    deviceTelemetryMap,
    roomTelemetryMap,
    canvasSize,
  ]);

  const hoveredFurnitureTooltipData = useMemo(() => {
    if (
      !hoveredFurnitureId ||
      !showFurnitureLayer ||
      furnitureEditMode ||
      hoveredDeviceId ||
      hoveredBayId
    ) {
      return null;
    }
    const item = visibleFurnitureItems.find((it) => it.id === hoveredFurnitureId);
    if (!item) return null;
    const entry = resolveFurnitureCatalogEntry(item.typeId, furnitureCatalog);
    const cornersScreen = getFurnitureObbCornersNorm(item).map(toScreenPx);
    const anchorPx = hoverCursorPx ?? toScreenPx({ x: item.x, y: item.y });
    const pos = computePopoverPlacement(
      anchorPx,
      { width: 204, height: 68 },
      canvasSize,
      {
        margin: FLOORPLAN_INTERACTION_CONFIG.viewportMarginPx,
        gap: 14,
        preferredPlacement: 'top',
      }
    );
    return {
      item,
      entry,
      cornersPoints: cornersScreen
        .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
        .join(' '),
      ...pos,
    };
  }, [
    hoveredFurnitureId,
    showFurnitureLayer,
    furnitureEditMode,
    hoveredDeviceId,
    hoveredBayId,
    visibleFurnitureItems,
    furnitureCatalog,
    toScreenPx,
    hoverCursorPx,
    canvasSize,
  ]);

  const hoveredRoomTooltipData = useMemo(() => {
    if (
      !hoveredRoomId ||
      zoomViewport.scale >= 1.6 ||
      furnitureEditMode ||
      hoveredDeviceId ||
      hoveredBayId ||
      hoveredFurnitureId ||
      !hoverCursorPx
    ) {
      return null;
    }
    const found = enrichedRooms.find((er) => er.room.id === hoveredRoomId);
    if (!found) return null;
    const { room, preset } = found;
    const tel = roomTelemetryMap[room.id];
    const value = extractLayerMetricValue(tel, layer);
    const effectiveRoomType = preset?.roomType ?? room.type ?? 'STUDY_ROOM';
    const status = getMetricStatusSymbol(
      layer,
      value,
      effectiveRoomType,
      room.thresholds
    );
    const openAlerts =
      roomAlertCounts?.[room.id] ?? (firingRoomSet.has(room.id) ? 1 : 0);
    const reliability = roomReliabilityMap?.[room.id];
    const isSyntheticRoom =
      room.id.startsWith('PRESET_') || Boolean(tel?.isSynthetic);
    const isOffline =
      reliability?.subKind === 'BLINDSPOT_OFFLINE' ||
      (() => {
        const roomDevs = devices.filter((d) => d.roomId === room.id);
        return (
          roomDevs.length > 0 &&
          roomDevs.every((d) => !d.online && d.connectionState !== 'ONLINE')
        );
      })();
    const isStale = Boolean(
      tel?.stale === true ||
        (reliability
          ? reliability.isStale || reliability.state === 'STALE'
          : isTelemetryStale(
              tel?.timestamp,
              nowMs ?? Date.now(),
              isSyntheticRoom
            ))
    );
    const pos = computePopoverPlacement(
      hoverCursorPx,
      { width: 220, height: isStale || isOffline || tel?.timestamp ? 84 : 66 },
      canvasSize,
      {
        margin: FLOORPLAN_INTERACTION_CONFIG.viewportMarginPx,
        gap: 16,
        preferredPlacement: 'top',
      }
    );
    return {
      room,
      preset,
      value,
      status,
      openAlerts,
      isStale,
      isOffline,
      timestamp: tel?.timestamp ?? null,
      relativeTimeText: reliability?.relativeTimeText ?? null,
      ...pos,
    };
  }, [
    hoveredRoomId,
    zoomViewport.scale,
    furnitureEditMode,
    hoveredDeviceId,
    hoveredBayId,
    hoveredFurnitureId,
    hoverCursorPx,
    enrichedRooms,
    roomTelemetryMap,
    roomReliabilityMap,
    devices,
    layer,
    roomAlertCounts,
    firingRoomSet,
    canvasSize,
    nowMs,
  ]);

  return (
    <div
      ref={containerRef}
      data-testid="floorplan-canvas-wrapper"
      data-scale={zoomViewport.scale}
      data-tx={zoomViewport.tx}
      data-ty={zoomViewport.ty}
      data-canvas-width={canvasSize.width}
      data-canvas-height={canvasSize.height}
      data-status-filter={activeStatusFilter}
      data-only-exceeding={onlyExceedingThreshold ? 'true' : 'false'}
      data-reliability-layer={showReliabilityLayer ? 'true' : 'false'}
      data-furniture-layer={showFurnitureLayer ? 'true' : 'false'}
      data-furniture-edit={furnitureEditMode ? 'true' : 'false'}
      data-label-density={labelDensity}
      data-anim-cache-size={animValuesRef.current.size}
      data-cad-cache-size={cadImagesRef.current.size}
      className="relative flex w-full items-center justify-center overflow-hidden rounded-surface border border-border-base bg-[#FFFFFF]"
    >
      <div
        onMouseLeave={handleCanvasMouseLeave}
        className="relative overflow-hidden"
        style={{ width: canvasSize.width, height: canvasSize.height }}
      >

        {toolbarExpanded ? (
          <div
            data-testid="canvas-toolbar"
            data-compact-toolbar={canvasSize.width < 780 ? 'true' : 'false'}
            className="pointer-events-none absolute inset-x-2.5 top-2.5 z-20 flex flex-nowrap items-center justify-between gap-1.5"
          >
            <div className="pointer-events-auto flex shrink-0 flex-nowrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowCadUnderlay((v) => !v)}
                aria-pressed={showCadUnderlay}
                className={`h-8 shrink-0 whitespace-nowrap rounded-[4px] border px-2.5 text-caption font-medium transition-colors ${
                  showCadUnderlay
                    ? 'border-primary bg-primary-soft text-primary'
                    : 'border-[#C9D0D6] bg-[#FFFFFF] text-ink-muted hover:bg-page hover:text-ink'
                }`}
                title={fp.controls.cadToggleTitle}
              >
                {fp.controls.cadToggle}
              </button>

              {zoomViewport.isZoomed ? (
                <button
                  type="button"
                  onClick={handleResetView}
                  className="h-8 shrink-0 whitespace-nowrap rounded-[4px] border border-[#C9D0D6] bg-[#FFFFFF] px-2.5 text-caption font-medium text-ink transition-colors hover:bg-page"
                >
                  {fp.controls.fitFloor}
                </button>
              ) : (
                selectedRoomObj && (
                  <button
                    type="button"
                    onClick={handleFitRoomOrFloor}
                    title={`${fp.controls.fitRoom} ${selectedRoomObj.code}`}
                    className="h-8 max-w-[165px] shrink-0 truncate whitespace-nowrap rounded-[4px] border border-primary bg-primary-soft px-2.5 text-caption font-medium text-primary transition-colors hover:bg-primary/15"
                  >
                    {canvasSize.width < 780
                      ? selectedRoomObj.code
                      : `${fp.controls.fitRoom} ${selectedRoomObj.code}`}
                  </button>
                )
              )}
            </div>

            <div className="pointer-events-auto ml-auto flex shrink-0 flex-nowrap items-center gap-1.5">
              <div
                title={`${fp.controls.northLabel} · ${fp.controls.scaleLabel} · ${zoomViewport.scale.toFixed(2)}x`}
                className="hidden h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[4px] border border-[#C9D0D6] bg-[#FFFFFF] px-2 font-mono text-caption text-ink-muted sm:flex"
              >
                {canvasSize.width >= 780 && (
                  <>
                    <span className="font-medium text-ink">{fp.controls.northLabel}</span>
                    <span>·</span>
                    <span>{fp.controls.scaleLabel}</span>
                    <span>·</span>
                  </>
                )}
                <span data-testid="zoom-scale-label" className="text-primary tabular-nums">
                  {zoomViewport.scale.toFixed(2)}x
                </span>
              </div>

              <div
                role="group"
                aria-label={fp.controls.zoomToolbarAriaLabel}
                className="flex shrink-0 flex-nowrap items-center overflow-hidden rounded-[4px] border border-[#C9D0D6] bg-[#FFFFFF] shadow-overlay"
              >
                <button
                  type="button"
                  data-testid="zoom-out-btn"
                  onClick={() => handleZoomByStep(-ZOOM_CONFIG.buttonStep)}
                  disabled={zoomViewport.scale <= ZOOM_CONFIG.minScale + 0.001}
                  aria-label={fp.controls.zoomOut}
                  title={fp.controls.zoomOut}
                  className="flex h-8 w-8 shrink-0 items-center justify-center border-r border-border-base text-ink transition-colors hover:bg-page disabled:opacity-40"
                >
                  <Minus className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  data-testid="zoom-in-btn"
                  onClick={() => handleZoomByStep(ZOOM_CONFIG.buttonStep)}
                  disabled={zoomViewport.scale >= ZOOM_CONFIG.maxScale - 0.001}
                  aria-label={fp.controls.zoomIn}
                  title={fp.controls.zoomIn}
                  className="flex h-8 w-8 shrink-0 items-center justify-center border-r border-border-base text-ink transition-colors hover:bg-page disabled:opacity-40"
                >
                  <Plus className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  data-testid="zoom-fit-btn"
                  onClick={handleFitRoomOrFloor}
                  aria-label={
                    selectedRoomObj
                      ? fp.controls.fitRoom
                      : fp.controls.fitFloor
                  }
                  title={
                    selectedRoomObj
                      ? `${fp.controls.fitRoom} ${selectedRoomObj.code}`
                      : fp.controls.fitFloor
                  }
                  className="flex h-8 w-8 shrink-0 items-center justify-center border-r border-border-base text-ink transition-colors hover:bg-page"
                >
                  <Scan className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  data-testid="zoom-reset-btn"
                  onClick={handleResetView}
                  aria-label={fp.controls.resetView}
                  title={fp.controls.resetView}
                  className="flex h-8 w-8 shrink-0 items-center justify-center border-r border-border-base text-ink transition-colors hover:bg-page"
                >
                  <RotateCcw className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                  <span className="sr-only">Reset</span>
                </button>
                <button
                  type="button"
                  data-testid="fullscreen-toggle-btn"
                  onClick={() => void handleFullscreenToggle()}
                  aria-label={
                    isFullscreen
                      ? fp.controls.fullscreenExit
                      : fp.controls.fullscreenEnter
                  }
                  title={
                    isFullscreen
                      ? fp.controls.fullscreenExit
                      : fp.controls.fullscreenEnter
                  }
                  className={`flex h-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap border-r border-border-base text-caption font-medium text-primary transition-colors hover:bg-page ${
                    canvasSize.width >= 780 ? 'px-2.5' : 'w-8'
                  }`}
                >
                  {isFullscreen ? (
                    <>
                      <Minimize2 className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                      {canvasSize.width >= 780 && (
                        <span>{fp.controls.fullscreenExit}</span>
                      )}
                    </>
                  ) : (
                    <>
                      <Maximize2 className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                      {canvasSize.width >= 780 && (
                        <span>{fp.controls.fullscreenEnter}</span>
                      )}
                    </>
                  )}
                </button>
                <button
                  type="button"
                  data-testid="canvas-toolbar-toggle"
                  aria-expanded={true}
                  aria-label={fp.controls.toolbarCollapse}
                  title={fp.controls.toolbarCollapse}
                  onClick={() => setToolbarExpanded(false)}
                  className="flex h-8 w-8 shrink-0 items-center justify-center text-ink-muted transition-colors hover:bg-page hover:text-ink"
                >
                  <ChevronUp className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div
            data-testid="canvas-toolbar"
            className="pointer-events-auto absolute right-3 top-3 z-20"
          >
            <button
              type="button"
              data-testid="canvas-toolbar-toggle"
              aria-expanded={false}
              aria-label={fp.controls.toolbarExpand}
              title={fp.controls.toolbarExpand}
              onClick={() => setToolbarExpanded(true)}
              className="flex h-8 items-center gap-1.5 rounded-[4px] border border-[#C9D0D6] bg-[#FFFFFF]/95 px-2.5 text-caption font-medium text-ink shadow-overlay backdrop-blur-sm transition-colors hover:bg-page"
            >
              <SlidersHorizontal
                className="h-3.5 w-3.5 text-primary"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>{fp.controls.toolbarLabel}</span>
              <span
                data-testid="zoom-scale-label"
                className="font-mono text-primary tabular-nums"
              >
                {zoomViewport.scale.toFixed(2)}x
              </span>
              <ChevronDown
                className="h-3.5 w-3.5 text-ink-muted"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            </button>
          </div>
        )}

        <canvas
          ref={staticCanvasRef}
          data-testid="static-base-canvas"
          className="block select-none"
          aria-hidden="true"
        />

        <canvas
          ref={dynamicCanvasRef}
          data-testid="dynamic-heatmap-canvas"
          onMouseMove={handleCanvasMouseMove}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUpOrCancel}
          onPointerCancel={handlePointerUpOrCancel}
          onClick={handleCanvasClick}
          onDoubleClick={handleCanvasDoubleClick}
          className="absolute inset-0 z-[2] block cursor-pointer bg-transparent touch-none select-none"
          aria-label="Bản đồ không gian mặt bằng và Heatmap 2D Thư viện Tạ Quang Bửu"
        />

        {showFurnitureLayer && visibleFurnitureItems.length > 0 && (
          <svg
            data-testid="furniture-architectural-layer"
            viewBox={`0 0 ${canvasSize.width} ${canvasSize.height}`}
            width={canvasSize.width}
            height={canvasSize.height}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-[1]"
          >
            {visibleFurnitureItems.map((item) => {
              const entry = resolveFurnitureCatalogEntry(
                item.typeId,
                furnitureCatalog
              );
              const centerScreen = toScreenPx({ x: item.x, y: item.y });
              const sz = furnitureMetersToPixelSize(
                item.widthM,
                item.depthM,
                canvasSize.width,
                canvasSize.height,
                zoomViewport.scale
              );
              const w = Math.max(4, sz.widthPx);
              const h = Math.max(4, sz.heightPx);
              const hw = w * 0.5;
              const hh = h * 0.5;
              const isSelected = selectedFurnitureSet.has(item.id);
              const isInvalid = invalidFurnitureSet.has(item.id);
              const itemStroke = isInvalid
                ? '#EF4444'
                : isSelected
                  ? '#38BDF8'
                  : item.locked
                    ? '#F59E0B'
                    : entry.strokeColor;
              const itemFill = isInvalid
                ? 'rgba(127, 29, 29, 0.72)'
                : entry.fillColor;
              const opacityVal = furnitureEditMode
                ? Math.max(0.75, Math.min(1, furnitureOpacity))
                : Math.max(0, Math.min(1, furnitureOpacity));
              const slotCount = Math.max(
                2,
                Math.min(14, Math.round(item.widthM / 0.45))
              );
              const benchSlots = Math.max(
                2,
                Math.min(8, Math.round(item.widthM / 0.6))
              );

              return (
                <g
                  key={`arch-${item.id}`}
                  data-testid={`furniture-arch-${item.id}`}
                  data-shape={entry.shape}
                  transform={`translate(${centerScreen.x.toFixed(1)}, ${centerScreen.y.toFixed(1)}) rotate(${item.rotationDeg ?? 0})`}
                  opacity={opacityVal}
                >
                  {(entry.shape === 'long_desk' ||
                    entry.shape === 'desk_cluster') && (
                    <>
                      <rect
                        x={-hw}
                        y={-hh}
                        width={w}
                        height={h}
                        rx={Math.min(4, Math.min(w, h) * 0.14)}
                        fill={itemFill}
                        stroke={itemStroke}
                        strokeWidth={isSelected || isInvalid ? 1.8 : 1.2}
                      />
                      {w > 18 && h > 10 && (
                        <>
                          <rect
                            x={-hw + 2.5}
                            y={-hh + 2.5}
                            width={Math.max(2, w - 5)}
                            height={Math.max(2, h - 5)}
                            rx={1.5}
                            fill="none"
                            stroke={itemStroke}
                            strokeOpacity={0.35}
                            strokeWidth={0.8}
                          />
                          <line
                            x1={-hw + 3}
                            y1={0}
                            x2={hw - 3}
                            y2={0}
                            stroke={itemStroke}
                            strokeOpacity={0.32}
                            strokeWidth={0.8}
                            strokeDasharray="3 2"
                          />
                        </>
                      )}
                    </>
                  )}

                  {entry.shape === 'single_chair' && (
                    <>
                      <rect
                        x={-hw}
                        y={-hh}
                        width={w}
                        height={h}
                        rx={Math.min(3.5, Math.min(w, h) * 0.25)}
                        fill={itemFill}
                        stroke={itemStroke}
                        strokeWidth={isSelected || isInvalid ? 1.7 : 1.1}
                      />

                      <rect
                        x={-hw + Math.max(0.8, w * 0.1)}
                        y={-hh}
                        width={Math.max(2, w * 0.8)}
                        height={Math.max(2.2, h * 0.24)}
                        rx={1.2}
                        fill={itemStroke}
                        fillOpacity={0.85}
                      />
                    </>
                  )}

                  {entry.shape === 'long_bench' && (
                    <>
                      <rect
                        x={-hw}
                        y={-hh}
                        width={w}
                        height={h}
                        rx={Math.min(3.5, Math.min(w, h) * 0.2)}
                        fill={itemFill}
                        stroke={itemStroke}
                        strokeWidth={isSelected || isInvalid ? 1.8 : 1.2}
                      />
                      <rect
                        x={-hw + 1}
                        y={-hh}
                        width={Math.max(2, w - 2)}
                        height={Math.max(2.2, h * 0.22)}
                        rx={1}
                        fill={itemStroke}
                        fillOpacity={0.72}
                      />
                      {w > 22 &&
                        Array.from({ length: benchSlots - 1 }).map((_, idx) => {
                          const lx = -hw + ((idx + 1) * w) / benchSlots;
                          return (
                            <line
                              key={idx}
                              x1={lx}
                              y1={-hh + h * 0.24}
                              x2={lx}
                              y2={hh - 1}
                              stroke={itemStroke}
                              strokeOpacity={0.38}
                              strokeWidth={0.8}
                            />
                          );
                        })}
                    </>
                  )}

                  {entry.shape === 'bookshelf' && (
                    <>
                      <rect
                        x={-hw}
                        y={-hh}
                        width={w}
                        height={h}
                        rx={1.5}
                        fill={itemFill}
                        stroke={itemStroke}
                        strokeWidth={isSelected || isInvalid ? 1.8 : 1.3}
                      />
                      <line
                        x1={-hw + 1}
                        y1={0}
                        x2={hw - 1}
                        y2={0}
                        stroke={itemStroke}
                        strokeOpacity={0.7}
                        strokeWidth={1.0}
                      />
                      {w > 18 &&
                        Array.from({ length: slotCount - 1 }).map((_, idx) => {
                          const lx = -hw + ((idx + 1) * w) / slotCount;
                          return (
                            <line
                              key={idx}
                              x1={lx}
                              y1={-hh + 1}
                              x2={lx}
                              y2={hh - 1}
                              stroke={itemStroke}
                              strokeOpacity={0.45}
                              strokeWidth={0.8}
                            />
                          );
                        })}
                    </>
                  )}

                  {entry.shape === 'librarian_desk' && (
                    <>
                      <rect
                        x={-hw}
                        y={-hh}
                        width={w}
                        height={h}
                        rx={Math.min(5, Math.min(w, h) * 0.2)}
                        fill={itemFill}
                        stroke={itemStroke}
                        strokeWidth={isSelected || isInvalid ? 2.0 : 1.4}
                      />

                      <rect
                        x={-hw + 1.5}
                        y={hh - Math.max(3, h * 0.26)}
                        width={Math.max(4, w - 3)}
                        height={Math.max(2.5, h * 0.22)}
                        rx={1.5}
                        fill={itemStroke}
                        fillOpacity={0.45}
                        stroke={itemStroke}
                        strokeWidth={0.8}
                      />
                      {w > 24 && h > 12 && (
                        <rect
                          x={-Math.min(8, w * 0.14)}
                          y={-hh + Math.max(2, h * 0.14)}
                          width={Math.min(16, w * 0.28)}
                          height={Math.max(3, h * 0.24)}
                          rx={1}
                          fill="#E0F2FE"
                          fillOpacity={0.5}
                        />
                      )}
                    </>
                  )}

                  {entry.shape !== 'long_desk' &&
                    entry.shape !== 'desk_cluster' &&
                    entry.shape !== 'single_chair' &&
                    entry.shape !== 'long_bench' &&
                    entry.shape !== 'bookshelf' &&
                    entry.shape !== 'librarian_desk' && (
                      <>
                        <rect
                          x={-hw}
                          y={-hh}
                          width={w}
                          height={h}
                          rx={entry.shape === 'rounded_rect' ? 3 : 1}
                          fill={itemFill}
                          stroke={itemStroke}
                          strokeWidth={isSelected || isInvalid ? 1.8 : 1.1}
                        />
                        {entry.shape === 'door_swing' && (
                          <line
                            x1={-hw}
                            y1={-hh}
                            x2={hw}
                            y2={hh}
                            stroke={itemStroke}
                            strokeWidth={1.1}
                          />
                        )}
                      </>
                    )}
                </g>
              );
            })}
          </svg>
        )}

        <div className="pointer-events-none absolute inset-0 z-[5]">
          {floorLandmarks.map((lm) => {
            const px = toScreenPx(lm.position);
            if (
              px.x < -20 ||
              px.x > canvasSize.width + 20 ||
              px.y < -20 ||
              px.y > canvasSize.height + 20
            ) {
              return null;
            }
            return (
              <div
                key={lm.id}
                style={{ left: `${px.x}px`, top: `${px.y}px` }}
                className="pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2"
                title={lm.labelVi}
              >
                <div className="flex items-center justify-center rounded border border-border-base bg-surface/95 px-1.5 py-0.5 font-mono text-caption font-medium text-ink">
                  <span>
                    {lodConfig.showLandmarkText
                      ? lm.shortLabel
                      : landmarkCode(lm.kind)}
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        <div
          data-testid="reading-bays-layer"
          className={`pointer-events-none absolute inset-0 z-[6] transition-opacity ${
            furnitureEditMode ? 'opacity-45 [&_*]:!pointer-events-none' : ''
          }`}
        >
          {visibleAnonymousBays.map(({ bay, room }) => {
            if (roomsWithRealFurnitureSet.has(room.id)) {
              return null;
            }
            const isSelectedBay = bay.bayId === selectedBayId;
            const isHoveredBay = bay.bayId === hoveredBayId;
            if (lodConfig.bayStyle === 'hidden' && !isSelectedBay) {
              return null;
            }

            const px = toScreenPx({ x: bay.posX, y: bay.posY });
            if (
              px.x < 0 ||
              px.x > canvasSize.width ||
              px.y < 0 ||
              px.y > canvasSize.height
            ) {
              return null;
            }
            const bayVal = bay.metrics[layer];
            const colorCss = getContinuousMetricColorCss(layer, bayVal);
            const showFullPill =
              lodConfig.bayStyle === 'pill' || isSelectedBay || isHoveredBay;

            return (
              <div
                key={bay.bayId}
                style={{
                  left: `${px.x}px`,
                  top: `${px.y}px`,
                  pointerEvents: furnitureEditMode ? 'none' : undefined,
                }}
                className={`${
                  furnitureEditMode ? 'pointer-events-none' : 'pointer-events-auto'
                } absolute -translate-x-1/2 -translate-y-1/2`}
              >
                <button
                  type="button"
                  data-testid={`reading-bay-btn-${bay.bayId}`}
                  onMouseEnter={() => setHoveredBayId(bay.bayId)}
                  onMouseLeave={() => setHoveredBayId(null)}
                  onFocus={() => setHoveredBayId(bay.bayId)}
                  onBlur={() => setHoveredBayId(null)}
                  onClick={(ev) => {
                    ev.stopPropagation();
                    onSelectRoom(room);
                    onSelectBay?.(bay, room);
                  }}
                  aria-label={`Phân khu bàn đọc ${bay.nameVi} (${room.name})`}
                  className="group flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full bg-transparent focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  {showFullPill ? (
                    <span
                      className={`flex items-center gap-1 rounded-full border px-2 py-0.5 text-caption font-medium transition-transform group-hover:scale-105 ${
                        isSelectedBay
                          ? 'scale-105 border-primary bg-primary-soft text-primary ring-1 ring-primary'
                          : 'border-border-base bg-surface/95 text-ink'
                      }`}
                    >
                      <span
                        className="inline-block h-2 w-2 rounded-full border border-border-base"
                        style={{ backgroundColor: colorCss }}
                      />
                      <span>{bay.shortLabel}</span>
                      <span className="font-mono text-primary">
                        {formatLayerMetricValue(bayVal, layer)}
                      </span>
                    </span>
                  ) : (
                    <span
                      className="flex h-3 w-3 items-center justify-center rounded-full border border-white/85 shadow transition-transform group-hover:scale-125"
                      style={{
                        backgroundColor: colorCss,
                        boxShadow: `0 0 8px ${colorCss}`,
                      }}
                    />
                  )}
                </button>
              </div>
            );
          })}
        </div>

        <div
          data-testid="device-pins-layer"
          className={`pointer-events-none absolute inset-0 z-[8] transition-opacity ${
            furnitureEditMode ? 'opacity-45 [&_*]:!pointer-events-none' : ''
          }`}
        >
          {deviceClusters.map((cluster) => {
            const px = cluster.centroidScreen;
            if (
              px.x < -20 ||
              px.x > canvasSize.width + 20 ||
              px.y < -20 ||
              px.y > canvasSize.height + 20
            ) {
              return null;
            }

            if (cluster.isCluster) {
              const isSevereCluster =
                cluster.highestSeverity === 'CRITICAL' ||
                cluster.highestSeverity === 'HIGH';
              const isWarningCluster =
                !isSevereCluster &&
                (cluster.highestSeverity === 'MEDIUM' ||
                  cluster.highestSeverity === 'LOW' ||
                  cluster.hasAlert);
              const clusterVisualPx = Math.max(
                18,
                Math.min(22, lodConfig.nodeVisualSizePx + 6)
              );

              return (
                <div
                  key={cluster.id}
                  style={{
                    left: `${px.x}px`,
                    top: `${px.y}px`,
                    zIndex: isSevereCluster ? 28 : isWarningCluster ? 24 : 18,
                    pointerEvents: furnitureEditMode ? 'none' : undefined,
                  }}
                  className={`${
                    furnitureEditMode ? 'pointer-events-none' : 'pointer-events-auto'
                  } absolute -translate-x-1/2 -translate-y-1/2`}
                >
                  {cluster.hasAlert && (
                    <span
                      aria-hidden="true"
                      className={`pointer-events-none absolute inset-1.5 rounded-full motion-safe:animate-ping ${
                        isSevereCluster
                          ? 'bg-red-500 opacity-50'
                          : 'bg-amber-400 opacity-40'
                      }`}
                    />
                  )}
                  <button
                    type="button"
                    data-testid={`device-cluster-${cluster.id}`}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      handleClusterExpand(
                        cluster.centroidNorm,
                        cluster.targetZoomScale
                      );
                    }}
                    aria-label={`Cụm ${cluster.count} trạm cảm biến — bấm để phóng to và tách cụm`}
                    title={`Cụm ${cluster.count} trạm cảm biến (${cluster.onlineCount}/${cluster.count} trực tuyến) — Bấm để phóng to`}
                    className="group relative flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full bg-transparent focus:outline-none focus:ring-2 focus:ring-primary"
                  >
                    <span
                      data-testid={`device-visual-${cluster.id}`}
                      data-visual-size={clusterVisualPx}
                      style={{
                        width: `${Math.max(24, clusterVisualPx)}px`,
                        height: `${Math.max(24, clusterVisualPx)}px`,
                      }}
                      className={`flex items-center justify-center rounded-full border-[1.5px] font-mono text-caption font-semibold transition-transform group-hover:scale-110 ${
                        isSevereCluster
                          ? 'border-status-danger bg-status-danger-bg text-status-danger'
                          : isWarningCluster
                            ? 'border-status-warn bg-status-warn-bg text-status-warn'
                            : 'border-primary bg-surface text-primary'
                      }`}
                    >
                      <span data-testid="device-cluster-count">
                        {cluster.count}
                      </span>
                    </span>
                  </button>
                </div>
              );
            }

            const device = cluster.devices[0];
            const room = device.roomId ? roomById.get(device.roomId) : undefined;
            const roomDeviceCount = device.roomId
              ? devices.filter((d) => d.roomId === device.roomId).length
              : 1;
            const devTel = resolveDeviceTelemetry(
              device,
              deviceTelemetryMap,
              roomTelemetryMap,
              roomDeviceCount
            );
            const rawMetricVal = extractLayerMetricValue(devTel, layer);
            const activeVal = rawMetricVal;
            const pinTransitionCss = isReducedMotionPreferred()
              ? 'none'
              : `background-color ${TIMING_CONFIG.transitionDurationMs}ms ease-out, box-shadow ${TIMING_CONFIG.transitionDurationMs}ms ease-out`;
            const colorHex = device.online
              ? getContinuousMetricColorCss(layer, activeVal)
              : '#64748B';

            const isFocusedDevice = Boolean(
              focusedDeviceId &&
                (device.id === focusedDeviceId ||
                  device.hardwareId === focusedDeviceId)
            );
            const isAlertingDevice =
              alertingDeviceSet.has(device.id) ||
              alertingDeviceSet.has(device.hardwareId);

            const usePinStyle =
              isFocusedDevice ||
              isAlertingDevice ||
              lodConfig.sensorStyle === 'pin';
            const showBadge =
              isFocusedDevice ||
              lodConfig.showSensorBadge;

            const nodeVisualPx = Math.max(
              8,
              Math.min(14, lodConfig.nodeVisualSizePx)
            );

            return (
              <div
                key={device.id}
                style={{
                  left: `${px.x}px`,
                  top: `${px.y}px`,
                  zIndex: isFocusedDevice ? 35 : isAlertingDevice ? 25 : undefined,
                  pointerEvents: furnitureEditMode ? 'none' : undefined,
                }}
                className={`${
                  furnitureEditMode ? 'pointer-events-none' : 'pointer-events-auto'
                } absolute -translate-x-1/2 -translate-y-1/2`}
              >
                {(isFocusedDevice || isAlertingDevice) && (
                  <span
                    className={`pointer-events-none absolute rounded-full ${
                      isFocusedDevice
                        ? 'inset-1 motion-safe:animate-ping bg-rose-500 opacity-75'
                        : 'inset-2 motion-safe:animate-ping bg-rose-500 opacity-55'
                    }`}
                  />
                )}
                {isFocusedDevice && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-2 rounded-full border-2 border-status-danger"
                  />
                )}

                <button
                  type="button"
                  data-testid={`device-pin-${device.id}`}
                  onMouseEnter={() => setHoveredDeviceId(device.id)}
                  onMouseLeave={() => setHoveredDeviceId(null)}
                  onFocus={() => setHoveredDeviceId(device.id)}
                  onBlur={() => setHoveredDeviceId(null)}
                  onClick={(ev) => {
                    ev.stopPropagation();
                    if (room) onSelectRoom(room);
                    onSelectDevice?.(device, room);
                  }}
                  aria-label={`Trạm cảm biến ${device.name} (${device.hardwareId}) - ${
                    device.online ? 'Trực tuyến' : 'Mất kết nối'
                  }`}
                  className="group relative flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full bg-transparent focus:outline-none focus:ring-2 focus:ring-primary"
                >
                  {usePinStyle ? (
                    <span
                      data-testid={`device-visual-${device.id}`}
                      data-visual-size={nodeVisualPx}
                      className={`flex items-center justify-center rounded-full text-caption font-semibold leading-none transition-transform group-hover:scale-125 group-focus:scale-125 ${
                        isFocusedDevice
                          ? 'scale-110 border-[1.5px] border-status-danger ring-2 ring-status-danger/40'
                          : device.online
                            ? 'border-[1.5px] border-[#1F2933]'
                            : 'border-[1.5px] border-dashed border-[#6B7780] bg-[#F1F3F4] text-ink-muted'
                      }`}
                      style={{
                        width: `${nodeVisualPx}px`,
                        height: `${nodeVisualPx}px`,
                        ...(device.online
                          ? {
                              backgroundColor: isFocusedDevice
                                ? '#B53D3D'
                                : colorHex,
                              color: isFocusedDevice ? '#FFFFFF' : '#1F2933',
                              transition: pinTransitionCss,
                            }
                          : undefined),
                      }}
                    >
                      <span aria-hidden="true">{device.online ? '●' : '✕'}</span>
                    </span>
                  ) : (
                    <span
                      data-testid={`device-visual-${device.id}`}
                      data-visual-size={nodeVisualPx}
                      className={`flex items-center justify-center rounded-full transition-transform group-hover:scale-150 group-focus:scale-150 ${
                        device.online
                          ? 'border-[1.5px] border-[#1F2933]'
                          : 'border-[1.5px] border-dashed border-[#6B7780] bg-[#F1F3F4] text-ink-muted'
                      }`}
                      style={{
                        width: `${nodeVisualPx}px`,
                        height: `${nodeVisualPx}px`,
                        ...(device.online
                          ? {
                              backgroundColor: colorHex,
                              transition: pinTransitionCss,
                            }
                          : undefined),
                      }}
                    >
                      <span className="sr-only">{device.online ? '●' : '✕'}</span>
                    </span>
                  )}
                </button>

                {showBadge && activeVal !== null ? (
                  <div
                    className="pointer-events-none absolute left-1/2 top-full -mt-1 -translate-x-1/2 rounded border px-1.5 py-0.5 text-center font-mono text-caption font-medium tabular-nums"
                    style={{
                      backgroundColor: isFocusedDevice ? '#FDF3F3' : '#FFFFFF',
                      borderColor: isFocusedDevice
                        ? '#B53D3D'
                        : device.online
                          ? '#C9D0D6'
                          : '#B8C0C7',
                      color: isFocusedDevice ? '#B53D3D' : '#1F2933',
                      whiteSpace: 'nowrap',
                      transition: isReducedMotionPreferred()
                        ? 'none'
                        : `border-color ${TIMING_CONFIG.transitionDurationMs}ms ease-out`,
                    }}
                  >
                    {isFocusedDevice
                      ? `${device.hardwareId}${activeVal !== null ? ` · ${formatLayerMetricValue(activeVal, layer)}` : ''}`
                      : formatLayerMetricValue(activeVal, layer)}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>

        {alertingScreenOutlines.length > 0 && (
          <svg
            data-testid="alert-breathing-overlay"
            viewBox={`0 0 ${canvasSize.width} ${canvasSize.height}`}
            width={canvasSize.width}
            height={canvasSize.height}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-[12]"
          >
            {alertingScreenOutlines.map((outline) => {
              const isOverdue = overdueRoomSet.has(outline.roomId);
              return (
                <polygon
                  key={outline.roomId}
                  points={outline.points}
                  fill="none"
                  stroke={
                    isOverdue
                      ? '#EF4444'
                      : outline.isSevere
                        ? '#F87171'
                        : '#FBBF24'
                  }
                  strokeWidth={isOverdue ? 3.5 : 2.5}
                  strokeDasharray={isOverdue ? '6 3' : undefined}
                  className="motion-safe:animate-pulse"
                  style={{
                    animationDuration: `${TIMING_CONFIG.alertPulsePeriodMs}ms`,
                  }}
                />
              );
            })}
          </svg>
        )}

        <div
          data-testid="room-alert-badges-layer"
          className="pointer-events-none absolute inset-0 z-[15]"
        >
          {roomBadgeAnchors.map((badge) => {
            const roomObj = roomById.get(badge.roomId);
            const isOverdue = overdueRoomSet.has(badge.roomId);
            const isSevere =
              isOverdue ||
              badge.severity === 'CRITICAL' ||
              badge.severity === 'HIGH' ||
              !badge.severity;
            return (
              <button
                key={badge.roomId}
                type="button"
                data-testid={`room-alert-badge-${badge.roomId}`}
                data-overdue={isOverdue ? 'true' : undefined}
                style={{ left: `${badge.x}px`, top: `${badge.y}px` }}
                onClick={(ev) => {
                  ev.stopPropagation();
                  if (roomObj) onSelectRoom(roomObj);
                }}
                aria-label={`${badge.code}: ${badge.count} cảnh báo đang mở${
                  isOverdue ? ' (có cảnh báo tồn đọng lâu)' : ''
                }`}
                className="pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full bg-transparent focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-caption font-semibold text-surface ${
                    isOverdue
                      ? 'border-status-warn-border bg-status-danger ring-2 ring-status-warn'
                      : isSevere
                        ? 'border-surface bg-status-danger'
                        : 'border-surface bg-status-warn'
                  }`}
                >
                  <span>!{badge.count}</span>
                  {isOverdue && (
                    <span className="font-sans text-caption font-medium text-surface">
                      {fp.summary.overdue}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>

        {furnitureEditMode && showFurnitureLayer && (
          <div
            ref={editOverlayRef}
            data-testid="furniture-edit-overlay"
            className="pointer-events-auto absolute inset-0 z-[18] touch-none cursor-grab active:cursor-grabbing"
            onPointerDown={(ev) => {
              try {
                ev.currentTarget.setPointerCapture?.(ev.pointerId);
              } catch {

              }
              setInlineRenameId(null);
              const rect = ev.currentTarget.getBoundingClientRect();
              if (ev.shiftKey) {
                const lx = ev.clientX - rect.left;
                const ly = ev.clientY - rect.top;
                setMarqueeBoxPx({
                  startX: lx,
                  startY: ly,
                  currX: lx,
                  currY: ly,
                });
                return;
              }
              const currVp = latestViewportRef.current;
              editPanRef.current = {
                startClientX: ev.clientX,
                startClientY: ev.clientY,
                startTx: currVp.tx,
                startTy: currVp.ty,
                moved: false,
              };
            }}
            onPointerMove={(ev) => {
              const drag = furnitureDragRef.current;
              if (drag) {
                const target = furnitureItems.find((i) => i.id === drag.itemId);
                if (!target || target.locked) return;

                const dxPx = ev.clientX - drag.startClientX;
                const dyPx = ev.clientY - drag.startClientY;
                if (Math.hypot(dxPx, dyPx) < 1) return;

                const rawNorm = {
                  x: Math.max(
                    0.01,
                    Math.min(
                      0.99,
                      drag.startNormX +
                        dxPx / Math.max(1, canvasSize.width * zoomViewport.scale)
                    )
                  ),
                  y: Math.max(
                    0.01,
                    Math.min(
                      0.99,
                      drag.startNormY +
                        dyPx / Math.max(1, canvasSize.height * zoomViewport.scale)
                    )
                  ),
                };
                const smart = computeSmartDragPosition(
                  target,
                  rawNorm,
                  furnitureItems,
                  snapFurnitureGrid,
                  snapStepM
                );

                const nextItems = furnitureItems.map((it) =>
                  it.id === drag.itemId
                    ? {
                        ...it,
                        x: smart.x,
                        y: smart.y,
                      }
                    : it
                );
                drag.moved = true;
                drag.latestItems = nextItems;
                setActiveAlignGuides(smart.guides);
                onUpdateFurnitureItems?.(nextItems);
                return;
              }

              if (marqueeBoxPx) {
                const rect = ev.currentTarget.getBoundingClientRect();
                setMarqueeBoxPx((prev) =>
                  prev
                    ? {
                        ...prev,
                        currX: ev.clientX - rect.left,
                        currY: ev.clientY - rect.top,
                      }
                    : null
                );
                return;
              }

              const pan = editPanRef.current;
              if (pan) {
                const dx = ev.clientX - pan.startClientX;
                const dy = ev.clientY - pan.startClientY;
                if (Math.hypot(dx, dy) >= 4) {
                  pan.moved = true;
                }
                if (pan.moved) {
                  const currVp = latestViewportRef.current;
                  commitViewport(
                    clampViewportTransform(
                      currVp.scale,
                      pan.startTx + dx,
                      pan.startTy + dy,
                      canvasSize.width,
                      canvasSize.height,
                      ZOOM_CONFIG.maxScale
                    )
                  );
                }
              }
            }}
            onPointerUp={(ev) => {
              try {
                if (ev.currentTarget.hasPointerCapture?.(ev.pointerId)) {
                  ev.currentTarget.releasePointerCapture?.(ev.pointerId);
                }
              } catch {

              }
              const drag = furnitureDragRef.current;
              if (drag) {
                if (drag.moved) {
                  onCommitFurnitureItems?.(drag.latestItems);
                }
                furnitureDragRef.current = null;
                setActiveAlignGuides([]);
                return;
              }

              if (marqueeBoxPx) {
                const minX = Math.min(marqueeBoxPx.startX, marqueeBoxPx.currX);
                const maxX = Math.max(marqueeBoxPx.startX, marqueeBoxPx.currX);
                const minY = Math.min(marqueeBoxPx.startY, marqueeBoxPx.currY);
                const maxY = Math.max(marqueeBoxPx.startY, marqueeBoxPx.currY);
                if (maxX - minX >= 6 || maxY - minY >= 6) {
                  const hitIds = visibleFurnitureItems
                    .filter((item) => {
                      const sp = toScreenPx({ x: item.x, y: item.y });
                      return (
                        sp.x >= minX &&
                        sp.x <= maxX &&
                        sp.y >= minY &&
                        sp.y <= maxY
                      );
                    })
                    .map((item) => item.id);
                  onSelectFurnitureIds?.(hitIds);
                }
                setMarqueeBoxPx(null);
                return;
              }

              const pan = editPanRef.current;
              if (pan) {
                if (!pan.moved) {
                  onSelectFurnitureIds?.([]);
                }
                editPanRef.current = null;
              }
            }}
            onPointerCancel={(ev) => {
              try {
                if (ev.currentTarget.hasPointerCapture?.(ev.pointerId)) {
                  ev.currentTarget.releasePointerCapture?.(ev.pointerId);
                }
              } catch {

              }
              furnitureDragRef.current = null;
              editPanRef.current = null;
              setMarqueeBoxPx(null);
              setActiveAlignGuides([]);
            }}
            onMouseLeave={() => {
              setHoveredEditFurnitureId(null);
            }}
          >
            <svg
              viewBox={`0 0 ${canvasSize.width} ${canvasSize.height}`}
              width={canvasSize.width}
              height={canvasSize.height}
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
            >

              {activeAlignGuides.map((g, idx) => {
                const sp = toScreenPx(
                  g.orientation === 'vertical'
                    ? { x: g.posNorm, y: 0.5 }
                    : { x: 0.5, y: g.posNorm }
                );
                return g.orientation === 'vertical' ? (
                  <line
                    key={`guide-v-${idx}`}
                    data-testid="furniture-align-guide-v"
                    x1={sp.x}
                    y1={0}
                    x2={sp.x}
                    y2={canvasSize.height}
                    stroke="#2F5D7C"
                    strokeWidth={1.3}
                    strokeDasharray="5 3"
                  />
                ) : (
                  <line
                    key={`guide-h-${idx}`}
                    data-testid="furniture-align-guide-h"
                    x1={0}
                    y1={sp.y}
                    x2={canvasSize.width}
                    y2={sp.y}
                    stroke="#2F5D7C"
                    strokeWidth={1.3}
                    strokeDasharray="5 3"
                  />
                );
              })}

              {marqueeBoxPx && (
                <rect
                  x={Math.min(marqueeBoxPx.startX, marqueeBoxPx.currX)}
                  y={Math.min(marqueeBoxPx.startY, marqueeBoxPx.currY)}
                  width={Math.abs(marqueeBoxPx.currX - marqueeBoxPx.startX)}
                  height={Math.abs(marqueeBoxPx.currY - marqueeBoxPx.startY)}
                  fill="rgba(56, 189, 248, 0.14)"
                  stroke="#2F5D7C"
                  strokeWidth={1.5}
                  strokeDasharray="4 3"
                />
              )}

              {visibleFurnitureItems.map((item) => {
                const cornersScreen = getFurnitureObbCornersNorm(item).map(toScreenPx);
                const points = cornersScreen
                  .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
                  .join(' ');
                const isSelected = selectedFurnitureSet.has(item.id);
                const isInvalid = invalidFurnitureSet.has(item.id);
                const isHoveredEdit = hoveredEditFurnitureId === item.id;
                if (!isSelected && !isInvalid && !isHoveredEdit && !item.locked) {
                  return null;
                }
                return (
                  <polygon
                    key={`poly-${item.id}`}
                    points={points}
                    fill={
                      isInvalid
                        ? 'rgba(239, 68, 68, 0.22)'
                        : isSelected
                          ? 'rgba(56, 189, 248, 0.16)'
                          : isHoveredEdit
                            ? 'rgba(125, 211, 252, 0.12)'
                            : 'none'
                    }
                    stroke={
                      isInvalid
                        ? '#EF4444'
                        : isSelected
                          ? '#38BDF8'
                          : isHoveredEdit
                            ? '#7DD3FC'
                            : '#F59E0B'
                    }
                    strokeWidth={isSelected || isInvalid ? 2.2 : 1.3}
                    strokeDasharray={item.locked ? '3 2' : undefined}
                  />
                );
              })}
            </svg>

            {visibleFurnitureItems.map((item) => {
              const centerScreen = toScreenPx({ x: item.x, y: item.y });
              const entry = resolveFurnitureCatalogEntry(
                item.typeId,
                furnitureCatalog
              );
              const sz = furnitureMetersToPixelSize(
                item.widthM,
                item.depthM,
                canvasSize.width,
                canvasSize.height,
                zoomViewport.scale
              );
              const boxW = Math.max(14, Math.round(sz.widthPx));
              const boxH = Math.max(14, Math.round(sz.heightPx));
              const isSelected = selectedFurnitureSet.has(item.id);
              const isInvalid = invalidFurnitureSet.has(item.id);
              const isHoveredEdit = hoveredEditFurnitureId === item.id;
              const isRenaming = inlineRenameId === item.id;
              const reasons = invalidFurnitureReasons?.[item.id] ?? [];
              const invalidTag = reasons.some((r) => r.toLowerCase().includes('cột'))
                ? 'Đè cột'
                : reasons.some((r) => r.toLowerCase().includes('tường'))
                  ? 'Vượt tường'
                  : reasons.some((r) => r.toLowerCase().includes('chồng'))
                    ? 'Chồng đồ'
                    : 'Lỗi vị trí';

              return (
                <React.Fragment key={item.id}>

                  <button
                    type="button"
                    data-testid={`furniture-gizmo-${item.id}`}
                    data-locked={item.locked ? 'true' : 'false'}
                    data-selected={isSelected ? 'true' : 'false'}
                    data-invalid={isInvalid ? 'true' : 'false'}
                    data-x={item.x}
                    data-y={item.y}
                    aria-label={`${item.label || entry.shortLabel}${
                      item.locked ? ' (Đã khóa)' : ''
                    }`}
                    style={{
                      left: `${centerScreen.x}px`,
                      top: `${centerScreen.y}px`,
                      width: `${boxW}px`,
                      height: `${boxH}px`,
                      transform: `translate(-50%, -50%) rotate(${item.rotationDeg ?? 0}deg)`,
                    }}
                    onMouseEnter={() => setHoveredEditFurnitureId(item.id)}
                    onMouseLeave={() =>
                      setHoveredEditFurnitureId((prev) =>
                        prev === item.id ? null : prev
                      )
                    }
                    onPointerDown={(ev) => {
                      ev.stopPropagation();
                      if (inlineRenameId && inlineRenameId !== item.id) {
                        setInlineRenameId(null);
                      }
                      if (ev.shiftKey) {
                        const nextSel = isSelected
                          ? selectedFurnitureIds.filter((id) => id !== item.id)
                          : [...selectedFurnitureIds, item.id];
                        onSelectFurnitureIds?.(nextSel);
                      } else {
                        onSelectFurnitureIds?.([item.id]);
                      }
                      if (item.locked) return;
                      try {
                        editOverlayRef.current?.setPointerCapture?.(ev.pointerId);
                      } catch {

                      }
                      furnitureDragRef.current = {
                        itemId: item.id,
                        startClientX: ev.clientX,
                        startClientY: ev.clientY,
                        startNormX: item.x,
                        startNormY: item.y,
                        latestItems: [...furnitureItems],
                        moved: false,
                      };
                    }}
                    onClick={(ev) => {
                      ev.stopPropagation();
                    }}
                    onDoubleClick={(ev) => {
                      ev.stopPropagation();
                      if (item.locked) return;
                      onSelectFurnitureIds?.([item.id]);
                      setInlineRenameId(item.id);
                      setInlineRenameValue(item.label || entry.labelVi);
                    }}
                    className={`absolute rounded bg-transparent focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                      item.locked
                        ? 'cursor-not-allowed'
                        : 'cursor-grab active:cursor-grabbing'
                    }`}
                  >
                    <span className="sr-only">
                      {item.label || entry.shortLabel}
                    </span>
                  </button>

                  {isSelected &&
                    !item.locked &&
                    selectedFurnitureIds.length === 1 &&
                    !isRenaming && (
                      <button
                        type="button"
                        data-testid={`furniture-gizmo-rotate-${item.id}`}
                        aria-label={`Xoay ${item.label || entry.shortLabel} +45 độ`}
                        style={{
                          left: `${centerScreen.x}px`,
                          top: `${Math.max(16, centerScreen.y - boxH * 0.5 - 16)}px`,
                        }}
                        onPointerDown={(ev) => ev.stopPropagation()}
                        onClick={(ev) => {
                          ev.stopPropagation();
                          const nextItems = furnitureItems.map((it) =>
                            it.id === item.id
                              ? { ...it, rotationDeg: (it.rotationDeg + 45) % 360 }
                              : it
                          );
                          onUpdateFurnitureItems?.(nextItems);
                          onCommitFurnitureItems?.(nextItems);
                        }}
                        className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full border border-primary bg-surface px-2 py-0.5 font-mono text-caption font-medium text-primary shadow-overlay hover:bg-primary-soft"
                      >
                        ↻ 45°
                      </button>
                    )}

                  {isInvalid && !isRenaming && (
                    <div
                      data-testid={`furniture-invalid-badge-${item.id}`}
                      style={{
                        left: `${centerScreen.x}px`,
                        top: `${Math.min(canvasSize.height - 14, centerScreen.y + boxH * 0.5 + 14)}px`,
                      }}
                      className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded border border-status-danger-border bg-status-danger-bg px-2 py-0.5 text-caption font-medium text-status-danger shadow-overlay"
                    >
                      {invalidTag}
                    </div>
                  )}

                  {isHoveredEdit && !isRenaming && !furnitureDragRef.current && (
                    <div
                      style={{
                        left: `${centerScreen.x}px`,
                        top: `${Math.max(16, centerScreen.y - boxH * 0.5 - (isSelected && !item.locked ? 36 : 16))}px`,
                      }}
                      className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-md border border-primary bg-surface/95 px-2 py-0.5 text-caption font-medium text-ink shadow-overlay"
                    >
                      {item.label || entry.labelVi}
                      {item.locked ? ' 🔒' : ''}
                    </div>
                  )}

                  {isRenaming && (
                    <input
                      type="text"
                      autoFocus
                      data-testid="furniture-inline-rename-input"
                      aria-label="Đổi tên đối tượng nội thất"
                      value={inlineRenameValue}
                      style={{
                        left: `${Math.max(96, Math.min(canvasSize.width - 96, centerScreen.x))}px`,
                        top: `${Math.max(20, centerScreen.y - boxH * 0.5 - 18)}px`,
                      }}
                      onPointerDown={(ev) => ev.stopPropagation()}
                      onClick={(ev) => ev.stopPropagation()}
                      onChange={(ev) => setInlineRenameValue(ev.target.value)}
                      onKeyDown={(ev) => {
                        if (ev.key === 'Enter') {
                          ev.preventDefault();
                          const trimmed = inlineRenameValue.trim();
                          if (trimmed) {
                            const nextItems = furnitureItems.map((it) =>
                              it.id === item.id ? { ...it, label: trimmed } : it
                            );
                            onUpdateFurnitureItems?.(nextItems);
                            onCommitFurnitureItems?.(nextItems);
                          }
                          setInlineRenameId(null);
                        } else if (ev.key === 'Escape') {
                          ev.preventDefault();
                          ev.stopPropagation();
                          setInlineRenameId(null);
                        }
                      }}
                      onBlur={() => {
                        const trimmed = inlineRenameValue.trim();
                        if (trimmed && trimmed !== (item.label ?? '').trim()) {
                          const nextItems = furnitureItems.map((it) =>
                            it.id === item.id ? { ...it, label: trimmed } : it
                          );
                          onUpdateFurnitureItems?.(nextItems);
                          onCommitFurnitureItems?.(nextItems);
                        }
                        setInlineRenameId(null);
                      }}
                      className="absolute z-40 h-8 w-44 -translate-x-1/2 -translate-y-1/2 rounded-control border border-primary bg-surface px-2.5 text-caption font-medium text-ink shadow-overlay focus:outline-none focus:ring-2 focus:ring-primary/30"
                    />
                  )}
                </React.Fragment>
              );
            })}
          </div>
        )}

        {hoveredBayTooltipData && (
          <div
            role="tooltip"
            data-testid="bay-hover-tooltip"
            data-placement={hoveredBayTooltipData.placement}
            data-align={hoveredBayTooltipData.align}
            style={{
              left: `${hoveredBayTooltipData.left}px`,
              top: `${hoveredBayTooltipData.top}px`,
            }}
            className="pointer-events-none absolute z-30 w-56 rounded-surface border border-border-base bg-surface p-2.5 text-caption text-ink shadow-overlay"
          >
            <p className="font-semibold text-slate-900">
              {hoveredBayTooltipData.bay.nameVi}
            </p>
            <p className="mt-0.5 text-caption text-slate-500">
              {hoveredBayTooltipData.bay.descriptionVi}
            </p>
            <div className="mt-1.5 grid grid-cols-2 gap-1 border-t border-slate-100 pt-1.5 font-mono text-caption text-slate-700">
              <span>Tiện nghi: {hoveredBayTooltipData.bay.metrics.comfortScore}</span>
              <span>Sức chứa: {hoveredBayTooltipData.bay.seatCapacity} chỗ</span>
              <span>Nhiệt: {hoveredBayTooltipData.bay.metrics.temperature}°C</span>
              <span>Ồn: {hoveredBayTooltipData.bay.metrics.noiseAvg} dBA</span>
              <span>Sáng: {hoveredBayTooltipData.bay.metrics.lux} lx</span>
              <span>Ẩm: {hoveredBayTooltipData.bay.metrics.humidity}%RH</span>
            </div>
          </div>
        )}

        {hoveredFurnitureTooltipData && (
          <svg
            viewBox={`0 0 ${canvasSize.width} ${canvasSize.height}`}
            width={canvasSize.width}
            height={canvasSize.height}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-[14]"
          >
            <polygon
              points={hoveredFurnitureTooltipData.cornersPoints}
              fill="rgba(56, 189, 248, 0.16)"
              stroke="#2F5D7C"
              strokeWidth={2}
            />
          </svg>
        )}

        {hoveredDeviceTooltipData && (
          <div
            role="tooltip"
            data-testid="device-hover-tooltip"
            data-placement={hoveredDeviceTooltipData.placement}
            data-align={hoveredDeviceTooltipData.align}
            style={{
              left: `${hoveredDeviceTooltipData.left}px`,
              top: `${hoveredDeviceTooltipData.top}px`,
            }}
            className={`pointer-events-none absolute z-30 w-64 rounded-surface border bg-surface p-2.5 text-caption text-ink shadow-overlay ${
              hoveredDeviceTooltipData.isFocusedDevice
                ? 'border-rose-400 ring-2 ring-rose-500/30'
                : 'border-slate-200'
            }`}
          >
            {hoveredDeviceTooltipData.isFocusedDevice && (
              <div className="mb-1.5 rounded bg-rose-50 px-1.5 py-0.5 text-caption font-semibold text-rose-700">
                Node cảnh báo đang định vị
              </div>
            )}
            <div className="flex items-center justify-between gap-2">
              <span className="truncate font-semibold text-slate-900">
                {hoveredDeviceTooltipData.device.name}
              </span>
              <span
                className={`badge shrink-0 ${
                  hoveredDeviceTooltipData.device.online
                    ? 'badge-success'
                    : 'badge-neutral'
                }`}
              >
                {hoveredDeviceTooltipData.device.online
                  ? 'Trực tuyến'
                  : 'Mất kết nối'}
              </span>
            </div>
            <p className="mt-0.5 font-mono text-caption text-slate-400">
              {hoveredDeviceTooltipData.device.hardwareId}
            </p>

            <div
              data-testid="device-tooltip-location"
              className="mt-1.5 rounded-md border border-slate-100 bg-slate-50 px-2 py-1 text-caption"
            >
              <p className="font-medium text-slate-800">
                <span className="text-slate-500">Vị trí đặt: </span>
                {hoveredDeviceTooltipData.device.location?.trim() ||
                  'Chưa cấu hình vị trí đặt'}
              </p>
              <p className="mt-0.5 truncate text-caption text-slate-500">
                {hoveredDeviceTooltipData.room
                  ? `${hoveredDeviceTooltipData.room.code} — ${hoveredDeviceTooltipData.room.name}`
                  : hoveredDeviceTooltipData.device.zoneId}
              </p>
              {typeof hoveredDeviceTooltipData.device.posX === 'number' &&
                typeof hoveredDeviceTooltipData.device.posY === 'number' &&
                (() => {
                  const roomPoly = hoveredDeviceTooltipData.room
                    ? resolveRoomPolygon(hoveredDeviceTooltipData.room, 0)
                    : null;
                  const posText = formatDevicePositionMetersVi(
                    {
                      x: hoveredDeviceTooltipData.device.posX!,
                      y: hoveredDeviceTooltipData.device.posY!,
                    },
                    roomPoly
                  ).primary;
                  return (
                    <p
                      data-testid="device-tooltip-coords"
                      className="mt-0.5 font-mono text-caption font-medium text-sky-700 tabular-nums"
                    >
                      Tọa độ: {posText}
                    </p>
                  );
                })()}
            </div>

            <div
              data-testid="device-tooltip-metrics"
              className="mt-1.5 border-t border-slate-100 pt-1.5"
            >
              <div className="mb-1.5 flex items-center justify-between rounded bg-sky-50 px-2 py-1 text-caption">
                <span className="font-medium text-sky-900">
                  {METRIC_LAYER_META[layer].shortLabel}
                </span>
                <span className="font-mono font-semibold text-primary tabular-nums">
                  {formatLayerMetricValue(
                    extractLayerMetricValue(hoveredDeviceTooltipData.devTel, layer),
                    layer
                  )}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-x-2 gap-y-1 font-mono text-caption text-slate-600 tabular-nums">
                <span>
                  Nhiệt:{' '}
                  {formatMetrics.temperature(
                    hoveredDeviceTooltipData.devTel?.environment?.temperature
                  )}
                </span>
                <span>
                  Ẩm:{' '}
                  {formatMetrics.humidity(
                    hoveredDeviceTooltipData.devTel?.environment?.humidity
                  )}
                </span>
                <span>
                  Ồn:{' '}
                  {formatMetrics.noise(
                    hoveredDeviceTooltipData.devTel?.acoustics?.noiseAvg
                  )}
                </span>
                <span>
                  Sáng:{' '}
                  {formatMetrics.lux(
                    hoveredDeviceTooltipData.devTel?.environment?.lux
                  )}
                </span>
                <span>
                  PM2.5:{' '}
                  {formatMetrics.pm(
                    hoveredDeviceTooltipData.devTel?.airQuality?.pm2_5
                  )}
                </span>
                <span>
                  CO2:{' '}
                  {formatMetrics.co2(
                    hoveredDeviceTooltipData.devTel?.environment?.co2
                  )}
                </span>
                <span>
                  LCS:{' '}
                  {formatMetrics.comfortScore(
                    hoveredDeviceTooltipData.devTel?.comfortScore?.overall
                  )}
                </span>
                <span>
                  Wi-Fi:{' '}
                  {formatMetrics.rssi(hoveredDeviceTooltipData.devTel?.wifiRssi)}
                </span>
              </div>
            </div>
          </div>
        )}

        {hoveredFurnitureTooltipData && (
          <div
            role="tooltip"
            data-testid="furniture-hover-tooltip"
            data-placement={hoveredFurnitureTooltipData.placement}
            data-align={hoveredFurnitureTooltipData.align}
            style={{
              left: `${hoveredFurnitureTooltipData.left}px`,
              top: `${hoveredFurnitureTooltipData.top}px`,
            }}
            className="pointer-events-none absolute z-30 min-w-[164px] max-w-[220px] rounded-surface border border-border-base bg-surface px-2.5 py-2 text-caption text-ink shadow-overlay"
          >
            <p className="truncate font-semibold text-ink">
              {hoveredFurnitureTooltipData.item.label?.trim() ||
                hoveredFurnitureTooltipData.entry.labelVi}
            </p>
            <p className="mt-0.5 font-mono text-caption text-primary tabular-nums">
              {hoveredFurnitureTooltipData.entry.labelVi} ·{' '}
              {hoveredFurnitureTooltipData.item.widthM.toFixed(1)}×
              {hoveredFurnitureTooltipData.item.depthM.toFixed(1)}m
            </p>
          </div>
        )}

        {hoveredRoomTooltipData && (
          <div
            role="tooltip"
            data-testid="room-hover-tooltip"
            data-placement={hoveredRoomTooltipData.placement}
            data-align={hoveredRoomTooltipData.align}
            style={{
              left: `${hoveredRoomTooltipData.left}px`,
              top: `${hoveredRoomTooltipData.top}px`,
            }}
            className="pointer-events-none absolute z-30 w-56 rounded-surface border border-border-base bg-surface px-2.5 py-2 text-caption text-ink shadow-overlay"
          >
            <div className="flex items-center justify-between gap-1.5">
              <p className="truncate font-semibold text-ink">
                {hoveredRoomTooltipData.room.code} —{' '}
                {hoveredRoomTooltipData.room.name}
              </p>
              {hoveredRoomTooltipData.openAlerts > 0 && (
                <span className="shrink-0 rounded bg-status-danger-bg px-1.5 py-0.5 font-mono text-caption font-semibold text-status-danger">
                  !{hoveredRoomTooltipData.openAlerts}
                </span>
              )}
            </div>
            <p className="mt-0.5 flex items-center gap-1.5 font-mono text-caption text-primary tabular-nums">
              <span aria-hidden="true">{hoveredRoomTooltipData.status.symbol}</span>
              <span>
                {hoveredRoomTooltipData.isOffline
                  ? locale === 'en'
                    ? 'Offline'
                    : 'Mất tín hiệu'
                  : formatLayerMetricValue(hoveredRoomTooltipData.value, layer)}
              </span>
              <span className="font-sans text-caption text-ink-muted">
                · {hoveredRoomTooltipData.status.labelVi}
              </span>
            </p>
            {(hoveredRoomTooltipData.isOffline ||
              hoveredRoomTooltipData.isStale ||
              hoveredRoomTooltipData.timestamp) && (
              <div className="mt-1 flex flex-wrap items-center gap-1.5 text-caption text-ink-muted">
                {hoveredRoomTooltipData.isOffline && (
                  <span className="rounded bg-status-danger-bg px-1.5 py-0.5 font-medium text-status-danger">
                    {fp.reliability.BLINDSPOT_OFFLINE.badge}
                  </span>
                )}
                {hoveredRoomTooltipData.isStale && (
                  <span className="rounded bg-status-warn-bg px-1.5 py-0.5 font-medium text-status-warn">
                    {fp.popover.staleLabel}
                  </span>
                )}
                {hoveredRoomTooltipData.timestamp && (
                  <span className="tabular-nums">
                    {hoveredRoomTooltipData.relativeTimeText ??
                      formatRelativeTime(
                        hoveredRoomTooltipData.timestamp,
                        nowMs ?? Date.now(),
                        locale
                      )}
                  </span>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export const FloorplanCanvas = React.memo(FloorplanCanvasInner);
