'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import {
  Button,
  ConnectionBadge,
  EmptyState,
  ErrorBanner,
  ForbiddenState,
  FormField,
  Input,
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
  getRoomBoundsMeters,
  normalizedToFloorMeters,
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

const SVG_W = 1000;
const SVG_H = Math.round(SVG_W * TQB_BUILDING_ASPECT_RATIO);
const GRID_STEP = 0.025;

function snapUnit(val: number, enabled: boolean): number {
  const clamped = Math.max(0, Math.min(1, val));
  if (!enabled) return Number(clamped.toFixed(4));
  return Number((Math.round(clamped / GRID_STEP) * GRID_STEP).toFixed(4));
}

export default function RoomPolygonEditorPage() {
  const params = useParams<{ id: string }>();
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
  const [deviceDrafts, setDeviceDrafts] = useState<Record<string, Point2D>>({});
  const [coordDraftX, setCoordDraftX] = useState<string>('');
  const [coordDraftY, setCoordDraftY] = useState<string>('');
  const [devicesDirty, setDevicesDirty] = useState(false);

  const [draggingVertexIdx, setDraggingVertexIdx] = useState<number | null>(
    null
  );
  const [draggingDeviceId, setDraggingDeviceId] = useState<string | null>(null);

  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    if (mode === 'polygon' && !canEditPolygon && canEditSensors) {
      setMode('device');
    } else if (mode === 'device' && !canEditSensors && canEditPolygon) {
      setMode('polygon');
    }
  }, [mode, canEditPolygon, canEditSensors]);

  useEffect(() => {
    if (!room) return;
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

  const selectedDraftPos = selectedDeviceId
    ? deviceDrafts[selectedDeviceId]
    : undefined;
  const selectedDraftX = selectedDraftPos?.x;
  const selectedDraftY = selectedDraftPos?.y;

  useEffect(() => {
    setCoordDraftX(
      selectedDraftX !== undefined ? String(selectedDraftX) : ''
    );
    setCoordDraftY(
      selectedDraftY !== undefined ? String(selectedDraftY) : ''
    );
  }, [selectedDeviceId, selectedDraftX, selectedDraftY]);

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

  const clientToNorm = (clientX: number, clientY: number): Point2D | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const nx = (clientX - rect.left) / rect.width;
    const ny = (clientY - rect.top) / rect.height;
    return {
      x: snapUnit(nx, snapGrid),
      y: snapUnit(ny, snapGrid),
    };
  };

  const handleCanvasPointerDown = (
    e: React.PointerEvent<SVGSVGElement>
  ) => {
    const pt = clientToNorm(e.clientX, e.clientY);
    if (!pt) return;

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
      setDeviceDrafts((prev) => ({ ...prev, [selectedDeviceId]: pt }));
      setDevicesDirty(true);
    }
  };

  const handleCanvasPointerMove = (
    e: React.PointerEvent<SVGSVGElement>
  ) => {
    const pt = clientToNorm(e.clientX, e.clientY);
    if (!pt) return;

    if (draggingVertexIdx !== null && canEditPolygon) {
      setVertices((prev) =>
        prev.map((v, idx) => (idx === draggingVertexIdx ? pt : v))
      );
      setPolygonDirty(true);
    } else if (draggingDeviceId && canEditSensors) {
      setDeviceDrafts((prev) => ({ ...prev, [draggingDeviceId]: pt }));
      setDevicesDirty(true);
    }
  };

  const handleCanvasPointerUp = (e?: React.PointerEvent<SVGSVGElement>) => {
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

  const selectedDevice = useMemo(
    () => roomDevices.find((d) => d.id === selectedDeviceId) ?? null,
    [roomDevices, selectedDeviceId]
  );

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

        <div className="rounded-surface border border-border-base bg-surface p-3 lg:col-span-8">
          <div className="relative overflow-hidden rounded-control border border-border-base bg-surface">
            <svg
              ref={svgRef}
              viewBox={`0 0 ${SVG_W} ${SVG_H}`}
              className={`block w-full select-none ${
                (mode === 'polygon' && canEditPolygon) ||
                (mode === 'device' && canEditSensors)
                  ? 'cursor-crosshair'
                  : 'cursor-default'
              }`}
              data-testid="polygon-editor-canvas"
              onPointerDown={handleCanvasPointerDown}
              onPointerMove={handleCanvasPointerMove}
              onPointerUp={handleCanvasPointerUp}
              onPointerCancel={handleCanvasPointerUp}
              onPointerLeave={() => {
                if (draggingVertexIdx === null && draggingDeviceId === null) {
                  handleCanvasPointerUp();
                }
              }}
            >
              <defs>
                <pattern
                  id="poly-editor-grid"
                  width={SVG_W * GRID_STEP}
                  height={SVG_H * (GRID_STEP / TQB_BUILDING_ASPECT_RATIO)}
                  patternUnits="userSpaceOnUse"
                >
                  <path
                    d={`M ${SVG_W * GRID_STEP} 0 L 0 0 0 ${
                      SVG_H * (GRID_STEP / TQB_BUILDING_ASPECT_RATIO)
                    }`}
                    fill="none"
                    stroke="#E3E7EA"
                    strokeWidth="0.8"
                  />
                </pattern>
              </defs>

              <rect x={0} y={0} width={SVG_W} height={SVG_H} fill="#FFFFFF" />
              <rect
                x={0}
                y={0}
                width={SVG_W}
                height={SVG_H}
                fill="url(#poly-editor-grid)"
              />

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
                        strokeWidth={1.25}
                      />
                      <text
                        x={cx * SVG_W}
                        y={cy * SVG_H + 4}
                        textAnchor="middle"
                        fill="#5B6770"
                        fontSize={12}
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
                  strokeWidth={2}
                />
              )}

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
                        r={isVertexSelected ? 13 : 11}
                        fill={isVertexSelected ? '#EDF3F7' : '#FFFFFF'}
                        stroke={validation.valid ? '#2F5D7C' : '#A33636'}
                        strokeWidth={isVertexSelected ? 3 : 2}
                      />
                      <text
                        x={sx}
                        y={sy + 4}
                        textAnchor="middle"
                        fill="#1F2933"
                        fontSize={12}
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
                    className={
                      canEditSensors && mode === 'device'
                        ? 'cursor-grab'
                        : undefined
                    }
                    onPointerDown={(e) => {
                      if (mode !== 'device') return;
                      e.stopPropagation();
                      setSelectedDeviceId(dev.id);
                      if (canEditSensors) {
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
                      r={isSelected ? 8 : 6}
                      fill={pinFill}
                      stroke="#FFFFFF"
                      strokeWidth={2}
                    />
                    <text
                      x={sx + 10}
                      y={sy + 4}
                      fill="#1F2933"
                      fontSize={12}
                      fontWeight={isSelected ? 600 : 500}
                    >
                      {dev.hardwareId}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-caption text-ink-muted tabular-nums">
            <span>
              {t.polygonEditor.westEdge} · {t.polygonEditor.northEdge}
            </span>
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
              <div className="space-y-2">
                {roomDevices.map((dev) => {
                  const draft = deviceDrafts[dev.id];
                  const isSelected = dev.id === selectedDeviceId;
                  const inside =
                    !draft ||
                    vertices.length < 3 ||
                    isPointInPolygon(draft, vertices);
                  const floorM = draft ? normalizedToFloorMeters(draft) : null;

                  return (
                    <button
                      key={dev.id}
                      type="button"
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
                            {formatNumber(floorM!.x, 1, undefined, locale)} ×{' '}
                            {formatNumber(floorM!.y, 1, 'm', locale)}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {selectedDevice && (
              <div className="grid grid-cols-2 gap-3 border-t border-border-base pt-3">
                <FormField
                  label={t.polygonEditor.coordXLabel}
                  htmlFor="poly-dev-x"
                >
                  <Input
                    id="poly-dev-x"
                    type="number"
                    step="0.01"
                    min={0}
                    max={1}
                    disabled={!canEditSensors}
                    value={coordDraftX}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setCoordDraftX(raw);
                      const trimmed = raw.trim();
                      if (trimmed === '' || trimmed.endsWith('.')) return;
                      const val = Number.parseFloat(trimmed);
                      if (!Number.isFinite(val)) return;
                      setDeviceDrafts((prev) => ({
                        ...prev,
                        [selectedDevice.id]: {
                          x: Math.max(0, Math.min(1, val)),
                          y: prev[selectedDevice.id]?.y ?? 0.5,
                        },
                      }));
                      setDevicesDirty(true);
                    }}
                    onBlur={() => {
                      const pos = deviceDrafts[selectedDevice.id];
                      setCoordDraftX(pos !== undefined ? String(pos.x) : '');
                    }}
                  />
                </FormField>

                <FormField
                  label={t.polygonEditor.coordYLabel}
                  htmlFor="poly-dev-y"
                >
                  <Input
                    id="poly-dev-y"
                    type="number"
                    step="0.01"
                    min={0}
                    max={1}
                    disabled={!canEditSensors}
                    value={coordDraftY}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setCoordDraftY(raw);
                      const trimmed = raw.trim();
                      if (trimmed === '' || trimmed.endsWith('.')) return;
                      const val = Number.parseFloat(trimmed);
                      if (!Number.isFinite(val)) return;
                      setDeviceDrafts((prev) => ({
                        ...prev,
                        [selectedDevice.id]: {
                          x: prev[selectedDevice.id]?.x ?? 0.5,
                          y: Math.max(0, Math.min(1, val)),
                        },
                      }));
                      setDevicesDirty(true);
                    }}
                    onBlur={() => {
                      const pos = deviceDrafts[selectedDevice.id];
                      setCoordDraftY(pos !== undefined ? String(pos.y) : '');
                    }}
                  />
                </FormField>
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
