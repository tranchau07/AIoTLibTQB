'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import {
  ArrowLeft,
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
  Button,
  ConnectionBadge,
  EmptyState,
  ErrorBanner,
  ForbiddenState,
  FormField,
  Input,
  ModalDialog,
  PageHeader,
  Skeleton,
  StatusIndicator,
  useToast,
} from '@/components/ui/primitives';
import {
  TQB_BUILDING_ASPECT_RATIO,
  TQB_BUILDING_DEPTH_M,
  TQB_BUILDING_WIDTH_M,
  getFloorCadSvgPath,
  resolveRoomPreset,
} from '@/config/tqb-floorplan-presets';
import { useAuthStore } from '@/features/auth/store';
import {
  useAllDevicesQuery,
  useUpdateDeviceMutation,
} from '@/features/devices/queries';
import {
  useAllRoomsQuery,
  useRoomDetailQuery,
  useUpdateRoomMutation,
} from '@/features/rooms/queries';
import { useI18n } from '@/i18n';
import {
  computeRoomWallDistancesMeters,
  floorMetersToNormalized,
  getRoomBoundsMeters,
  normalizedToFloorMeters,
  normalizedToRoomLocalMeters,
  roomLocalMetersToNormalized,
  snapNormalizedToMeters,
} from '@/lib/floorplan/coords';
import {
  computePolygonSignedArea,
  isPointInPolygon,
  validateBoundaryPolygon,
} from '@/lib/floorplan/polygon';
import { formatMetrics, formatNumber } from '@/lib/format/metrics';
import { parseRoomDisplay } from '@/lib/format/roomDisplay';
import { ApiError, getFriendlyErrorMessage } from '@/lib/http/error-mapper';
import type { DeviceResponse, Point2D } from '@/types/api';

type EditorMode = 'polygon' | 'device';

interface ViewBoxState {
  scale: number;
  cx: number;
  cy: number;
}

const SVG_W = 1000;
const SVG_H = Math.round(SVG_W * TQB_BUILDING_ASPECT_RATIO);
const PAD_X = 72;
const PAD_Y = 64;
const WORLD_MIN_X = -PAD_X;
const WORLD_MIN_Y = -PAD_Y;
const WORLD_W = SVG_W + PAD_X * 2;
const WORLD_H = SVG_H + PAD_Y * 2;
const MIN_ZOOM = 1;
const MAX_ZOOM = 5;
const ZOOM_BUTTON_STEP = 0.35;
const SENSOR_SNAP_METERS = 0.25;
const POLYGON_SNAP_METERS = 0.5;
const PEER_ALIGN_THRESHOLD_M = 0.35;
const GRID_STEP_M = 2;
const GRID_STEP_PX_X = (GRID_STEP_M / TQB_BUILDING_WIDTH_M) * SVG_W;
const GRID_STEP_PX_Y = (GRID_STEP_M / TQB_BUILDING_DEPTH_M) * SVG_H;

const DEFAULT_VIEW_STATE: ViewBoxState = {
  scale: 1,
  cx: SVG_W / 2,
  cy: SVG_H / 2,
};

function clampViewState(scale: number, cx: number, cy: number): ViewBoxState {
  const safeScale = Number(
    Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number.isFinite(scale) ? scale : 1)).toFixed(3)
  );
  if (safeScale <= 1.001) {
    return DEFAULT_VIEW_STATE;
  }
  const vbW = WORLD_W / safeScale;
  const vbH = WORLD_H / safeScale;
  const minCx = WORLD_MIN_X + vbW / 2;
  const maxCx = WORLD_MIN_X + WORLD_W - vbW / 2;
  const minCy = WORLD_MIN_Y + vbH / 2;
  const maxCy = WORLD_MIN_Y + WORLD_H - vbH / 2;
  return {
    scale: safeScale,
    cx: Math.max(minCx, Math.min(maxCx, Number.isFinite(cx) ? cx : SVG_W / 2)),
    cy: Math.max(minCy, Math.min(maxCy, Number.isFinite(cy) ? cy : SVG_H / 2)),
  };
}

function isIntermediateDecimal(raw: string): boolean {
  const trimmed = raw.trim();
  return (
    trimmed === '' ||
    trimmed === '-' ||
    trimmed === '.' ||
    trimmed === '-.' ||
    trimmed.endsWith('.') ||
    trimmed.endsWith(',')
  );
}

export default function RoomPolygonEditorPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const roomId = typeof params?.id === 'string' ? params.id : '';
  const { t, locale } = useI18n();
  const { pushToast } = useToast();
  const capabilities = useAuthStore((s) => s.capabilities);

  const canEditPolygon = capabilities.canManageRooms;
  const canEditSensors = capabilities.canManageDevices;
  const canManage = canEditPolygon || canEditSensors;

  const roomQuery = useRoomDetailQuery(canManage && roomId ? roomId : undefined);
  const allRoomsQuery = useAllRoomsQuery({}, canManage);
  const devicesQuery = useAllDevicesQuery(
    { roomId: roomId || undefined },
    Boolean(roomId) && canManage && capabilities.canViewDevices
  );

  const updateRoomMutation = useUpdateRoomMutation();
  const updateDeviceMutation = useUpdateDeviceMutation();

  const room = roomQuery.data;
  const allRooms = useMemo(
    () => allRoomsQuery.data?.content ?? [],
    [allRoomsQuery.data?.content]
  );
  const roomDevices = useMemo(
    () => devicesQuery.data?.content ?? [],
    [devicesQuery.data?.content]
  );

  const [mode, setMode] = useState<EditorMode>(
    canEditPolygon ? 'polygon' : 'device'
  );
  const [vertices, setVertices] = useState<Point2D[]>([]);
  const [selectedVertexIdx, setSelectedVertexIdx] = useState<number | null>(
    null
  );
  const [polygonDirty, setPolygonDirty] = useState(false);
  const [showOtherRooms, setShowOtherRooms] = useState(true);
  const [snapGrid, setSnapGrid] = useState(true);

  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [hoveredDeviceId, setHoveredDeviceId] = useState<string | null>(null);
  const [deviceDrafts, setDeviceDrafts] = useState<Record<string, Point2D>>({});
  const [westMeterDraft, setWestMeterDraft] = useState<string | null>(null);
  const [northMeterDraft, setNorthMeterDraft] = useState<string | null>(null);
  const [devicesDirty, setDevicesDirty] = useState(false);

  const [draggingVertexIdx, setDraggingVertexIdx] = useState<number | null>(
    null
  );
  const [draggingDeviceId, setDraggingDeviceId] = useState<string | null>(null);

  const [viewState, setViewState] = useState<ViewBoxState>(DEFAULT_VIEW_STATE);
  const [isPanning, setIsPanning] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [toolbarExpanded, setToolbarExpanded] = useState(true);
  const [exitDialogOpen, setExitDialogOpen] = useState(false);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const canvasFrameRef = useRef<HTMLDivElement | null>(null);
  const hydratedRoomIdRef = useRef<string | null>(null);
  const polygonDirtyRef = useRef(false);
  const panSessionRef = useRef<{
    active: boolean;
    moved: boolean;
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startCx: number;
    startCy: number;
    downNorm: Point2D | null;
  } | null>(null);

  useEffect(() => {
    if (mode === 'polygon' && !canEditPolygon && canEditSensors) {
      setMode('device');
    } else if (mode === 'device' && !canEditSensors && canEditPolygon) {
      setMode('polygon');
    }
  }, [mode, canEditPolygon, canEditSensors]);

  useEffect(() => {
    polygonDirtyRef.current = polygonDirty;
  }, [polygonDirty]);

  useEffect(() => {
    if (!room) return;
    if (hydratedRoomIdRef.current === room.id && polygonDirtyRef.current) {
      return;
    }
    hydratedRoomIdRef.current = room.id;
    setVertices(
      Array.isArray(room.boundaryPolygon)
        ? room.boundaryPolygon.map((pt) => ({ x: pt.x, y: pt.y }))
        : []
    );
    setSelectedVertexIdx(null);
    setPolygonDirty(false);
  }, [room]);

  useEffect(() => {
    if (roomDevices.length === 0) return;
    setDeviceDrafts((prev) => {
      const next = { ...prev };
      for (const dev of roomDevices) {
        if (
          !next[dev.id] &&
          typeof dev.posX === 'number' &&
          typeof dev.posY === 'number'
        ) {
          next[dev.id] = { x: dev.posX, y: dev.posY };
        }
      }
      return next;
    });
    if (!selectedDeviceId && roomDevices[0]) {
      setSelectedDeviceId(roomDevices[0].id);
    }
  }, [roomDevices, selectedDeviceId]);

  useEffect(() => {
    setWestMeterDraft(null);
    setNorthMeterDraft(null);
  }, [selectedDeviceId]);

  const isDirty = polygonDirty || devicesDirty;

  useEffect(() => {
    if (!isDirty) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isDirty]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const handleFsChange = () => {
      if (!document.fullscreenElement) {
        setIsFullscreen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isFullscreen && !exitDialogOpen) {
        if (document.fullscreenElement) {
          void document.exitFullscreen?.();
        }
        setIsFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', handleFsChange);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isFullscreen, exitDialogOpen]);

  const parsedRoom = useMemo(
    () =>
      room
        ? parseRoomDisplay(room)
        : { shortName: '—', fullName: '—', code: '—', areaM2: null },
    [room]
  );

  const matchedPreset = useMemo(
    () => (room ? resolveRoomPreset(room, 0) : null),
    [room]
  );

  const siblingRooms = useMemo(() => {
    if (!room) return [];
    return allRooms.filter(
      (r) =>
        r.id !== room.id &&
        r.floor === room.floor &&
        Array.isArray(r.boundaryPolygon) &&
        r.boundaryPolygon.length >= 3
    );
  }, [allRooms, room]);

  const validation = useMemo(
    () => validateBoundaryPolygon(vertices),
    [vertices]
  );

  const estimatedAreaM2 = useMemo(() => {
    if (vertices.length < 3) return 0;
    const normArea = Math.abs(computePolygonSignedArea(vertices));
    return normArea * TQB_BUILDING_WIDTH_M * TQB_BUILDING_DEPTH_M;
  }, [vertices]);

  const polyBounds = useMemo(() => getRoomBoundsMeters(vertices), [vertices]);

  const activeViewBox = useMemo(() => {
    const vbW = WORLD_W / viewState.scale;
    const vbH = WORLD_H / viewState.scale;
    const vbX = viewState.cx - vbW / 2;
    const vbY = viewState.cy - vbH / 2;
    return { vbX, vbY, vbW, vbH };
  }, [viewState]);

  const clientToWorld = useCallback(
    (clientX: number, clientY: number): { worldX: number; worldY: number } | null => {
      const svg = svgRef.current;
      if (!svg) return null;
      const rect = svg.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      const { vbX, vbY, vbW, vbH } = activeViewBox;
      const svgAspect = vbW / vbH;
      const rectAspect = rect.width / rect.height;
      const renderW =
        rectAspect > svgAspect ? rect.height * svgAspect : rect.width;
      const renderH =
        rectAspect > svgAspect ? rect.height : rect.width / svgAspect;
      const offsetX = rect.left + (rect.width - renderW) / 2;
      const offsetY = rect.top + (rect.height - renderH) / 2;
      return {
        worldX: vbX + ((clientX - offsetX) / renderW) * vbW,
        worldY: vbY + ((clientY - offsetY) / renderH) * vbH,
      };
    },
    [activeViewBox]
  );

  const clientToNorm = useCallback(
    (clientX: number, clientY: number, targetMode: EditorMode): Point2D | null => {
      const world = clientToWorld(clientX, clientY);
      if (!world) return null;
      const raw: Point2D = {
        x: Number(Math.max(0, Math.min(1, world.worldX / SVG_W)).toFixed(4)),
        y: Number(Math.max(0, Math.min(1, world.worldY / SVG_H)).toFixed(4)),
      };
      if (!snapGrid) return raw;
      return targetMode === 'device'
        ? snapNormalizedToMeters(raw, SENSOR_SNAP_METERS, vertices)
        : snapNormalizedToMeters(raw, POLYGON_SNAP_METERS, null);
    },
    [clientToWorld, snapGrid, vertices]
  );

  const handleZoomByStep = useCallback((delta: number) => {
    setViewState((prev) => clampViewState(prev.scale + delta, prev.cx, prev.cy));
  }, []);

  const handleResetView = useCallback(() => {
    setViewState(DEFAULT_VIEW_STATE);
  }, []);

  const handleFitRoom = useCallback(() => {
    if (vertices.length < 3) {
      setViewState(DEFAULT_VIEW_STATE);
      return;
    }
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const pt of vertices) {
      minX = Math.min(minX, pt.x * SVG_W);
      maxX = Math.max(maxX, pt.x * SVG_W);
      minY = Math.min(minY, pt.y * SVG_H);
      maxY = Math.max(maxY, pt.y * SVG_H);
    }
    const spanW = Math.max(80, (maxX - minX) * 1.45);
    const spanH = Math.max(80, (maxY - minY) * 1.45);
    const nextScale = Math.min(WORLD_W / spanW, WORLD_H / spanH);
    setViewState(
      clampViewState(nextScale, (minX + maxX) * 0.5, (minY + maxY) * 0.5)
    );
  }, [vertices]);

  const handleToggleFullscreen = useCallback(async () => {
    try {
      if (typeof document !== 'undefined' && document.fullscreenElement) {
        await document.exitFullscreen?.();
        setIsFullscreen(false);
        return;
      }
      if (!isFullscreen && canvasFrameRef.current?.requestFullscreen) {
        await canvasFrameRef.current.requestFullscreen();
        setIsFullscreen(true);
        return;
      }
    } catch {
    }
    setIsFullscreen((prev) => !prev);
  }, [isFullscreen]);

  useEffect(() => {
    const el = canvasFrameRef.current;
    if (!el) return;
    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const focal = clientToWorld(e.clientX, e.clientY);
      const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
      setViewState((prev) => {
        const nextScale = Math.max(
          MIN_ZOOM,
          Math.min(MAX_ZOOM, prev.scale * factor)
        );
        if (!focal || Math.abs(nextScale - prev.scale) < 1e-4) {
          return clampViewState(nextScale, prev.cx, prev.cy);
        }
        const ratio = prev.scale / nextScale;
        const nextCx = focal.worldX - (focal.worldX - prev.cx) * ratio;
        const nextCy = focal.worldY - (focal.worldY - prev.cy) * ratio;
        return clampViewState(nextScale, nextCx, nextCy);
      });
    };
    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, [clientToWorld]);

  const applyCanvasPlacement = useCallback(
    (pt: Point2D) => {
      if (mode === 'polygon') {
        if (!canEditPolygon || draggingVertexIdx !== null) return;
        setVertices((prev) => {
          const next = [...prev, pt];
          setSelectedVertexIdx(next.length - 1);
          return next;
        });
        setPolygonDirty(true);
        return;
      }
      if (mode === 'device' && canEditSensors && selectedDeviceId) {
        setWestMeterDraft(null);
        setNorthMeterDraft(null);
        setDeviceDrafts((prev) => ({ ...prev, [selectedDeviceId]: pt }));
        setDevicesDirty(true);
      }
    },
    [mode, canEditPolygon, draggingVertexIdx, canEditSensors, selectedDeviceId]
  );

  const handleCanvasPointerDown = (
    e: React.PointerEvent<SVGSVGElement>
  ) => {
    const pt = clientToNorm(e.clientX, e.clientY, mode);
    if (viewState.scale > 1.001 || e.button === 1 || e.altKey) {
      panSessionRef.current = {
        active: true,
        moved: false,
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startCx: viewState.cx,
        startCy: viewState.cy,
        downNorm: e.button === 0 && !e.altKey ? pt : null,
      };
      try {
        svgRef.current?.setPointerCapture?.(e.pointerId);
      } catch {
      }
      return;
    }
    if (!pt) return;
    applyCanvasPlacement(pt);
  };

  const handleCanvasPointerMove = (
    e: React.PointerEvent<SVGSVGElement>
  ) => {
    const pan = panSessionRef.current;
    if (pan && pan.active) {
      const dxPx = e.clientX - pan.startClientX;
      const dyPx = e.clientY - pan.startClientY;
      if (!pan.moved && Math.hypot(dxPx, dyPx) >= 5) {
        pan.moved = true;
        setIsPanning(true);
      }
      if (pan.moved && svgRef.current) {
        const rect = svgRef.current.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const { vbW, vbH } = activeViewBox;
          const svgAspect = vbW / vbH;
          const rectAspect = rect.width / rect.height;
          const renderW =
            rectAspect > svgAspect ? rect.height * svgAspect : rect.width;
          const renderH =
            rectAspect > svgAspect ? rect.height : rect.width / svgAspect;
          const worldDx = (dxPx / renderW) * vbW;
          const worldDy = (dyPx / renderH) * vbH;
          setViewState((prev) =>
            clampViewState(prev.scale, pan.startCx - worldDx, pan.startCy - worldDy)
          );
        }
      }
      return;
    }

    if (draggingVertexIdx !== null && canEditPolygon) {
      const pt = clientToNorm(e.clientX, e.clientY, 'polygon');
      if (!pt) return;
      setVertices((prev) =>
        prev.map((v, idx) => (idx === draggingVertexIdx ? pt : v))
      );
      setPolygonDirty(true);
    } else if (draggingDeviceId && canEditSensors) {
      const pt = clientToNorm(e.clientX, e.clientY, 'device');
      if (!pt) return;
      setWestMeterDraft(null);
      setNorthMeterDraft(null);
      setDeviceDrafts((prev) => ({ ...prev, [draggingDeviceId]: pt }));
      setDevicesDirty(true);
    }
  };

  const handleCanvasPointerUp = (e?: React.PointerEvent<SVGSVGElement>) => {
    const pan = panSessionRef.current;
    if (pan && pan.active) {
      panSessionRef.current = null;
      setIsPanning(false);
      if (!pan.moved && pan.downNorm) {
        applyCanvasPlacement(pan.downNorm);
      }
    }
    if (e && svgRef.current) {
      try {
        if (svgRef.current.hasPointerCapture?.(e.pointerId)) {
          svgRef.current.releasePointerCapture(e.pointerId);
        }
      } catch {
      }
    }
    setDraggingVertexIdx(null);
    setDraggingDeviceId(null);
  };

  const handleUndoVertex = () => {
    if (!canEditPolygon || vertices.length === 0) return;
    setVertices((prev) => prev.slice(0, -1));
    setSelectedVertexIdx((prev) =>
      prev !== null && prev >= vertices.length - 1 ? null : prev
    );
    setPolygonDirty(true);
  };

  const handleDeleteSelectedVertex = () => {
    if (
      !canEditPolygon ||
      selectedVertexIdx === null ||
      selectedVertexIdx < 0 ||
      selectedVertexIdx >= vertices.length
    ) {
      return;
    }
    setVertices((prev) => prev.filter((_, idx) => idx !== selectedVertexIdx));
    setSelectedVertexIdx(null);
    setPolygonDirty(true);
  };

  const handleClearPolygon = () => {
    if (!canEditPolygon || vertices.length === 0) return;
    if (!window.confirm(t.polygonEditor.clearVerticesConfirm)) return;
    setVertices([]);
    setSelectedVertexIdx(null);
    setPolygonDirty(true);
  };

  const handleApplySampleRect = () => {
    if (!canEditPolygon) return;
    setVertices([
      { x: 0.25, y: 0.25 },
      { x: 0.75, y: 0.25 },
      { x: 0.75, y: 0.75 },
      { x: 0.25, y: 0.75 },
    ]);
    setSelectedVertexIdx(null);
    setPolygonDirty(true);
  };

  const handleApplyPreset = () => {
    if (!canEditPolygon || !matchedPreset) return;
    setVertices(matchedPreset.boundaryPolygon.map((pt) => ({ ...pt })));
    setSelectedVertexIdx(null);
    setPolygonDirty(true);
  };

  const handleSavePolygon = async () => {
    if (!canEditPolygon || !room || !validation.valid) return;
    try {
      await updateRoomMutation.mutateAsync({
        id: room.id,
        body: { boundaryPolygon: vertices },
      });
      polygonDirtyRef.current = false;
      setPolygonDirty(false);
      pushToast({
        title: t.polygonEditor.savedPolygonToast,
        message: '',
        variant: 'success',
      });
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? getFriendlyErrorMessage(err.code, err.httpStatus, locale)
          : t.errors[9999];
      pushToast({
        title: t.alerts.actionFailedTitle,
        message: msg,
        variant: 'danger',
      });
    }
  };

  const handleSaveSensors = async () => {
    if (!canEditSensors || !room || roomDevices.length === 0) return;
    const pendingDevices = roomDevices.filter((dev) => {
      const draft = deviceDrafts[dev.id];
      return Boolean(draft && (dev.posX !== draft.x || dev.posY !== draft.y));
    });
    if (vertices.length >= 3) {
      const outsideCount = pendingDevices.filter((dev) => {
        const draft = deviceDrafts[dev.id];
        return draft ? !isPointInPolygon(draft, vertices) : false;
      }).length;
      if (
        outsideCount > 0 &&
        !window.confirm(t.polygonEditor.outsideSensorsConfirm(outsideCount))
      ) {
        return;
      }
    }
    try {
      const updates: Promise<DeviceResponse>[] = pendingDevices.map((dev) => {
        const draft = deviceDrafts[dev.id]!;
        return updateDeviceMutation.mutateAsync({
          id: dev.id,
          body: {
            roomId: room.id,
            zoneId: dev.zoneId,
            posX: draft.x,
            posY: draft.y,
          },
        });
      });
      await Promise.all(updates);
      setDevicesDirty(false);
      pushToast({
        title: t.polygonEditor.savedSensorsToast,
        message: '',
        variant: 'success',
      });
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? getFriendlyErrorMessage(err.code, err.httpStatus, locale)
          : t.errors[9999];
      pushToast({
        title: t.alerts.actionFailedTitle,
        message: msg,
        variant: 'danger',
      });
    }
  };

  const handleConfirmExit = useCallback(() => {
    setExitDialogOpen(false);
    setPolygonDirty(false);
    setDevicesDirty(false);
    if (typeof document !== 'undefined' && document.fullscreenElement) {
      void document.exitFullscreen?.();
    }
    setIsFullscreen(false);
    if (typeof window !== 'undefined' && window.history.length > 1) {
      router.back();
    } else {
      router.push('/admin/rooms');
    }
  }, [router]);

  const selectedDevice = useMemo(
    () => roomDevices.find((d) => d.id === selectedDeviceId) ?? null,
    [roomDevices, selectedDeviceId]
  );

  const selectedDraftPos = selectedDeviceId
    ? deviceDrafts[selectedDeviceId]
    : undefined;

  const selectedRoomLocal = useMemo(
    () =>
      selectedDraftPos
        ? normalizedToRoomLocalMeters(selectedDraftPos, vertices)
        : null,
    [selectedDraftPos, vertices]
  );

  const selectedFloorMeters = useMemo(
    () => (selectedDraftPos ? normalizedToFloorMeters(selectedDraftPos) : null),
    [selectedDraftPos]
  );

  const selectedWallDistances = useMemo(
    () =>
      selectedDraftPos
        ? computeRoomWallDistancesMeters(selectedDraftPos, vertices)
        : null,
    [selectedDraftPos, vertices]
  );

  const draggingDevice = useMemo(
    () =>
      draggingDeviceId
        ? roomDevices.find((d) => d.id === draggingDeviceId) ?? null
        : null,
    [draggingDeviceId, roomDevices]
  );

  const draggingWallDistances = useMemo(() => {
    if (!draggingDeviceId) return null;
    const pos = deviceDrafts[draggingDeviceId];
    if (!pos) return null;
    return computeRoomWallDistancesMeters(pos, vertices);
  }, [draggingDeviceId, deviceDrafts, vertices]);

  const peerAlignmentLines = useMemo(() => {
    if (!draggingDeviceId) return [];
    const activePos = deviceDrafts[draggingDeviceId];
    if (!activePos) return [];
    const lines: Array<{
      key: string;
      x1: number;
      y1: number;
      x2: number;
      y2: number;
    }> = [];
    for (const dev of roomDevices) {
      if (dev.id === draggingDeviceId) continue;
      const other = deviceDrafts[dev.id];
      if (!other) continue;
      if (
        Math.abs(other.x - activePos.x) * TQB_BUILDING_WIDTH_M <=
        PEER_ALIGN_THRESHOLD_M
      ) {
        lines.push({
          key: `peer-x-${dev.id}`,
          x1: activePos.x * SVG_W,
          y1: activePos.y * SVG_H,
          x2: other.x * SVG_W,
          y2: other.y * SVG_H,
        });
      }
      if (
        Math.abs(other.y - activePos.y) * TQB_BUILDING_DEPTH_M <=
        PEER_ALIGN_THRESHOLD_M
      ) {
        lines.push({
          key: `peer-y-${dev.id}`,
          x1: activePos.x * SVG_W,
          y1: activePos.y * SVG_H,
          x2: other.x * SVG_W,
          y2: other.y * SVG_H,
        });
      }
    }
    return lines;
  }, [draggingDeviceId, deviceDrafts, roomDevices]);

  const hoveredDevice = useMemo(
    () =>
      hoveredDeviceId && !draggingDeviceId
        ? roomDevices.find((d) => d.id === hoveredDeviceId) ?? null
        : null,
    [hoveredDeviceId, draggingDeviceId, roomDevices]
  );

  const formatDirectionalSummary = useCallback(
    (pt: Point2D): string => {
      const local = normalizedToRoomLocalMeters(pt, vertices);
      if (local) {
        return `${t.polygonEditor.westShort} ${formatNumber(
          local.localXM,
          1,
          'm',
          locale
        )} · ${t.polygonEditor.northShort} ${formatNumber(
          local.localYM,
          1,
          'm',
          locale
        )}`;
      }
      const fl = normalizedToFloorMeters(pt);
      return `${t.polygonEditor.westShort} ${formatNumber(
        fl.x,
        1,
        'm',
        locale
      )} · ${t.polygonEditor.northShort} ${formatNumber(
        fl.y,
        1,
        'm',
        locale
      )}`;
    },
    [vertices, t, locale]
  );

  const currentWestM = selectedRoomLocal
    ? selectedRoomLocal.localXM
    : (selectedFloorMeters?.x ?? 0);
  const currentNorthM = selectedRoomLocal
    ? selectedRoomLocal.localYM
    : (selectedFloorMeters?.y ?? 0);

  const handleWestMetersChange = (raw: string) => {
    if (!selectedDevice) return;
    setWestMeterDraft(raw);
    if (isIntermediateDecimal(raw)) {
      return;
    }
    const parsed = Number.parseFloat(raw);
    if (!Number.isFinite(parsed)) {
      return;
    }
    const nextPt = polyBounds
      ? roomLocalMetersToNormalized(parsed, currentNorthM, vertices)
      : floorMetersToNormalized({ x: parsed, y: currentNorthM });
    setDeviceDrafts((prev) => ({ ...prev, [selectedDevice.id]: nextPt }));
    setDevicesDirty(true);
  };

  const handleNorthMetersChange = (raw: string) => {
    if (!selectedDevice) return;
    setNorthMeterDraft(raw);
    if (isIntermediateDecimal(raw)) {
      return;
    }
    const parsed = Number.parseFloat(raw);
    if (!Number.isFinite(parsed)) {
      return;
    }
    const nextPt = polyBounds
      ? roomLocalMetersToNormalized(currentWestM, parsed, vertices)
      : floorMetersToNormalized({ x: currentWestM, y: parsed });
    setDeviceDrafts((prev) => ({ ...prev, [selectedDevice.id]: nextPt }));
    setDevicesDirty(true);
  };

  if (!canManage) {
    return (
      <div className="space-y-6">
        <PageHeader
          title={t.polygonEditor.breadcrumbRooms}
          breadcrumb={[
            { label: t.polygonEditor.breadcrumbRooms, href: '/admin/rooms' },
          ]}
        />
        <ForbiddenState />
      </div>
    );
  }

  if (roomQuery.isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-14 w-1/2 rounded-surface" />
        <Skeleton className="h-[520px] w-full rounded-surface" />
      </div>
    );
  }

  if (roomQuery.isError || !room) {
    return (
      <div className="space-y-6">
        <PageHeader
          title={t.polygonEditor.breadcrumbRooms}
          breadcrumb={[
            { label: t.polygonEditor.breadcrumbRooms, href: '/admin/rooms' },
          ]}
        />
        <ErrorBanner
          message={t.polygonEditor.loadError}
          onRetry={() => void roomQuery.refetch()}
        />
      </div>
    );
  }

  const areaString =
    parsedRoom.areaM2 !== null
      ? formatMetrics.area(parsedRoom.areaM2, locale)
      : null;

  const polygonPointsString = vertices
    .map((pt) => `${(pt.x * SVG_W).toFixed(1)},${(pt.y * SVG_H).toFixed(1)}`)
    .join(' ');

  const invScale = 1 / viewState.scale;
  const { vbX, vbY, vbW, vbH } = activeViewBox;

  const renderDimensionPill = (
    testId: string,
    x: number,
    y: number,
    label: string,
    toneColor: string
  ) => {
    const fontSize = 11.5 * invScale;
    const pillH = 20 * invScale;
    const pillW = Math.max(54 * invScale, (label.length * 6.6 + 14) * invScale);
    const clampedX = Math.max(
      vbX + pillW / 2 + 6 * invScale,
      Math.min(vbX + vbW - pillW / 2 - 6 * invScale, x)
    );
    const clampedY = Math.max(
      vbY + pillH / 2 + 6 * invScale,
      Math.min(vbY + vbH - pillH / 2 - 6 * invScale, y)
    );
    return (
      <g key={testId} data-testid={testId}>
        <rect
          x={clampedX - pillW / 2}
          y={clampedY - pillH / 2}
          width={pillW}
          height={pillH}
          rx={4 * invScale}
          fill="#FFFFFF"
          fillOpacity={0.96}
          stroke={toneColor}
          strokeWidth={1.25 * invScale}
        />
        <text
          x={clampedX}
          y={clampedY + 4 * invScale}
          textAnchor="middle"
          fill={toneColor}
          fontSize={fontSize}
          fontWeight={600}
          style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}
        >
          {label}
        </text>
      </g>
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={t.polygonEditor.title(parsedRoom.code || parsedRoom.shortName)}
        subtitle={t.polygonEditor.floorInfo(room.floor, areaString)}
        breadcrumb={[
          { label: t.polygonEditor.breadcrumbRooms, href: '/admin/rooms' },
          { label: parsedRoom.code || parsedRoom.shortName },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="md"
              data-testid="polygon-exit-btn"
              onClick={() => setExitDialogOpen(true)}
            >
              <ArrowLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              {t.polygonEditor.exitButton}
            </Button>

            <div
              className="inline-flex h-9 items-center rounded-control border border-border-input bg-surface p-0.5"
              role="group"
            >
              <button
                type="button"
                disabled={!canEditPolygon}
                onClick={() => setMode('polygon')}
                className={`h-8 rounded-badge px-3 text-body transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                  mode === 'polygon'
                    ? 'bg-primary-soft font-semibold text-primary'
                    : 'font-medium text-ink-muted hover:text-ink'
                }`}
              >
                {t.polygonEditor.modeDraw}
              </button>
              <button
                type="button"
                disabled={!canEditSensors}
                onClick={() => setMode('device')}
                className={`h-8 rounded-badge px-3 text-body transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                  mode === 'device'
                    ? 'bg-primary-soft font-semibold text-primary'
                    : 'font-medium text-ink-muted hover:text-ink'
                }`}
              >
                {t.polygonEditor.modeSensors}
              </button>
            </div>

            {mode === 'polygon' ? (
              <Button
                variant="primary"
                size="md"
                disabled={
                  !canEditPolygon ||
                  !validation.valid ||
                  updateRoomMutation.isPending
                }
                onClick={handleSavePolygon}
              >
                {updateRoomMutation.isPending
                  ? t.polygonEditor.savingPolygon
                  : t.polygonEditor.savePolygon}
              </Button>
            ) : (
              <Button
                variant="primary"
                size="md"
                disabled={
                  !canEditSensors ||
                  !devicesDirty ||
                  updateDeviceMutation.isPending
                }
                onClick={handleSaveSensors}
              >
                {updateDeviceMutation.isPending
                  ? t.common.saving
                  : t.polygonEditor.saveSensors}
              </Button>
            )}
          </div>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-surface border border-border-base bg-surface px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          {matchedPreset && (
            <Button
              variant="secondary"
              size="sm"
              disabled={!canEditPolygon}
              onClick={handleApplyPreset}
            >
              {t.polygonEditor.presetButton}
            </Button>
          )}
          <Button
            variant="secondary"
            size="sm"
            disabled={!canEditPolygon}
            onClick={handleApplySampleRect}
          >
            {t.polygonEditor.rectButton}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={!canEditPolygon || vertices.length === 0}
            onClick={handleUndoVertex}
          >
            {t.polygonEditor.undoVertex}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={
              !canEditPolygon ||
              selectedVertexIdx === null ||
              selectedVertexIdx >= vertices.length
            }
            onClick={handleDeleteSelectedVertex}
          >
            {t.polygonEditor.deleteSelectedVertex}
          </Button>
          <Button
            variant="danger"
            size="sm"
            disabled={!canEditPolygon || vertices.length === 0}
            onClick={handleClearPolygon}
          >
            {t.polygonEditor.clearVertices}
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-body text-ink">
          <label className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={showOtherRooms}
              onChange={(e) => setShowOtherRooms(e.target.checked)}
              className="h-4 w-4 rounded-badge border-border-input accent-primary"
            />
            <span>{t.polygonEditor.otherRoomsToggle}</span>
          </label>
          <label className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={snapGrid}
              onChange={(e) => setSnapGrid(e.target.checked)}
              className="h-4 w-4 rounded-badge border-border-input accent-primary"
            />
            <span>{t.polygonEditor.snapGridToggle}</span>
          </label>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div
          ref={canvasFrameRef}
          data-testid="polygon-canvas-frame"
          data-fullscreen={isFullscreen ? 'true' : 'false'}
          className={
            isFullscreen
              ? 'fixed inset-0 z-50 flex flex-col bg-surface p-4'
              : 'rounded-surface border border-border-base bg-surface p-3 lg:col-span-8'
          }
        >
          <div
            className={`relative overflow-hidden rounded-control border border-border-base bg-[#F4F6F8] ${
              isFullscreen ? 'flex flex-1 items-center justify-center' : ''
            }`}
          >
            <div className="pointer-events-none absolute inset-x-2.5 top-2.5 z-20 flex flex-nowrap items-center justify-between gap-1.5">
              {isFullscreen ? (
                <button
                  type="button"
                  onClick={() => setExitDialogOpen(true)}
                  className="pointer-events-auto flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[4px] border border-[#C9D0D6] bg-[#FFFFFF]/95 px-2.5 text-caption font-medium text-ink shadow-overlay backdrop-blur-sm transition-colors hover:bg-page"
                >
                  <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  <span>{t.polygonEditor.exitButton}</span>
                </button>
              ) : (
                <div />
              )}

              {toolbarExpanded ? (
                <div className="pointer-events-auto ml-auto flex shrink-0 flex-nowrap items-center gap-1.5">
                  <div
                    title={`${t.polygonEditor.northShort.toUpperCase()} · 76×57m · ${viewState.scale.toFixed(2)}x`}
                    className="hidden h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[4px] border border-[#C9D0D6] bg-[#FFFFFF]/95 px-2 font-mono text-caption text-ink-muted shadow-overlay backdrop-blur-sm sm:flex"
                  >
                    <span className="font-medium text-ink">
                      {t.polygonEditor.northShort.toUpperCase()}
                    </span>
                    <span>·</span>
                    <span>76×57m</span>
                    <span>·</span>
                    <span
                      data-testid="polygon-zoom-scale"
                      className="text-primary tabular-nums"
                    >
                      {viewState.scale.toFixed(2)}x
                    </span>
                  </div>

                  <div
                    role="group"
                    aria-label={t.polygonEditor.toolbarLabel}
                    className="flex shrink-0 flex-nowrap items-center overflow-hidden rounded-[4px] border border-[#C9D0D6] bg-[#FFFFFF] shadow-overlay"
                  >
                    <button
                      type="button"
                      data-testid="polygon-zoom-out"
                      onClick={() => handleZoomByStep(-ZOOM_BUTTON_STEP)}
                      disabled={viewState.scale <= MIN_ZOOM + 0.001}
                      aria-label={t.polygonEditor.zoomOut}
                      title={t.polygonEditor.zoomOut}
                      className="flex h-8 w-8 shrink-0 items-center justify-center border-r border-border-base text-ink transition-colors hover:bg-page disabled:opacity-40"
                    >
                      <Minus className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      data-testid="polygon-zoom-in"
                      onClick={() => handleZoomByStep(ZOOM_BUTTON_STEP)}
                      disabled={viewState.scale >= MAX_ZOOM - 0.001}
                      aria-label={t.polygonEditor.zoomIn}
                      title={t.polygonEditor.zoomIn}
                      className="flex h-8 w-8 shrink-0 items-center justify-center border-r border-border-base text-ink transition-colors hover:bg-page disabled:opacity-40"
                    >
                      <Plus className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      data-testid="polygon-zoom-fit"
                      onClick={handleFitRoom}
                      aria-label={t.polygonEditor.fitRoomView}
                      title={t.polygonEditor.fitRoomView}
                      className="flex h-8 w-8 shrink-0 items-center justify-center border-r border-border-base text-ink transition-colors hover:bg-page"
                    >
                      <Scan className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      data-testid="polygon-zoom-reset"
                      onClick={handleResetView}
                      aria-label={t.polygonEditor.resetView}
                      title={t.polygonEditor.resetView}
                      className="flex h-8 w-8 shrink-0 items-center justify-center border-r border-border-base text-ink transition-colors hover:bg-page"
                    >
                      <RotateCcw className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      data-testid="polygon-fullscreen-toggle"
                      onClick={() => void handleToggleFullscreen()}
                      aria-label={
                        isFullscreen
                          ? t.polygonEditor.fullscreenExit
                          : t.polygonEditor.fullscreenEnter
                      }
                      title={
                        isFullscreen
                          ? t.polygonEditor.fullscreenExit
                          : t.polygonEditor.fullscreenEnter
                      }
                      className="flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap border-r border-border-base px-2.5 text-caption font-medium text-primary transition-colors hover:bg-page"
                    >
                      {isFullscreen ? (
                        <>
                          <Minimize2 className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                          <span className="hidden xl:inline">
                            {t.polygonEditor.fullscreenExit}
                          </span>
                        </>
                      ) : (
                        <>
                          <Maximize2 className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                          <span className="hidden xl:inline">
                            {t.polygonEditor.fullscreenEnter}
                          </span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      data-testid="polygon-toolbar-toggle"
                      aria-expanded={true}
                      aria-label={t.polygonEditor.toolbarCollapse}
                      title={t.polygonEditor.toolbarCollapse}
                      onClick={() => setToolbarExpanded(false)}
                      className="flex h-8 w-8 shrink-0 items-center justify-center text-ink-muted transition-colors hover:bg-page hover:text-ink"
                    >
                      <ChevronUp className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  data-testid="polygon-toolbar-toggle"
                  aria-expanded={false}
                  aria-label={t.polygonEditor.toolbarExpand}
                  title={t.polygonEditor.toolbarExpand}
                  onClick={() => setToolbarExpanded(true)}
                  className="pointer-events-auto ml-auto flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[4px] border border-[#C9D0D6] bg-[#FFFFFF]/95 px-2.5 text-caption font-medium text-ink shadow-overlay backdrop-blur-sm transition-colors hover:bg-page"
                >
                  <SlidersHorizontal
                    className="h-3.5 w-3.5 text-primary"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span>{t.polygonEditor.toolbarLabel}</span>
                  <span
                    data-testid="polygon-zoom-scale"
                    className="font-mono text-primary tabular-nums"
                  >
                    {viewState.scale.toFixed(2)}x
                  </span>
                  <ChevronDown
                    className="h-3.5 w-3.5 text-ink-muted"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                </button>
              )}
            </div>

            <svg
              ref={svgRef}
              viewBox={`${vbX.toFixed(2)} ${vbY.toFixed(2)} ${vbW.toFixed(2)} ${vbH.toFixed(2)}`}
              preserveAspectRatio="xMidYMid meet"
              className={`block w-full select-none touch-none ${
                isFullscreen ? 'h-full' : ''
              } ${
                isPanning
                  ? 'cursor-grabbing'
                  : (mode === 'polygon' && canEditPolygon) ||
                      (mode === 'device' && canEditSensors)
                    ? 'cursor-crosshair'
                    : 'cursor-default'
              }`}
              data-testid="polygon-editor-canvas"
              data-zoom-scale={viewState.scale.toFixed(2)}
              onPointerDown={handleCanvasPointerDown}
              onPointerMove={handleCanvasPointerMove}
              onPointerUp={handleCanvasPointerUp}
              onPointerCancel={handleCanvasPointerUp}
              onPointerLeave={() => {
                if (
                  draggingVertexIdx === null &&
                  draggingDeviceId === null &&
                  !panSessionRef.current?.active
                ) {
                  handleCanvasPointerUp();
                }
              }}
            >
              <defs>
                <pattern
                  id="poly-editor-grid"
                  width={GRID_STEP_PX_X}
                  height={GRID_STEP_PX_Y}
                  patternUnits="userSpaceOnUse"
                >
                  <path
                    d={`M ${GRID_STEP_PX_X} 0 L 0 0 0 ${GRID_STEP_PX_Y}`}
                    fill="none"
                    stroke="#E8EDF1"
                    strokeWidth={0.8 * invScale}
                  />
                </pattern>
              </defs>

              <rect
                x={WORLD_MIN_X}
                y={WORLD_MIN_Y}
                width={WORLD_W}
                height={WORLD_H}
                fill="#F4F6F8"
              />

              <rect
                x={0}
                y={0}
                width={SVG_W}
                height={SVG_H}
                fill="#FFFFFF"
                stroke="#CBD5E1"
                strokeWidth={1.5 * invScale}
              />
              <rect
                x={0}
                y={0}
                width={SVG_W}
                height={SVG_H}
                fill="url(#poly-editor-grid)"
              />

              <g
                pointerEvents="none"
                fill="#64748B"
                fontSize={12 * invScale}
                fontWeight={600}
              >
                <text x={SVG_W / 2} y={-22} textAnchor="middle">
                  ↑ {t.polygonEditor.northShort.toUpperCase()}
                </text>
                <text x={SVG_W / 2} y={SVG_H + 34} textAnchor="middle">
                  ↓ {t.polygonEditor.southShort.toUpperCase()}
                </text>
                <text x={-36} y={SVG_H / 2 + 4} textAnchor="middle">
                  {t.polygonEditor.westShort.toUpperCase()}
                </text>
                <text x={SVG_W + 36} y={SVG_H / 2 + 4} textAnchor="middle">
                  {t.polygonEditor.eastShort.toUpperCase()}
                </text>
              </g>

              <image
                href={getFloorCadSvgPath(room.floor)}
                x={0}
                y={0}
                width={SVG_W}
                height={SVG_H}
                opacity={0.48}
                preserveAspectRatio="none"
              />

              {showOtherRooms &&
                siblingRooms.map((sib) => {
                  const pts = (sib.boundaryPolygon ?? [])
                    .map(
                      (pt) =>
                        `${(pt.x * SVG_W).toFixed(1)},${(
                          pt.y * SVG_H
                        ).toFixed(1)}`
                    )
                    .join(' ');
                  const cx =
                    (sib.boundaryPolygon ?? []).reduce((a, p) => a + p.x, 0) /
                    (sib.boundaryPolygon?.length || 1);
                  const cy =
                    (sib.boundaryPolygon ?? []).reduce((a, p) => a + p.y, 0) /
                    (sib.boundaryPolygon?.length || 1);
                  return (
                    <g key={sib.id}>
                      <polygon
                        points={pts}
                        fill="rgba(91, 103, 112, 0.08)"
                        stroke="#8C97A0"
                        strokeWidth={1.25 * invScale}
                      />
                      <text
                        x={cx * SVG_W}
                        y={cy * SVG_H + 4 * invScale}
                        textAnchor="middle"
                        fill="#5B6770"
                        fontSize={12 * invScale}
                        fontWeight={500}
                      >
                        {sib.code}
                      </text>
                    </g>
                  );
                })}

              {vertices.length >= 2 && (
                <polygon
                  points={polygonPointsString}
                  fill={validation.valid ? '#EDF3F7' : '#FBEEEE'}
                  fillOpacity={0.72}
                  stroke={validation.valid ? '#2F5D7C' : '#A33636'}
                  strokeWidth={2 * invScale}
                />
              )}

              {draggingDeviceId &&
                draggingWallDistances &&
                deviceDrafts[draggingDeviceId] && (() => {
                  const pos = deviceDrafts[draggingDeviceId]!;
                  const sx = pos.x * SVG_W;
                  const sy = pos.y * SVG_H;
                  const westX = draggingWallDistances.west.hitNorm.x * SVG_W;
                  const eastX = draggingWallDistances.east.hitNorm.x * SVG_W;
                  const northY = draggingWallDistances.north.hitNorm.y * SVG_H;
                  const southY = draggingWallDistances.south.hitNorm.y * SVG_H;
                  const guideColor = draggingWallDistances.inside
                    ? '#2F5D7C'
                    : '#A33636';
                  const tick = 5 * invScale;
                  const dash = `${5 * invScale} ${3.5 * invScale}`;
                  const westLabel = `${t.polygonEditor.westShort} ${formatNumber(
                    draggingWallDistances.west.distanceM,
                    1,
                    'm',
                    locale
                  )}`;
                  const eastLabel = `${t.polygonEditor.eastShort} ${formatNumber(
                    draggingWallDistances.east.distanceM,
                    1,
                    'm',
                    locale
                  )}`;
                  const northLabel = `${t.polygonEditor.northShort} ${formatNumber(
                    draggingWallDistances.north.distanceM,
                    1,
                    'm',
                    locale
                  )}`;
                  const southLabel = `${t.polygonEditor.southShort} ${formatNumber(
                    draggingWallDistances.south.distanceM,
                    1,
                    'm',
                    locale
                  )}`;

                  return (
                    <g
                      data-testid="sensor-alignment-guides"
                      pointerEvents="none"
                    >
                      {peerAlignmentLines.map((line) => (
                        <line
                          key={line.key}
                          x1={line.x1}
                          y1={line.y1}
                          x2={line.x2}
                          y2={line.y2}
                          stroke="#0F766E"
                          strokeWidth={1.25 * invScale}
                          strokeDasharray={`${3 * invScale} ${3 * invScale}`}
                          strokeOpacity={0.75}
                        />
                      ))}

                      <line
                        x1={westX}
                        y1={sy}
                        x2={eastX}
                        y2={sy}
                        stroke={guideColor}
                        strokeWidth={1.5 * invScale}
                        strokeDasharray={dash}
                      />
                      <line
                        x1={westX}
                        y1={sy - tick}
                        x2={westX}
                        y2={sy + tick}
                        stroke={guideColor}
                        strokeWidth={1.75 * invScale}
                      />
                      <line
                        x1={eastX}
                        y1={sy - tick}
                        x2={eastX}
                        y2={sy + tick}
                        stroke={guideColor}
                        strokeWidth={1.75 * invScale}
                      />

                      <line
                        x1={sx}
                        y1={northY}
                        x2={sx}
                        y2={southY}
                        stroke={guideColor}
                        strokeWidth={1.5 * invScale}
                        strokeDasharray={dash}
                      />
                      <line
                        x1={sx - tick}
                        y1={northY}
                        x2={sx + tick}
                        y2={northY}
                        stroke={guideColor}
                        strokeWidth={1.75 * invScale}
                      />
                      <line
                        x1={sx - tick}
                        y1={southY}
                        x2={sx + tick}
                        y2={southY}
                        stroke={guideColor}
                        strokeWidth={1.75 * invScale}
                      />

                      {renderDimensionPill(
                        'guide-dist-west',
                        (westX + sx) * 0.5,
                        sy - 16 * invScale,
                        westLabel,
                        guideColor
                      )}
                      {renderDimensionPill(
                        'guide-dist-east',
                        (sx + eastX) * 0.5,
                        sy - 16 * invScale,
                        eastLabel,
                        guideColor
                      )}
                      {renderDimensionPill(
                        'guide-dist-north',
                        sx + 38 * invScale,
                        (northY + sy) * 0.5,
                        northLabel,
                        guideColor
                      )}
                      {renderDimensionPill(
                        'guide-dist-south',
                        sx + 38 * invScale,
                        (sy + southY) * 0.5,
                        southLabel,
                        guideColor
                      )}

                      {draggingDevice &&
                        renderDimensionPill(
                          'guide-drag-device',
                          sx,
                          sy + 24 * invScale,
                          draggingDevice.hardwareId,
                          '#1F2933'
                        )}
                    </g>
                  );
                })()}

              {mode === 'polygon' &&
                vertices.map((pt, idx) => {
                  const sx = pt.x * SVG_W;
                  const sy = pt.y * SVG_H;
                  const isVertexSelected = selectedVertexIdx === idx;
                  return (
                    <g
                      key={`v-${idx}`}
                      className={canEditPolygon ? 'cursor-grab' : undefined}
                      onPointerDown={(e) => {
                        if (!canEditPolygon) return;
                        e.stopPropagation();
                        setSelectedVertexIdx(idx);
                        setDraggingVertexIdx(idx);
                        try {
                          svgRef.current?.setPointerCapture?.(e.pointerId);
                        } catch {
                        }
                      }}
                    >
                      <circle
                        cx={sx}
                        cy={sy}
                        r={(isVertexSelected ? 13 : 11) * invScale}
                        fill={isVertexSelected ? '#EDF3F7' : '#FFFFFF'}
                        stroke={validation.valid ? '#2F5D7C' : '#A33636'}
                        strokeWidth={(isVertexSelected ? 3 : 2) * invScale}
                      />
                      <text
                        x={sx}
                        y={sy + 4 * invScale}
                        textAnchor="middle"
                        fill="#1F2933"
                        fontSize={12 * invScale}
                        fontWeight={600}
                      >
                        {idx + 1}
                      </text>
                    </g>
                  );
                })}

              {roomDevices.map((dev) => {
                const pos = deviceDrafts[dev.id];
                if (!pos) return null;
                const sx = pos.x * SVG_W;
                const sy = pos.y * SVG_H;
                const isSelected = dev.id === selectedDeviceId;
                const isHovered = dev.id === hoveredDeviceId;
                const inside =
                  vertices.length < 3 || isPointInPolygon(pos, vertices);
                const pinFill = !inside
                  ? '#A33636'
                  : isSelected
                    ? '#2F5D7C'
                    : '#5B6770';
                return (
                  <g
                    key={dev.id}
                    data-testid={`polygon-sensor-pin-${dev.id}`}
                    role="button"
                    tabIndex={0}
                    aria-label={`${dev.name} (${dev.hardwareId})`}
                    className={
                      canEditSensors && mode === 'device'
                        ? 'cursor-grab outline-none'
                        : 'cursor-pointer outline-none'
                    }
                    onPointerEnter={() => setHoveredDeviceId(dev.id)}
                    onPointerLeave={() =>
                      setHoveredDeviceId((cur) => (cur === dev.id ? null : cur))
                    }
                    onFocus={() => setHoveredDeviceId(dev.id)}
                    onBlur={() =>
                      setHoveredDeviceId((cur) => (cur === dev.id ? null : cur))
                    }
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      setSelectedDeviceId(dev.id);
                      if (mode === 'device' && canEditSensors) {
                        setDraggingDeviceId(dev.id);
                        try {
                          svgRef.current?.setPointerCapture?.(e.pointerId);
                        } catch {
                        }
                      }
                    }}
                  >
                    <circle
                      cx={sx}
                      cy={sy}
                      r={14 * invScale}
                      fill="transparent"
                    />
                    {(isSelected || isHovered) && (
                      <circle
                        cx={sx}
                        cy={sy}
                        r={12 * invScale}
                        fill={pinFill}
                        fillOpacity={0.2}
                      />
                    )}
                    <circle
                      cx={sx}
                      cy={sy}
                      r={(isSelected || isHovered ? 8 : 6.5) * invScale}
                      fill={pinFill}
                      stroke="#FFFFFF"
                      strokeWidth={2 * invScale}
                    />
                  </g>
                );
              })}

              {hoveredDevice &&
                deviceDrafts[hoveredDevice.id] && (() => {
                  const pos = deviceDrafts[hoveredDevice.id]!;
                  const sx = pos.x * SVG_W;
                  const sy = pos.y * SVG_H;
                  const titleText = hoveredDevice.hardwareId;
                  const subText = formatDirectionalSummary(pos);
                  const maxChars = Math.max(titleText.length, subText.length);
                  const boxW = Math.max(
                    130 * invScale,
                    (maxChars * 6.8 + 20) * invScale
                  );
                  const boxH = 38 * invScale;
                  const placeBelow = sy - boxH - 16 * invScale < vbY + 8 * invScale;
                  const boxY = placeBelow
                    ? sy + 14 * invScale
                    : sy - boxH - 14 * invScale;
                  const boxX = Math.max(
                    vbX + 8 * invScale,
                    Math.min(vbX + vbW - boxW - 8 * invScale, sx - boxW / 2)
                  );
                  return (
                    <g
                      data-testid="polygon-sensor-hover-label"
                      pointerEvents="none"
                    >
                      <rect
                        x={boxX}
                        y={boxY}
                        width={boxW}
                        height={boxH}
                        rx={5 * invScale}
                        fill="#1F2933"
                        fillOpacity={0.95}
                      />
                      <text
                        x={boxX + boxW / 2}
                        y={boxY + 15 * invScale}
                        textAnchor="middle"
                        fill="#FFFFFF"
                        fontSize={11.5 * invScale}
                        fontWeight={600}
                        style={{
                          fontFamily:
                            'ui-monospace, SFMono-Regular, Menlo, monospace',
                        }}
                      >
                        {titleText}
                      </text>
                      <text
                        x={boxX + boxW / 2}
                        y={boxY + 30 * invScale}
                        textAnchor="middle"
                        fill="#CBD5E1"
                        fontSize={10.5 * invScale}
                        fontWeight={500}
                      >
                        {subText}
                      </text>
                    </g>
                  );
                })()}
            </svg>
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-caption text-ink-muted tabular-nums">
            <span>{t.polygonEditor.hoverSensorHint}</span>
            <span>
              {formatNumber(TQB_BUILDING_WIDTH_M, 0, undefined, locale)} ×{' '}
              {formatNumber(TQB_BUILDING_DEPTH_M, 1, 'm', locale)}
            </span>
          </div>
        </div>

        <aside className="space-y-4 lg:col-span-4">
          <div className="rounded-surface border border-border-base bg-surface p-4 space-y-3">
            <StatusIndicator
              tone={validation.valid ? 'ok' : 'danger'}
              label={
                validation.valid
                  ? t.polygonEditor.validPolygon
                  : vertices.length < 3
                    ? t.polygonEditor.needThreeVertices
                    : t.polygonEditor.selfIntersecting
              }
            />

            <div className="grid grid-cols-3 gap-2 border-t border-border-base pt-3">
              <div>
                <p className="text-caption text-ink-muted">
                  {t.polygonEditor.statsVertices}
                </p>
                <p className="mt-0.5 text-body font-semibold text-ink tabular-nums">
                  {vertices.length}
                </p>
              </div>
              <div>
                <p className="text-caption text-ink-muted">
                  {t.polygonEditor.statsArea}
                </p>
                <p className="mt-0.5 text-body font-semibold text-ink tabular-nums">
                  {formatMetrics.area(estimatedAreaM2, locale)}
                </p>
              </div>
              <div>
                <p className="text-caption text-ink-muted">
                  {t.polygonEditor.statsSize}
                </p>
                <p className="mt-0.5 text-body font-semibold text-ink tabular-nums">
                  {polyBounds
                    ? `${formatNumber(
                        polyBounds.widthM,
                        1,
                        undefined,
                        locale
                      )} × ${formatNumber(polyBounds.depthM, 1, 'm', locale)}`
                    : '--'}
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-surface border border-border-base bg-surface p-4 space-y-3">
            <h2 className="text-body font-semibold text-ink">
              {t.polygonEditor.sensorsPanelTitle} ({roomDevices.length})
            </h2>

            {devicesQuery.isError ? (
              <ErrorBanner
                message={t.polygonEditor.devicesLoadError}
                onRetry={() => void devicesQuery.refetch()}
              />
            ) : roomDevices.length === 0 ? (
              <EmptyState title={t.polygonEditor.noDevicesInRoom} />
            ) : (
              <div className="max-h-[300px] space-y-2 overflow-y-auto pr-0.5">
                {roomDevices.map((dev) => {
                  const draft = deviceDrafts[dev.id];
                  const isSelected = dev.id === selectedDeviceId;
                  const inside =
                    !draft ||
                    vertices.length < 3 ||
                    isPointInPolygon(draft, vertices);

                  return (
                    <button
                      key={dev.id}
                      type="button"
                      onPointerEnter={() => setHoveredDeviceId(dev.id)}
                      onPointerLeave={() =>
                        setHoveredDeviceId((cur) => (cur === dev.id ? null : cur))
                      }
                      onClick={() => {
                        setSelectedDeviceId(dev.id);
                        if (canEditSensors) {
                          setMode('device');
                        }
                      }}
                      className={`w-full rounded-control border px-3 py-2.5 text-left transition-colors ${
                        isSelected
                          ? 'border-primary bg-primary-soft'
                          : 'border-border-base bg-surface hover:bg-page'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-medium text-ink">
                          {dev.name}
                        </span>
                        <ConnectionBadge
                          online={dev.online}
                          connectionState={dev.connectionState}
                        />
                      </div>
                      <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-caption text-ink-muted">
                        <span className="font-mono">{dev.hardwareId}</span>
                        {!draft ? (
                          <span>{t.polygonEditor.sensorUnplaced}</span>
                        ) : !inside ? (
                          <span className="text-status-danger">
                            {t.polygonEditor.sensorOutside}
                          </span>
                        ) : (
                          <span className="tabular-nums">
                            {formatDirectionalSummary(draft)}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {selectedDevice && (
              <div className="space-y-3 border-t border-border-base pt-3">
                <div className="grid grid-cols-2 gap-3">
                  <FormField
                    label={
                      polyBounds
                        ? t.polygonEditor.fromWestWallLabel
                        : t.polygonEditor.fromWestFloorLabel
                    }
                    htmlFor="poly-dev-x"
                    hint={t.polygonEditor.westToEastHint(
                      formatNumber(
                        polyBounds ? polyBounds.widthM : TQB_BUILDING_WIDTH_M,
                        1,
                        undefined,
                        locale
                      )
                    )}
                  >
                    <Input
                      id="poly-dev-x"
                      data-testid="polygon-sensor-west-input"
                      type="number"
                      step="any"
                      min={0}
                      max={
                        polyBounds
                          ? Number((polyBounds.widthM + 5).toFixed(1))
                          : TQB_BUILDING_WIDTH_M
                      }
                      disabled={!canEditSensors}
                      value={
                        westMeterDraft !== null
                          ? westMeterDraft
                          : selectedDraftPos
                            ? String(currentWestM)
                            : ''
                      }
                      onChange={(e) => handleWestMetersChange(e.target.value)}
                      onBlur={() => setWestMeterDraft(null)}
                    />
                  </FormField>

                  <FormField
                    label={
                      polyBounds
                        ? t.polygonEditor.fromNorthWallLabel
                        : t.polygonEditor.fromNorthFloorLabel
                    }
                    htmlFor="poly-dev-y"
                    hint={t.polygonEditor.northToSouthHint(
                      formatNumber(
                        polyBounds ? polyBounds.depthM : TQB_BUILDING_DEPTH_M,
                        1,
                        undefined,
                        locale
                      )
                    )}
                  >
                    <Input
                      id="poly-dev-y"
                      data-testid="polygon-sensor-north-input"
                      type="number"
                      step="any"
                      min={0}
                      max={
                        polyBounds
                          ? Number((polyBounds.depthM + 5).toFixed(1))
                          : TQB_BUILDING_DEPTH_M
                      }
                      disabled={!canEditSensors}
                      value={
                        northMeterDraft !== null
                          ? northMeterDraft
                          : selectedDraftPos
                            ? String(currentNorthM)
                            : ''
                      }
                      onChange={(e) => handleNorthMetersChange(e.target.value)}
                      onBlur={() => setNorthMeterDraft(null)}
                    />
                  </FormField>
                </div>

                {selectedWallDistances && selectedFloorMeters && (
                  <div
                    data-testid="polygon-sensor-wall-summary"
                    className="space-y-1.5 rounded-control border border-border-base bg-page px-3 py-2.5 text-caption tabular-nums"
                  >
                    <p className="font-medium text-ink">
                      {t.polygonEditor.wallDistancesTitle}
                    </p>
                    <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-ink">
                      <span>
                        ← {t.polygonEditor.westShort}:{' '}
                        <strong>
                          {formatNumber(
                            selectedWallDistances.west.distanceM,
                            1,
                            'm',
                            locale
                          )}
                        </strong>
                      </span>
                      <span>
                        {t.polygonEditor.eastShort}:{' '}
                        <strong>
                          {formatNumber(
                            selectedWallDistances.east.distanceM,
                            1,
                            'm',
                            locale
                          )}
                        </strong>{' '}
                        →
                      </span>
                      <span>
                        ↑ {t.polygonEditor.northShort}:{' '}
                        <strong>
                          {formatNumber(
                            selectedWallDistances.north.distanceM,
                            1,
                            'm',
                            locale
                          )}
                        </strong>
                      </span>
                      <span>
                        ↓ {t.polygonEditor.southShort}:{' '}
                        <strong>
                          {formatNumber(
                            selectedWallDistances.south.distanceM,
                            1,
                            'm',
                            locale
                          )}
                        </strong>
                      </span>
                    </div>
                    <p className="border-t border-border-subtle pt-1 text-ink-muted">
                      {t.polygonEditor.floorReferencePrefix}:{' '}
                      {t.polygonEditor.westShort}{' '}
                      {formatNumber(selectedFloorMeters.x, 1, 'm', locale)} ·{' '}
                      {t.polygonEditor.northShort}{' '}
                      {formatNumber(selectedFloorMeters.y, 1, 'm', locale)}
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        </aside>
      </div>

      <ModalDialog
        open={exitDialogOpen}
        title={t.polygonEditor.exitDialogTitle}
        description={
          isDirty
            ? t.polygonEditor.exitDialogDirtyMessage
            : t.polygonEditor.exitDialogCleanMessage
        }
        onClose={() => setExitDialogOpen(false)}
      >
        <div
          data-testid="polygon-exit-dialog"
          className="flex items-center justify-end gap-2 pt-2"
        >
          <Button
            variant="secondary"
            size="md"
            data-testid="polygon-exit-cancel-btn"
            onClick={() => setExitDialogOpen(false)}
          >
            {t.polygonEditor.exitCancel}
          </Button>
          <Button
            variant={isDirty ? 'danger' : 'primary'}
            size="md"
            data-testid="polygon-exit-confirm-btn"
            onClick={handleConfirmExit}
          >
            {t.polygonEditor.exitConfirm}
          </Button>
        </div>
      </ModalDialog>
    </div>
  );
}
