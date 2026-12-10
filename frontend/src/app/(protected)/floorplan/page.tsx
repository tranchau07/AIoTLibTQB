'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useQueries, useQueryClient } from '@tanstack/react-query';
import {
  ArrowUpRight,
  ChevronRight,
  MapPin,
  X,
} from 'lucide-react';
import {
  TQB_ROOM_PRESETS,
  getFloorRoomPresets,
  resolveRoomPolygon,
  resolveRoomPreset,
  synthesizeAnonymousMicroZones,
  type AnonymousMicroZone,
} from '@/config/tqb-floorplan-presets';
import {
  DEFAULT_FLOORPLAN_CONFIG,
  TIMING_CONFIG,
  isAlertOpen,
  isAlertOverdue,
  resolveRoomHealthMatchesFilter,
  type ManagerStatusFilter,
} from '@/config/floorplan-hmi.config';
import {
  classifyWifiRssi,
  resolveRoomThresholds,
  type HeatmapLayerMetric,
} from '@/config/thresholds';
import { UI_TEXT_VI } from '@/messages/vi';
import { useFloorplanI18n, useI18n } from '@/i18n';
import {
  parseRoomDisplay,
  resolveDynamicFloors,
} from '@/lib/format/roomDisplay';
import { formatMetrics } from '@/lib/format/metrics';
import { isTelemetryStale } from '@/lib/format/datetime';
import { stompManager } from '@/lib/realtime/stomp-client';
import {
  isAlertInUserZones,
  useRoomTelemetryStream,
  useStompConnectionState,
} from '@/lib/realtime/use-room-stream';
import {
  CollapsibleSection,
  ConnectionBadge,
  EmptyState,
  ErrorBanner,
  ForbiddenState,
  GradeBadge,
  Skeleton,
  useToast,
} from '@/components/ui/primitives';
import {
  useAlertsQuery,
  useUpdateAlertWorkflowMutation,
} from '@/features/alerts/queries';
import { resolveAlertFloorplanTarget } from '@/features/alerts/navigation';
import { useAuthStore } from '@/features/auth/store';
import { roomsApi } from '@/features/rooms/api';
import {
  roomKeys,
  useRoomsQuery,
  useUpdateRoomFurnitureMutation,
} from '@/features/rooms/queries';
import { useDevicesQuery } from '@/features/devices/queries';
import {
  telemetryKeys,
  useRoomsLatestTelemetryQuery,
} from '@/features/telemetry/queries';
import { telemetryApi } from '@/features/telemetry/api';
import {
  FloorplanCanvas,
  extractLayerMetricValue,
  formatLayerMetricValue,
} from '@/features/floorplan/components/FloorplanCanvas';
import { AlertInspectorDrawer } from '@/features/floorplan/components/AlertInspectorDrawer';
import { FloorplanLegend } from '@/features/floorplan/components/FloorplanLegend';
import { FurnitureLayerEditor } from '@/features/floorplan/components/FurnitureLayerEditor';
import {
  FURNITURE_CATALOG,
  filterVisibleFurnitureItems,
} from '@/config/furniture-catalog';
import { formatRealtimeAlertAnnouncementVi } from '@/lib/floorplan/alertWorkflow';
import type { ViewportTransform } from '@/lib/floorplan/coords';
import {
  parseFloorplanUrlState,
  serializeFloorplanUrlState,
} from '@/lib/floorplan/deepLink';
import {
  createFurnitureHistory,
  pushFurnitureHistory,
  redoFurnitureHistory,
  undoFurnitureHistory,
  validateFurnitureLayout,
  type FurnitureHistoryState,
} from '@/lib/floorplan/furnitureGeometry';
import { computeVisualPolygonCenter } from '@/lib/floorplan/polygon';
import {
  evaluateRoomReliability,
  type RoomReliabilitySummary,
} from '@/lib/floorplan/reliability';
import {
  buildEventPlaybackFrames,
  computeOneHourDelta,
  computeTypicalDayFloorSnapshot,
  type FloorplanTimeMode,
  type OneHourDeltaResult,
} from '@/lib/floorplan/timeAnalysis';
import { computeRoomBlindspotRatio } from '@/lib/floorplan/weatherPalette';
import { ApiError, getFriendlyErrorMessage } from '@/lib/http/error-mapper';
import type {
  AlertResponse,
  AlertSeverity,
  AlertWorkflowUpdateRequest,
  BucketDataPoint,
  DeviceResponse,
  FurnitureItem,
  RoleName,
  RoomFurnitureResponse,
  RoomResponse,
  TelemetryResponse,
} from '@/types/api';

const DEFAULT_FLOOR_OPTIONS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

const SEVERITY_RANK: Record<AlertSeverity, number> = {
  CRITICAL: 4,
  HIGH: 3,
  MEDIUM: 2,
  LOW: 1,
};

const LAYER_OPTIONS: Array<{
  key: HeatmapLayerMetric;
  label: string;
  shortLabel: string;
  unitLabel: string;
}> = [
  {
    key: 'comfortScore',
    label: 'Điểm tiện nghi (LCS)',
    shortLabel: 'Điểm tiện nghi (LCS)',
    unitLabel: '0–100',
  },
  {
    key: 'noiseAvg',
    label: 'Độ ồn TB (LAeq)',
    shortLabel: 'Độ ồn',
    unitLabel: 'dBA',
  },
  {
    key: 'temperature',
    label: 'Nhiệt độ phòng',
    shortLabel: 'Nhiệt độ',
    unitLabel: '°C',
  },
  {
    key: 'humidity',
    label: 'Độ ẩm (Kho sách)',
    shortLabel: 'Độ ẩm',
    unitLabel: '%RH',
  },
  {
    key: 'lux',
    label: 'Độ rọi sáng',
    shortLabel: 'Ánh sáng',
    unitLabel: 'lux',
  },
  {
    key: 'co2',
    label: 'Nồng độ CO2',
    shortLabel: 'CO2',
    unitLabel: 'ppm',
  },
  {
    key: 'pm2_5',
    label: 'Bụi mịn PM2.5',
    shortLabel: 'PM2.5',
    unitLabel: 'µg/m³',
  },
  {
    key: 'wifiRssi',
    label: 'Sóng Wi-Fi (RSSI)',
    shortLabel: 'Wi-Fi RSSI',
    unitLabel: 'dBm',
  },
];

type StudyFilterMode = 'quiet' | 'group' | 'bright_cool' | 'multimedia';

type EffectiveRoleView = 'ADMIN' | 'LIBRARIAN' | 'MAINTENANCE' | 'USER';

function RoomStreamSubscriber({ roomId }: { roomId: string }) {

  if (roomId.startsWith('PRESET_')) return null;
  return <RoomStreamInner roomId={roomId} />;
}

function RoomStreamInner({ roomId }: { roomId: string }) {
  useRoomTelemetryStream(roomId);
  return null;
}

export default function FloorplanPage() {
  const { fp, locale } = useFloorplanI18n();
  const { t: messages } = useI18n();
  const { pushToast } = useToast();
  const [selectedFloor, setSelectedFloor] = useState<number>(
    DEFAULT_FLOORPLAN_CONFIG.defaultFloor
  );
  const [selectedLayer, setSelectedLayer] = useState<HeatmapLayerMetric>(
    DEFAULT_FLOORPLAN_CONFIG.defaultLayer
  );
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null);
  const [zoomedRoomId, setZoomedRoomId] = useState<string | null>(null);
  const [focusedDeviceId, setFocusedDeviceId] = useState<string | null>(null);
  const [selectedBayId, setSelectedBayId] = useState<string | null>(null);
  const [studyFilter, setStudyFilter] = useState<StudyFilterMode>('quiet');
  const [statusFilter, setStatusFilter] = useState<ManagerStatusFilter>('ALL');
  const [onlyExceedingThreshold, setOnlyExceedingThreshold] =
    useState<boolean>(false);
  const [telemetryHistoryState, setTelemetryHistoryState] = useState<
    Record<string, number[]>
  >({});
  const lastHistorySigRef = useRef<Map<string, string>>(new Map());
  const [showBlindspots, setShowBlindspots] = useState<boolean>(false);
  const [showReliabilityLayer, setShowReliabilityLayer] =
    useState<boolean>(false);
  const [onlyAssignedZones, setOnlyAssignedZones] = useState<boolean>(false);
  const [includeTqbArchitecturePresets, setIncludeTqbArchitecturePresets] =
    useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [timeMode, setTimeMode] = useState<FloorplanTimeMode>('live');
  const [typicalHour, setTypicalHour] = useState<number>(15);
  const [playbackIndex, setPlaybackIndex] = useState<number>(0);
  const [isPlaybackPlaying, setIsPlaybackPlaying] = useState<boolean>(false);
  const [viewportState, setViewportState] = useState<ViewportTransform>({
    scale: 1,
    tx: 0,
    ty: 0,
  });
  const [restoredInitialViewport, setRestoredInitialViewport] =
    useState<ViewportTransform | null>(null);
  const lastWrittenSearchRef = useRef<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [liveAlertAnnouncement, setLiveAlertAnnouncement] =
    useState<string>('');
  const [maxViewportHeightPx, setMaxViewportHeightPx] = useState<
    number | undefined
  >(undefined);
  const workspaceFullscreenRef = useRef<HTMLDivElement>(null);
  const [showFurnitureLayer, setShowFurnitureLayer] = useState<boolean>(true);
  const [furnitureOpacity, setFurnitureOpacity] = useState<number>(0.65);
  const [furnitureEditMode, setFurnitureEditMode] = useState<boolean>(false);
  const [snapFurnitureGrid, setSnapFurnitureGrid] = useState<boolean>(true);
  const [selectedFurnitureIds, setSelectedFurnitureIds] = useState<string[]>(
    []
  );
  const [furnitureHistoryByRoom, setFurnitureHistoryByRoom] = useState<
    Record<string, FurnitureHistoryState<FurnitureItem[]>>
  >({});
  const [furnitureDraftByRoom, setFurnitureDraftByRoom] = useState<
    Record<string, FurnitureItem[]>
  >({});
  const [furnitureConflictRoomId, setFurnitureConflictRoomId] = useState<
    string | null
  >(null);
  const [furnitureErrorMsg, setFurnitureErrorMsg] = useState<string | null>(
    null
  );

  const queryClient = useQueryClient();
  const capabilities = useAuthStore((s) => s.capabilities);
  const currentUser = useAuthStore((s) => s.user);
  const stompConnected = useStompConnectionState();

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => {
      clearInterval(id);
    };
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const updateMaxH = () => {
      const vh = window.innerHeight;
      if (!vh || vh <= 0) return;
      setMaxViewportHeightPx(
        Math.max(460, vh - (isFullscreen ? 56 : 240))
      );
    };
    updateMaxH();
    window.addEventListener('resize', updateMaxH);
    return () => {
      window.removeEventListener('resize', updateMaxH);
    };
  }, [isFullscreen]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleGlobalEscape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (furnitureEditMode) {
        if (selectedFurnitureIds.length > 0) {
          setSelectedFurnitureIds([]);
        } else {
          setFurnitureEditMode(false);
        }
        return;
      }
      if (zoomedRoomId || selectedRoomId || focusedDeviceId || selectedBayId) {
        setZoomedRoomId(null);
        setSelectedRoomId(null);
        setFocusedDeviceId(null);
        setSelectedBayId(null);
      }
    };
    window.addEventListener('keydown', handleGlobalEscape);
    return () => window.removeEventListener('keydown', handleGlobalEscape);
  }, [
    furnitureEditMode,
    selectedFurnitureIds.length,
    zoomedRoomId,
    selectedRoomId,
    focusedDeviceId,
    selectedBayId,
  ]);

  const handleToggleFullscreen = useCallback(async () => {
    try {
      if (typeof document === 'undefined') return;
      if (document.fullscreenElement) {
        await document.exitFullscreen?.();
        setIsFullscreen(false);
      } else if (workspaceFullscreenRef.current?.requestFullscreen) {
        await workspaceFullscreenRef.current.requestFullscreen();
        setIsFullscreen(true);
      }
    } catch {

    }
  }, []);

  const canViewFloorplan =
    capabilities.canViewFloorplan ||
    capabilities.canViewAlerts ||
    capabilities.canViewDevices ||
    capabilities.canManageRooms ||
    capabilities.isAdmin;

  const hasOperationalCapabilities =
    capabilities.isAdmin ||
    capabilities.isLibrarian ||
    capabilities.isZoneManager ||
    capabilities.isMaintenance ||
    capabilities.canViewAlerts ||
    capabilities.canViewDevices ||
    capabilities.canManageRooms ||
    capabilities.canManageDevices ||
    capabilities.canEditFurniture;

  const effectiveRole: EffectiveRoleView = useMemo(() => {
    if (capabilities.isAdmin) return 'ADMIN';
    if (
      capabilities.isMaintenance ||
      (capabilities.canManageDevices &&
        !capabilities.isLibrarian &&
        !capabilities.isZoneManager)
    ) {
      return 'MAINTENANCE';
    }
    if (
      capabilities.isLibrarian ||
      capabilities.isZoneManager ||
      hasOperationalCapabilities ||
      capabilities.isViewer
    ) {
      return 'LIBRARIAN';
    }
    return 'USER';
  }, [capabilities, hasOperationalCapabilities]);

  const isStudentView = effectiveRole === 'USER';
  const isMaintenanceView = effectiveRole === 'MAINTENANCE';
  const canEditFurnitureInCurrentView =
    capabilities.canEditFurniture &&
    !isStudentView &&
    !(selectedRoomId?.startsWith('PRESET_') ?? false);
  const hideSensitiveFurniture =
    isStudentView || !capabilities.canViewDevices;

  useEffect(() => {
    if (!canEditFurnitureInCurrentView && furnitureEditMode) {
      setFurnitureEditMode(false);
      setSelectedFurnitureIds([]);
    }
  }, [canEditFurnitureInCurrentView, furnitureEditMode]);

  useEffect(() => {
    setSelectedFurnitureIds([]);
    setFurnitureConflictRoomId(null);
    setFurnitureErrorMsg(null);
  }, [selectedRoomId]);

  const fallbackPollingMs = stompConnected ? (false as const) : 15000;

  const roomsQuery = useRoomsQuery(
    {
      page: 0,
      size: 100,
      floor: selectedFloor,
    },
    canViewFloorplan
  );

  const allRoomsQuery = useRoomsQuery(
    {
      page: 0,
      size: 100,
    },
    canViewFloorplan
  );

  const devicesQuery = useDevicesQuery(
    { page: 0, size: 100 },
    canViewFloorplan && capabilities.canViewDevices && !isStudentView,
    fallbackPollingMs
  );

  const alertsQuery = useAlertsQuery(
    { page: 0, size: 100 },
    canViewFloorplan && capabilities.canViewAlerts && !isStudentView,
    fallbackPollingMs
  );
  const updateAlertWorkflowMutation = useUpdateAlertWorkflowMutation();
  const updateFurnitureMutation = useUpdateRoomFurnitureMutation();

  const allBackendRooms = useMemo(
    () => allRoomsQuery.data?.content ?? [],
    [allRoomsQuery.data]
  );

  const backendFloorRooms = useMemo(
    () => roomsQuery.data?.content ?? [],
    [roomsQuery.data]
  );

  const mergedBackendAllRooms = useMemo(() => {
    const byId = new Map<string, RoomResponse>();
    for (const r of allBackendRooms) {
      byId.set(r.id, r);
    }
    for (const r of backendFloorRooms) {
      byId.set(r.id, r);
    }
    return Array.from(byId.values());
  }, [allBackendRooms, backendFloorRooms]);

  const floorOptions = useMemo(() => {
    const set = new Set<number>(resolveDynamicFloors(mergedBackendAllRooms));
    if (includeTqbArchitecturePresets) {
      for (const p of TQB_ROOM_PRESETS) {
        set.add(p.floor);
      }
    }
    if (set.size === 0) {
      return DEFAULT_FLOOR_OPTIONS;
    }
    return Array.from(set).sort((a, b) => a - b);
  }, [mergedBackendAllRooms, includeTqbArchitecturePresets]);

  const allBuildingRooms: RoomResponse[] = useMemo(() => {
    const combined: RoomResponse[] = [];
    for (const floor of floorOptions) {
      const backendOnFloor = mergedBackendAllRooms.filter(
        (r) => r.floor === floor
      );
      const enrichedBackend = backendOnFloor.map((r, idx) => {
        const poly = resolveRoomPolygon(r, idx);
        const preset = resolveRoomPreset(r, idx);
        return {
          ...r,
          type: r.type ?? preset?.roomType ?? 'STUDY_ROOM',
          capacity: r.capacity ?? preset?.capacity ?? 60,
          boundaryPolygon: poly ? [...poly] : r.boundaryPolygon,
        };
      });
      combined.push(...enrichedBackend);

      if (includeTqbArchitecturePresets) {
        const matchedPresetCodes = new Set<string>();
        enrichedBackend.forEach((r, idx) => {
          const matched = resolveRoomPreset(r, idx);
          if (matched) matchedPresetCodes.add(matched.code);
        });

        const presetsOnFloor = getFloorRoomPresets(floor);
        const missingPresets: RoomResponse[] = presetsOnFloor
          .filter((p) => !matchedPresetCodes.has(p.code))
          .map((p) => ({
            id: `PRESET_${p.code}`,
            code: p.code,
            name: p.name,
            floor,
            capacity: p.capacity,
            type: p.roomType,
            targetComfortScore: p.roomType === 'BOOK_STORAGE' ? 90 : 85,
            description: `Không gian chuẩn kiến trúc TQB (${p.areaM2} m² · Phân khu ${p.zoneCode})`,
            boundaryPolygon: [...p.boundaryPolygon],
          }));
        combined.push(...missingPresets);
      }
    }
    return combined;
  }, [floorOptions, mergedBackendAllRooms, includeTqbArchitecturePresets]);

  const floorRooms: RoomResponse[] = useMemo(
    () =>
      allBuildingRooms.filter(
        (r) => r.floor === selectedFloor
      ),
    [allBuildingRooms, selectedFloor]
  );

  const assignedZones = useMemo(
    () =>
      currentUser?.assignedZones && currentUser.assignedZones.length > 0
        ? currentUser.assignedZones
        : [],
    [currentUser]
  );

  const visibleFloorRooms = useMemo(() => {
    if (!onlyAssignedZones) return floorRooms;
    return floorRooms.filter((r, idx) => {
      const preset = resolveRoomPreset(r, idx);
      return preset ? assignedZones.includes(preset.zoneCode) : true;
    });
  }, [floorRooms, onlyAssignedZones, assignedZones]);

  const allDevices = useMemo(
    () => (isStudentView ? [] : (devicesQuery.data?.content ?? [])),
    [devicesQuery.data, isStudentView]
  );

  const floorRoomIds = useMemo(
    () => new Set(floorRooms.map((r) => r.id)),
    [floorRooms]
  );

  const activeAlerts = useMemo(() => {
    const all = alertsQuery.data?.content ?? [];
    return all.filter(isAlertOpen);
  }, [alertsQuery.data]);

  const realFloorDevices = useMemo(
    () => allDevices.filter((d) => d.roomId && floorRoomIds.has(d.roomId)),
    [allDevices, floorRoomIds]
  );

  const floorDevices = useMemo(() => {
    if (isStudentView) return [];
    return realFloorDevices;
  }, [isStudentView, realFloorDevices]);

  const realBuildingRooms = useMemo(
    () => allBuildingRooms.filter((r) => !r.id.startsWith('PRESET_')),
    [allBuildingRooms]
  );

  const realFloorRooms = useMemo(
    () => floorRooms.filter((r) => !r.id.startsWith('PRESET_')),
    [floorRooms]
  );

  const realBuildingRoomIds = useMemo(
    () => realBuildingRooms.map((r) => r.id),
    [realBuildingRooms]
  );

  const roomLatestBatchQuery = useRoomsLatestTelemetryQuery(
    realBuildingRoomIds,
    canViewFloorplan && realBuildingRoomIds.length > 0,
    stompConnected
  );

  const deviceLatestQueries = useQueries({
    queries: realFloorDevices.map((device) => ({
      queryKey: telemetryKeys.deviceLatest(device.id),
      queryFn: () => telemetryApi.getDeviceLatest(device.id),
      enabled: canViewFloorplan,
      refetchInterval: stompConnected ? (false as const) : 15000,
    })),
  });

  const furnitureRoomQueries = useQueries({
    queries: realFloorRooms.map((room) => ({
      queryKey: roomKeys.furniture(room.id, false),
      queryFn: () => roomsApi.getFurniture(room.id),
      enabled: showFurnitureLayer || furnitureEditMode,
      retry: false,
    })),
  });

  const furnitureQueriesSig = realFloorRooms
    .map((room, idx) => {
      const q = furnitureRoomQueries[idx];
      return `${room.id}:${q?.data?.version ?? 'none'}:${q?.data?.items?.length ?? 0}:${q?.dataUpdatedAt ?? 0}`;
    })
    .join('|');

  const serverFurnitureByRoom = useMemo(() => {
    const map: Record<string, RoomFurnitureResponse | undefined> = {};
    realFloorRooms.forEach((room, idx) => {
      map[room.id] = furnitureRoomQueries[idx]?.data;
    });
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [realFloorRooms, furnitureQueriesSig]);

  const buildingTelemetryMap = useMemo(() => {
    const map: Record<string, TelemetryResponse | null | undefined> = {};
    const batchData = roomLatestBatchQuery.data ?? {};
    allBuildingRooms.forEach((room) => {
      map[room.id] = batchData[room.id] ?? null;
    });
    return map;
  }, [allBuildingRooms, roomLatestBatchQuery.data]);

  const roomTelemetryMap = useMemo(() => {
    const map: Record<string, TelemetryResponse | null | undefined> = {};
    floorRooms.forEach((room) => {
      map[room.id] = buildingTelemetryMap[room.id] ?? null;
    });
    return map;
  }, [floorRooms, buildingTelemetryMap]);

  useEffect(() => {
    const updates: Array<{ key: string; val: number }> = [];
    for (const room of floorRooms) {
      const tel = roomTelemetryMap[room.id];
      const val = extractLayerMetricValue(tel, selectedLayer);
      if (typeof val !== 'number' || !Number.isFinite(val)) continue;
      const key = `${room.id}:${selectedLayer}`;
      const isSynthetic =
        room.id.startsWith('PRESET_') || Boolean(tel?.isSynthetic);
      const sig = isSynthetic
        ? `SYNTH|${val.toFixed(2)}`
        : `${tel?.timestamp ?? ''}|${val.toFixed(2)}`;
      if (lastHistorySigRef.current.get(key) !== sig) {
        lastHistorySigRef.current.set(key, sig);
        updates.push({ key, val });
      }
    }
    if (updates.length === 0) return;

    setTelemetryHistoryState((prev) => {
      const next = { ...prev };
      for (const { key, val } of updates) {
        const series = next[key] ? [...next[key], val] : [val];
        next[key] = series.slice(-8);
      }
      const keys = Object.keys(next);
      if (keys.length > 300) {
        const activeRoomSet = new Set(allBuildingRooms.map((r) => r.id));
        for (const k of keys) {
          const roomPart = k.split(':')[0];
          if (!activeRoomSet.has(roomPart)) {
            delete next[k];
            lastHistorySigRef.current.delete(k);
          }
        }
      }
      return next;
    });
  }, [floorRooms, roomTelemetryMap, selectedLayer, allBuildingRooms]);

  const roomTelemetryHistoryMap = useMemo(() => {
    const map: Record<string, readonly number[]> = {};
    for (const room of floorRooms) {
      const key = `${room.id}:${selectedLayer}`;
      const stored = telemetryHistoryState[key];
      const latestVal = extractLayerMetricValue(
        roomTelemetryMap[room.id],
        selectedLayer
      );
      if (stored && stored.length > 0) {
        map[room.id] = stored;
      } else if (typeof latestVal === 'number' && Number.isFinite(latestVal)) {
        map[room.id] = [latestVal];
      }
    }
    return map;
  }, [floorRooms, roomTelemetryMap, selectedLayer, telemetryHistoryState]);

  const {
    roomOpenAlertsMap,
    roomAlertCounts,
    roomAlertSeverities,
    overdueRoomIds,
  } = useMemo(() => {
    const grouped: Record<string, AlertResponse[]> = {};
    const counts: Record<string, number> = {};
    const severities: Record<string, AlertSeverity | undefined> = {};
    const overdueIds = new Set<string>();

    for (const alert of activeAlerts) {
      if (!alert.roomId) continue;
      if (!grouped[alert.roomId]) grouped[alert.roomId] = [];
      grouped[alert.roomId].push(alert);

      if (alert.sensorRecovered) {
        continue;
      }

      counts[alert.roomId] = (counts[alert.roomId] ?? 0) + 1;

      if (isAlertOverdue(alert, nowMs, TIMING_CONFIG.overdueAlertMs)) {
        overdueIds.add(alert.roomId);
      }

      const currSev = severities[alert.roomId];
      const nextSev = alert.severity;
      if (
        nextSev &&
        (!currSev || SEVERITY_RANK[nextSev] > SEVERITY_RANK[currSev])
      ) {
        severities[alert.roomId] = nextSev;
      }
    }
    return {
      roomOpenAlertsMap: grouped,
      roomAlertCounts: counts,
      roomAlertSeverities: severities,
      overdueRoomIds: overdueIds,
    };
  }, [activeAlerts, nowMs]);

  const roomMatchesFilterMap = useMemo(() => {
    const map: Record<string, boolean> = {};
    for (const room of visibleFloorRooms) {
      map[room.id] = resolveRoomHealthMatchesFilter(
        room,
        roomTelemetryMap[room.id],
        roomOpenAlertsMap[room.id] ?? [],
        statusFilter,
        nowMs,
        TIMING_CONFIG.overdueAlertMs
      );
    }
    return map;
  }, [
    visibleFloorRooms,
    roomTelemetryMap,
    roomOpenAlertsMap,
    statusFilter,
    nowMs,
  ]);

  const realDeviceTelemetrySignature = realFloorDevices
    .map((device, index) => {
      const q = deviceLatestQueries[index];
      const d = q?.data;
      return d
        ? `${device.id}:${q?.dataUpdatedAt ?? 0}:${d.id}:${d.timestamp}`
        : `${device.id}:null`;
    })
    .join('|');

  const deviceTelemetryMap = useMemo(() => {
    const map: Record<string, TelemetryResponse | null | undefined> = {};
    realFloorDevices.forEach((device, index) => {
      map[device.id] = deviceLatestQueries[index]?.data ?? null;
    });

    floorDevices.forEach((device) => {
      if (!map[device.id] && device.roomId) {
        map[device.id] = roomTelemetryMap[device.roomId] ?? null;
      }
    });
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [realFloorDevices, floorDevices, realDeviceTelemetrySignature, roomTelemetryMap]);

  const bucketAnchorMs = useMemo(
    () => Math.floor(nowMs / (5 * 60_000)) * (5 * 60_000),
    [nowMs]
  );

  const activeBucketSpec = useMemo(() => {
    if (timeMode === 'compare_1h' || timeMode === 'playback') {
      return {
        interval: '15m' as const,
        start: new Date(bucketAnchorMs - 2.5 * 3600_000).toISOString(),
        end: new Date(bucketAnchorMs).toISOString(),
      };
    }
    if (timeMode === 'typical_day') {
      return {
        interval: '1h' as const,
        start: new Date(bucketAnchorMs - 7 * 86400_000).toISOString(),
        end: new Date(bucketAnchorMs).toISOString(),
      };
    }
    return null;
  }, [timeMode, bucketAnchorMs]);

  const timeBucketQueries = useQueries({
    queries: activeBucketSpec
      ? realFloorRooms.map((room) => ({
          queryKey: telemetryKeys.roomBuckets(
            room.id,
            activeBucketSpec.interval,
            activeBucketSpec.start,
            activeBucketSpec.end
          ),
          queryFn: ({ signal }) =>
            telemetryApi.getRoomBuckets(
              {
                roomId: room.id,
                interval: activeBucketSpec.interval,
                start: activeBucketSpec.start,
                end: activeBucketSpec.end,
              },
              { signal }
            ),
        }))
      : [],
  });

  const roomBucketsSignature = realFloorRooms
    .map((r, idx) => {
      const q = timeBucketQueries[idx];
      return `${r.id}:${q?.data?.dataPoints?.length ?? 0}:${q?.dataUpdatedAt ?? 0}`;
    })
    .join('|');

  const roomBucketsByRoomId = useMemo(() => {
    const map: Record<string, readonly BucketDataPoint[] | undefined> = {};
    realFloorRooms.forEach((r, idx) => {
      map[r.id] = timeBucketQueries[idx]?.data?.dataPoints;
    });
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [realFloorRooms, roomBucketsSignature]);

  const roomDeltaMap = useMemo(() => {
    if (timeMode !== 'compare_1h') return undefined;
    const map: Record<string, OneHourDeltaResult> = {};
    for (const room of visibleFloorRooms) {
      const val = extractLayerMetricValue(
        roomTelemetryMap[room.id],
        selectedLayer
      );
      map[room.id] = computeOneHourDelta(
        val,
        roomBucketsByRoomId[room.id],
        selectedLayer,
        nowMs
      );
    }
    return map;
  }, [
    timeMode,
    visibleFloorRooms,
    roomTelemetryMap,
    roomBucketsByRoomId,
    selectedLayer,
    nowMs,
  ]);

  const playbackFrames = useMemo(() => {
    if (timeMode !== 'playback') return [];
    return buildEventPlaybackFrames(
      visibleFloorRooms,
      roomBucketsByRoomId,
      selectedLayer,
      roomTelemetryMap
    );
  }, [
    timeMode,
    visibleFloorRooms,
    roomBucketsByRoomId,
    selectedLayer,
    roomTelemetryMap,
  ]);

  const safePlaybackIndex =
    playbackFrames.length > 0
      ? Math.max(0, Math.min(playbackFrames.length - 1, playbackIndex))
      : 0;

  const activePlaybackFrame =
    timeMode === 'playback'
      ? (playbackFrames[safePlaybackIndex] ?? null)
      : null;

  useEffect(() => {
    if (
      timeMode !== 'playback' ||
      !isPlaybackPlaying ||
      playbackFrames.length <= 1
    ) {
      return;
    }
    const timer = setInterval(() => {
      setPlaybackIndex((prev) =>
        prev >= playbackFrames.length - 1 ? 0 : prev + 1
      );
    }, 900);
    return () => clearInterval(timer);
  }, [timeMode, isPlaybackPlaying, playbackFrames.length]);

  const typicalDaySnapshot = useMemo(() => {
    if (timeMode !== 'typical_day') return null;
    return computeTypicalDayFloorSnapshot(
      visibleFloorRooms,
      typicalHour,
      roomBucketsByRoomId,
      roomTelemetryMap,
      { includeSimulatedBaseline: false }
    );
  }, [
    timeMode,
    visibleFloorRooms,
    typicalHour,
    roomBucketsByRoomId,
    roomTelemetryMap,
  ]);

  const effectiveRoomTelemetryMap = useMemo(() => {
    if (timeMode === 'playback' && activePlaybackFrame) {
      return activePlaybackFrame.telemetryByRoomId;
    }
    if (timeMode === 'typical_day' && typicalDaySnapshot) {
      return typicalDaySnapshot.telemetryByRoomId;
    }
    return roomTelemetryMap;
  }, [
    timeMode,
    roomTelemetryMap,
    activePlaybackFrame,
    typicalDaySnapshot,
  ]);

  const effectiveDeviceTelemetryMap = useMemo(() => {
    if (timeMode === 'live' || timeMode === 'compare_1h') {
      return deviceTelemetryMap;
    }
    const map: Record<string, TelemetryResponse | null | undefined> = {};
    for (const d of floorDevices) {
      if (d.roomId) {
        map[d.id] = effectiveRoomTelemetryMap[d.roomId] ?? null;
      }
    }
    return map;
  }, [timeMode, deviceTelemetryMap, floorDevices, effectiveRoomTelemetryMap]);

  const unconfiguredRooms = useMemo(
    () =>
      backendFloorRooms.filter(
        (r) => !Array.isArray(r.boundaryPolygon) || r.boundaryPolygon.length < 3
      ),
    [backendFloorRooms]
  );

  const roomBlindspotRatioMap = useMemo(() => {
    const map: Record<string, number | undefined> = {};
    const shouldComputeRaycast =
      isMaintenanceView || showBlindspots || showReliabilityLayer;
    allBuildingRooms.forEach((room, idx) => {
      const devsFromApi = allDevices.filter((d) => d.roomId === room.id);
      const roomDevs =
        devsFromApi.length > 0
          ? devsFromApi
          : floorDevices.filter((d) => d.roomId === room.id);
      const onlineDevs = roomDevs.filter(
        (d) => d.online || d.connectionState === 'ONLINE'
      );
      if (roomDevs.length > 0 && onlineDevs.length === 0) {
        map[room.id] = 1;
        return;
      }
      if (!shouldComputeRaycast || onlineDevs.length === 0) {
        return;
      }
      const polygon = resolveRoomPolygon(room, idx);
      if (!polygon || polygon.length < 3) {
        return;
      }
      const centroid = computeVisualPolygonCenter(polygon);
      const samples = onlineDevs.map((d, dIdx) => ({
        x:
          typeof d.posX === 'number' && Number.isFinite(d.posX)
            ? d.posX
            : Math.max(
                0.02,
                Math.min(
                  0.98,
                  centroid.x +
                    (dIdx === 0 ? 0 : Math.cos(dIdx * 1.25) * 0.022)
                )
              ),
        y:
          typeof d.posY === 'number' && Number.isFinite(d.posY)
            ? d.posY
            : Math.max(
                0.02,
                Math.min(
                  0.98,
                  centroid.y +
                    (dIdx === 0 ? 0 : Math.sin(dIdx * 1.25) * 0.022)
                )
              ),
        value: 1,
        online: true,
      }));
      map[room.id] = computeRoomBlindspotRatio(
        polygon,
        samples
      ).blindspotRatio;
    });
    return map;
  }, [
    allBuildingRooms,
    allDevices,
    floorDevices,
    isMaintenanceView,
    showBlindspots,
    showReliabilityLayer,
  ]);

  const roomReliabilityMap = useMemo(() => {
    const map: Record<string, RoomReliabilitySummary> = {};
    allBuildingRooms.forEach((room) => {
      const tel = buildingTelemetryMap[room.id];
      const devsFromApi = allDevices.filter((d) => d.roomId === room.id);
      const roomDevs =
        devsFromApi.length > 0
          ? devsFromApi
          : floorDevices.filter((d) => d.roomId === room.id);
      map[room.id] = evaluateRoomReliability({
        room,
        telemetry: tel,
        devices: roomDevs,
        blindspotRatio: roomBlindspotRatioMap[room.id],
        nowMs,
      });
    });
    return map;
  }, [
    allBuildingRooms,
    buildingTelemetryMap,
    allDevices,
    floorDevices,
    roomBlindspotRatioMap,
    nowMs,
  ]);

  const offlineFloorDevices = useMemo(
    () =>
      floorDevices.filter(
        (d) => !d.online && d.connectionState !== 'ONLINE'
      ),
    [floorDevices]
  );

  const staleFloorRooms = useMemo(
    () =>
      visibleFloorRooms.filter(
        (r) => roomReliabilityMap[r.id]?.state === 'STALE'
      ),
    [visibleFloorRooms, roomReliabilityMap]
  );

  const selectedRoom: RoomResponse | null = useMemo(
    () => floorRooms.find((r) => r.id === selectedRoomId) ?? null,
    [floorRooms, selectedRoomId]
  );

  useEffect(() => {
    if (
      furnitureEditMode &&
      canEditFurnitureInCurrentView &&
      !selectedRoomId &&
      !roomsQuery.isLoading
    ) {
      const fallbackRoom = realFloorRooms[0] ?? visibleFloorRooms[0] ?? null;
      if (fallbackRoom) {
        setSelectedRoomId(fallbackRoom.id);
      }
    }
  }, [
    furnitureEditMode,
    canEditFurnitureInCurrentView,
    selectedRoomId,
    roomsQuery.isLoading,
    realFloorRooms,
    visibleFloorRooms,
  ]);

  const selectedRoomIdx = useMemo(
    () =>
      selectedRoom
        ? Math.max(
            0,
            floorRooms.findIndex((r) => r.id === selectedRoom.id)
          )
        : 0,
    [floorRooms, selectedRoom]
  );

  const selectedRoomPreset = useMemo(
    () =>
      selectedRoom ? resolveRoomPreset(selectedRoom, selectedRoomIdx) : null,
    [selectedRoom, selectedRoomIdx]
  );

  const selectedRoomTelemetry = selectedRoom
    ? effectiveRoomTelemetryMap[selectedRoom.id]
    : null;

  const selectedRoomDelta =
    selectedRoom && roomDeltaMap ? (roomDeltaMap[selectedRoom.id] ?? null) : null;

  const selectedRoomPlaybackState =
    selectedRoom && activePlaybackFrame
      ? (activePlaybackFrame.roomStates[selectedRoom.id] ?? null)
      : null;

  const selectedRoomReliability = selectedRoom
    ? roomReliabilityMap[selectedRoom.id] ?? null
    : null;

  const selectedRoomMicroZones = useMemo(
    () =>
      selectedRoom
        ? synthesizeAnonymousMicroZones(
            selectedRoom,
            selectedRoomTelemetry,
            selectedRoomIdx
          )
        : [],
    [selectedRoom, selectedRoomTelemetry, selectedRoomIdx]
  );

  const selectedRoomDevices = useMemo(
    () =>
      selectedRoom
        ? floorDevices.filter((d) => d.roomId === selectedRoom.id)
        : [],
    [selectedRoom, floorDevices]
  );

  const getRoomFurnitureItems = useCallback(
    (roomId: string): FurnitureItem[] => {
      if (furnitureDraftByRoom[roomId]) {
        return furnitureDraftByRoom[roomId];
      }
      const hist = furnitureHistoryByRoom[roomId];
      if (hist) {
        return hist.present;
      }
      const serverItems = serverFurnitureByRoom[roomId]?.items ?? [];
      return filterVisibleFurnitureItems(
        serverItems,
        FURNITURE_CATALOG,
        hideSensitiveFurniture
      );
    },
    [
      furnitureDraftByRoom,
      furnitureHistoryByRoom,
      serverFurnitureByRoom,
      hideSensitiveFurniture,
    ]
  );

  const floorFurnitureItems = useMemo(() => {
    const combined: FurnitureItem[] = [];
    for (const room of visibleFloorRooms) {
      if (room.id.startsWith('PRESET_')) continue;
      combined.push(...getRoomFurnitureItems(room.id));
    }
    return combined;
  }, [visibleFloorRooms, getRoomFurnitureItems]);

  const selectedRoomPolygon = useMemo(
    () =>
      selectedRoom
        ? resolveRoomPolygon(selectedRoom, selectedRoomIdx) ??
          selectedRoom.boundaryPolygon ??
          []
        : [],
    [selectedRoom, selectedRoomIdx]
  );

  const selectedRoomColumns = useMemo(
    () => selectedRoomPreset?.structuralColumns ?? [],
    [selectedRoomPreset]
  );

  const selectedRoomServerFurniture = selectedRoom
    ? serverFurnitureByRoom[selectedRoom.id]
    : undefined;

  const selectedRoomFurnitureItems = useMemo(
    () => (selectedRoom ? getRoomFurnitureItems(selectedRoom.id) : []),
    [selectedRoom, getRoomFurnitureItems]
  );

  const selectedRoomFurnitureHistory = selectedRoom
    ? furnitureHistoryByRoom[selectedRoom.id]
    : undefined;

  const selectedRoomFurnitureValidation = useMemo(
    () =>
      selectedRoom
        ? validateFurnitureLayout(
            selectedRoomFurnitureItems,
            selectedRoomPolygon,
            FURNITURE_CATALOG,
            selectedRoomColumns
          )
        : undefined,
    [
      selectedRoom,
      selectedRoomFurnitureItems,
      selectedRoomPolygon,
      selectedRoomColumns,
    ]
  );

  const invalidFurnitureIds = useMemo(
    () =>
      furnitureEditMode && selectedRoomFurnitureValidation
        ? selectedRoomFurnitureValidation.invalidIds
        : undefined,
    [furnitureEditMode, selectedRoomFurnitureValidation]
  );

  const commitRoomFurnitureItems = useCallback(
    (roomId: string, nextItems: FurnitureItem[]) => {
      setFurnitureDraftByRoom((prev) => {
        if (!(roomId in prev)) return prev;
        const copy = { ...prev };
        delete copy[roomId];
        return copy;
      });
      setFurnitureErrorMsg(null);
      setFurnitureHistoryByRoom((prev) => {
        const baseItems =
          prev[roomId]?.present ?? serverFurnitureByRoom[roomId]?.items ?? [];
        const currentState = prev[roomId] ?? createFurnitureHistory(baseItems);
        return {
          ...prev,
          [roomId]: pushFurnitureHistory(currentState, nextItems),
        };
      });
    },
    [serverFurnitureByRoom]
  );

  const handleUndoFurniture = useCallback((roomId: string) => {
    setFurnitureDraftByRoom((prev) => {
      if (!(roomId in prev)) return prev;
      const copy = { ...prev };
      delete copy[roomId];
      return copy;
    });
    setFurnitureHistoryByRoom((prev) => {
      const curr = prev[roomId];
      if (!curr) return prev;
      return {
        ...prev,
        [roomId]: undoFurnitureHistory(curr),
      };
    });
  }, []);

  const handleRedoFurniture = useCallback((roomId: string) => {
    setFurnitureDraftByRoom((prev) => {
      if (!(roomId in prev)) return prev;
      const copy = { ...prev };
      delete copy[roomId];
      return copy;
    });
    setFurnitureHistoryByRoom((prev) => {
      const curr = prev[roomId];
      if (!curr) return prev;
      return {
        ...prev,
        [roomId]: redoFurnitureHistory(curr),
      };
    });
  }, []);

  const handleReloadFurniture = useCallback(
    async (roomId: string) => {
      setFurnitureConflictRoomId(null);
      setFurnitureErrorMsg(null);
      setFurnitureDraftByRoom((prev) => {
        const copy = { ...prev };
        delete copy[roomId];
        return copy;
      });
      setFurnitureHistoryByRoom((prev) => {
        const copy = { ...prev };
        delete copy[roomId];
        return copy;
      });
      await queryClient.invalidateQueries({
        queryKey: roomKeys.furniture(roomId, false),
      });
      await queryClient.refetchQueries({
        queryKey: roomKeys.furniture(roomId, false),
      });
    },
    [queryClient]
  );

  const hasUnsavedFurniture = useMemo(
    () => Object.keys(furnitureDraftByRoom).length > 0,
    [furnitureDraftByRoom]
  );

  useEffect(() => {
    if (!hasUnsavedFurniture || typeof window === 'undefined') return;
    const onBeforeUnload = (ev: BeforeUnloadEvent) => {
      ev.preventDefault();
      ev.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [hasUnsavedFurniture]);

  const handleSaveFurniture = useCallback(
    async (roomId: string, changeNote?: string) => {
      const draftItems = getRoomFurnitureItems(roomId);
      let itemsToSave = draftItems;
      if (hideSensitiveFurniture) {
        const serverItems = serverFurnitureByRoom[roomId]?.items ?? [];
        const visibleServerIds = new Set(
          filterVisibleFurnitureItems(
            serverItems,
            FURNITURE_CATALOG,
            true
          ).map((item) => item.id)
        );
        const draftIds = new Set(draftItems.map((item) => item.id));
        const preservedHidden = serverItems.filter(
          (item) => !visibleServerIds.has(item.id) && !draftIds.has(item.id)
        );
        if (preservedHidden.length > 0) {
          itemsToSave = [...draftItems, ...preservedHidden];
        }
      }
      setFurnitureErrorMsg(null);
      setFurnitureConflictRoomId(null);

      if (roomId.startsWith('PRESET_')) {
        setFurnitureErrorMsg(
          locale === 'en'
            ? 'Reference CAD room is not saved in the database yet. Create the room in Admin -> Rooms before editing furniture.'
            : 'Phòng kiến trúc mẫu chưa được tạo trong cơ sở dữ liệu. Vui lòng tạo phòng chính thức trong Quản trị -> Phòng trước khi lưu nội thất.'
        );
        return;
      }

      const targetRoomId = roomId;
      const expectedVersion: number | null =
        serverFurnitureByRoom[roomId]?.version ?? null;

      try {
        const saved = await updateFurnitureMutation.mutateAsync({
          id: targetRoomId,
          body: {
            expectedVersion,
            changeNote,
            items: itemsToSave,
          },
        });
        setFurnitureDraftByRoom((prev) => {
          if (!(roomId in prev) && !(targetRoomId in prev)) return prev;
          const copy = { ...prev };
          delete copy[roomId];
          delete copy[targetRoomId];
          return copy;
        });
        setFurnitureHistoryByRoom((prev) => {
          const next = { ...prev };
          if (targetRoomId !== roomId) {
            delete next[roomId];
          }
          next[targetRoomId] = createFurnitureHistory(
            saved.items ?? itemsToSave
          );
          return next;
        });
        if (targetRoomId !== roomId) {
          setSelectedRoomId(targetRoomId);
          setZoomedRoomId(targetRoomId);
          await queryClient.invalidateQueries({ queryKey: roomKeys.all });
        }
      } catch (err) {
        if (
          err instanceof ApiError &&
          (err.httpStatus === 409 || err.code === 5007)
        ) {
          setFurnitureConflictRoomId(targetRoomId);
        } else {
          setFurnitureErrorMsg(
            err instanceof Error
              ? err.message
              : 'Không thể lưu bố cục nội thất.'
          );
        }
      }
    },
    [
      getRoomFurnitureItems,
      hideSensitiveFurniture,
      locale,
      queryClient,
      serverFurnitureByRoom,
      updateFurnitureMutation,
    ]
  );

  const selectedRoomAlerts: AlertResponse[] = useMemo(() => {
    if (!selectedRoom) return [];
    return activeAlerts.filter((a) => a.roomId === selectedRoom.id);
  }, [activeAlerts, selectedRoom]);

  const focusedDevice = useMemo(() => {
    if (!focusedDeviceId) return null;
    return (
      floorDevices.find(
        (d) => d.id === focusedDeviceId || d.hardwareId === focusedDeviceId
      ) ?? null
    );
  }, [floorDevices, focusedDeviceId]);

  const alertingDeviceIds = useMemo(
    () =>
      activeAlerts
        .filter((a) => !a.sensorRecovered)
        .flatMap((a) => [
          a.deviceId,
          a.hardwareId,
          ...(a.affectedNodes ?? []).flatMap((n) => [n.deviceId, n.hardwareId]),
        ])
        .filter((id): id is string => Boolean(id)),
    [activeAlerts]
  );

  const firingRoomIds = useMemo(
    () =>
      activeAlerts
        .filter((a) => a.status === 'FIRING' && !a.sensorRecovered)
        .map((a) => a.roomId)
        .filter((id): id is string => Boolean(id)),
    [activeAlerts]
  );

  const focusAlertOnMap = useCallback(
    (alert: AlertResponse) => {
      const candidateRooms =
        allBuildingRooms.length > 0
          ? allBuildingRooms
          : allBackendRooms.length > 0
            ? allBackendRooms
            : floorRooms;
      const target = resolveAlertFloorplanTarget(
        alert,
        candidateRooms,
        allDevices.length > 0 ? allDevices : floorDevices
      );
      if (target.floor && target.floor !== selectedFloor) {
        setSelectedFloor(target.floor);
      }
      setSelectedLayer(target.layer);
      if (target.roomId) {
        setSelectedRoomId(target.roomId);
        setZoomedRoomId(target.roomId);
      }
      const targetNode = target.deviceId ?? target.hardwareId;
      if (targetNode) {
        setFocusedDeviceId(targetNode);
      }
    },
    [
      allBuildingRooms,
      allBackendRooms,
      floorRooms,
      allDevices,
      floorDevices,
      selectedFloor,
    ]
  );

  const handleUpdateAlertWorkflow = useCallback(
    async (alertId: string, body: AlertWorkflowUpdateRequest) => {
      try {
        await updateAlertWorkflowMutation.mutateAsync({ id: alertId, body });
      } catch (err) {
        const isConflict =
          err instanceof ApiError &&
          (err.httpStatus === 409 || err.code === 4090);
        if (isConflict) {
          void queryClient.invalidateQueries({ queryKey: ['alerts'] });
        }
        pushToast({
          title: messages.alerts.actionFailedTitle,
          message: isConflict
            ? messages.alerts.workflowConflictReloaded
            : err instanceof ApiError
              ? getFriendlyErrorMessage(err.code, err.httpStatus, locale)
              : messages.alerts.resolveErrorFallback,
          variant: 'danger',
        });
      }
    },
    [locale, messages, pushToast, queryClient, updateAlertWorkflowMutation]
  );

  const handleAcknowledgeRoomAlerts = useCallback(
    async (alerts: readonly AlertResponse[]) => {
      let failedMsg: string | null = null;
      let hadConflict = false;
      for (const a of alerts) {
        try {
          await updateAlertWorkflowMutation.mutateAsync({
            id: a.id,
            body: { workflowStatus: 'ACKNOWLEDGED' },
          });
        } catch (err) {
          if (
            err instanceof ApiError &&
            (err.httpStatus === 409 || err.code === 4090)
          ) {
            hadConflict = true;
          }
          failedMsg =
            err instanceof ApiError
              ? getFriendlyErrorMessage(err.code, err.httpStatus, locale)
              : messages.alerts.claimErrorFallback;
        }
      }
      if (hadConflict) {
        void queryClient.invalidateQueries({ queryKey: ['alerts'] });
      }
      if (failedMsg) {
        pushToast({
          title: messages.alerts.actionFailedTitle,
          message: hadConflict ? messages.alerts.workflowConflictReloaded : failedMsg,
          variant: 'danger',
        });
      }
    },
    [locale, messages, pushToast, queryClient, updateAlertWorkflowMutation]
  );

  const allBuildingRoomsRef = useRef(allBuildingRooms);
  useEffect(() => {
    allBuildingRoomsRef.current = allBuildingRooms;
  }, [allBuildingRooms]);

  const alertZoneContextRef = useRef({
    hasAllZones: false,
    assignedZones: undefined as readonly string[] | undefined,
    allowedRoomIds: new Set<string>(),
    allowedDeviceIds: new Set<string>(),
  });

  useEffect(() => {
    const userZones = currentUser?.assignedZones;
    const assignedSet = new Set(userZones ?? []);
    const roomIds = new Set<string>();
    const devIds = new Set<string>();
    for (const d of allDevices) {
      if (d.zoneId && assignedSet.has(d.zoneId)) {
        devIds.add(d.id);
        if (d.hardwareId) devIds.add(d.hardwareId);
        if (d.roomId) roomIds.add(d.roomId);
      }
    }
    alertZoneContextRef.current = {
      hasAllZones: capabilities.hasAllZones,
      assignedZones: userZones,
      allowedRoomIds: roomIds,
      allowedDeviceIds: devIds,
    };
  }, [capabilities.hasAllZones, currentUser?.assignedZones, allDevices]);

  useEffect(() => {
    if (isStudentView || !capabilities.canViewAlerts) return;
    return stompManager.onAlert((incoming) => {
      const ctx = alertZoneContextRef.current;
      if (
        !isAlertInUserZones(
          incoming,
          ctx.hasAllZones,
          ctx.assignedZones,
          ctx.allowedRoomIds,
          ctx.allowedDeviceIds
        )
      ) {
        return;
      }

      if (incoming.status === 'FIRING') {
        setLiveAlertAnnouncement(
          formatRealtimeAlertAnnouncementVi(
            incoming,
            allBuildingRoomsRef.current
          )
        );
      }
    });
  }, [isStudentView, capabilities.canViewAlerts]);

  const [urlHydrated, setUrlHydrated] = useState<boolean>(false);
  const pendingUrlFloorRef = useRef<number | null>(null);
  const pendingUrlAlertIdRef = useRef<string | null>(null);
  const appliedUrlDeviceSigRef = useRef<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const search = window.location.search;

    if (!search) {
      setUrlHydrated(true);
      return;
    }

    if (
      lastWrittenSearchRef.current !== null &&
      search === lastWrittenSearchRef.current &&
      !pendingUrlAlertIdRef.current &&
      pendingUrlFloorRef.current === null
    ) {
      if (!urlHydrated) setUrlHydrated(true);
      return;
    }

    const params = new URLSearchParams(search);
    const rawFloorNum = Number(params.get('floor'));
    const parsed = parseFloorplanUrlState(search, floorOptions, {
      floor: DEFAULT_FLOORPLAN_CONFIG.defaultFloor,
      layer: DEFAULT_FLOORPLAN_CONFIG.defaultLayer,
    });

    if (!urlHydrated || (lastWrittenSearchRef.current !== null && search !== lastWrittenSearchRef.current)) {
      if (Number.isInteger(rawFloorNum) && rawFloorNum >= 0 && !floorOptions.includes(rawFloorNum)) {
        pendingUrlFloorRef.current = rawFloorNum;
      } else {
        pendingUrlFloorRef.current = null;
      }

      if (parsed.alertId && !parsed.roomId && !parsed.deviceId && !parsed.hardwareId) {
        pendingUrlAlertIdRef.current = parsed.alertId;
      } else {
        pendingUrlAlertIdRef.current = null;
      }

      const matchedRoomAcrossBuilding = parsed.roomId
        ? allBackendRooms.find((r) => r.id === parsed.roomId)
        : undefined;
      const targetFloor = params.has('floor')
        ? parsed.floor
        : matchedRoomAcrossBuilding?.floor ?? selectedFloor;

      if (floorOptions.includes(targetFloor) && targetFloor !== selectedFloor) {
        setSelectedFloor(targetFloor);
      }

      if (params.has('layer') && parsed.layer !== selectedLayer) {
        setSelectedLayer(parsed.layer);
      }

      if (parsed.roomId) {
        setSelectedRoomId(parsed.roomId);
        setZoomedRoomId(parsed.roomId);
      }

      if (params.has('timeMode') && parsed.timeMode !== timeMode) {
        setTimeMode(parsed.timeMode);
      }
      if (params.has('hour') && typeof parsed.hour === 'number') {
        setTypicalHour(parsed.hour);
      }
      if (params.has('statusFilter') || params.has('alertFilter')) {
        setStatusFilter(parsed.statusFilter);
      }

      if (params.has('scale') || params.has('tx') || params.has('ty')) {
        const restoredVp: ViewportTransform = {
          scale: parsed.scale,
          tx: parsed.tx,
          ty: parsed.ty,
        };
        setViewportState(restoredVp);
        setRestoredInitialViewport(restoredVp);
      }

      lastWrittenSearchRef.current = search;
      setUrlHydrated(true);
    }

    if (
      pendingUrlFloorRef.current !== null &&
      floorOptions.includes(pendingUrlFloorRef.current)
    ) {
      setSelectedFloor(pendingUrlFloorRef.current);
      pendingUrlFloorRef.current = null;
    }

    if (pendingUrlAlertIdRef.current && alertsQuery.data) {
      const matchedAlert = alertsQuery.data.content.find(
        (a) => a.id === pendingUrlAlertIdRef.current
      );
      if (matchedAlert) {
        pendingUrlAlertIdRef.current = null;
        focusAlertOnMap(matchedAlert);
      }
    }

    const effectiveDevId = parsed.deviceId ?? null;
    const effectiveHwId = parsed.hardwareId ?? null;
    const devSig = `${search}|devs:${floorDevices.length}`;
    if (
      (effectiveDevId || effectiveHwId) &&
      appliedUrlDeviceSigRef.current !== devSig
    ) {
      appliedUrlDeviceSigRef.current = devSig;
      const matchedFloorDevice = floorDevices.find(
        (d) =>
          (effectiveDevId && d.id === effectiveDevId) ||
          (effectiveHwId &&
            (d.hardwareId === effectiveHwId || d.id === effectiveHwId))
      );
      setFocusedDeviceId(
        matchedFloorDevice?.id ?? effectiveDevId ?? effectiveHwId
      );
    }
  }, [
    urlHydrated,
    allBackendRooms,
    floorDevices,
    alertsQuery.data,
    focusAlertOnMap,
    floorOptions,
    selectedFloor,
    selectedLayer,
    timeMode,
  ]);

  const autoSelectedFloorRef = useRef(false);
  useEffect(() => {
    if (autoSelectedFloorRef.current || !urlHydrated || allBackendRooms.length === 0) {
      return;
    }
    const params =
      typeof window !== 'undefined'
        ? new URLSearchParams(window.location.search)
        : null;
    if (params && (params.has('floor') || params.has('roomId') || params.has('alertId'))) {
      autoSelectedFloorRef.current = true;
      return;
    }
    const hasRoomsOnCurrentFloor = allBackendRooms.some(
      (r) => r.floor === selectedFloor
    );
    if (!hasRoomsOnCurrentFloor) {
      const firstPopulatedFloor = floorOptions.find((f) =>
        allBackendRooms.some((r) => r.floor === f)
      );
      if (firstPopulatedFloor !== undefined && firstPopulatedFloor !== selectedFloor) {
        setSelectedFloor(firstPopulatedFloor);
      }
    }
    autoSelectedFloorRef.current = true;
  }, [urlHydrated, allBackendRooms, floorOptions, selectedFloor]);

  const currentUrlState = useMemo(
    () => ({
      floor: selectedFloor,
      roomId: selectedRoomId,
      deviceId: focusedDeviceId,
      layer: selectedLayer,
      scale: viewportState.scale,
      tx: viewportState.tx,
      ty: viewportState.ty,
      timeMode,
      hour: typicalHour,
      statusFilter,
    }),
    [
      selectedFloor,
      selectedRoomId,
      focusedDeviceId,
      selectedLayer,
      viewportState.scale,
      viewportState.tx,
      viewportState.ty,
      timeMode,
      typicalHour,
      statusFilter,
    ]
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !urlHydrated) return;
    if (pendingUrlAlertIdRef.current || pendingUrlFloorRef.current !== null) {
      return;
    }

    const isDefaultState =
      currentUrlState.floor === DEFAULT_FLOORPLAN_CONFIG.defaultFloor &&
      !currentUrlState.roomId &&
      !currentUrlState.deviceId &&
      currentUrlState.layer === DEFAULT_FLOORPLAN_CONFIG.defaultLayer &&
      currentUrlState.scale <= 1.001 &&
      Math.abs(currentUrlState.tx) < 0.5 &&
      Math.abs(currentUrlState.ty) < 0.5 &&
      currentUrlState.timeMode === 'live' &&
      currentUrlState.statusFilter === 'ALL';

    if (!window.location.search && isDefaultState) {
      return;
    }

    const nextQuery = serializeFloorplanUrlState(currentUrlState);
    const nextSearch = `?${nextQuery}`;
    if (window.location.search === nextSearch) {
      lastWrittenSearchRef.current = nextSearch;
      return;
    }
    lastWrittenSearchRef.current = nextSearch;
    window.history.replaceState(null, '', nextSearch);
  }, [urlHydrated, currentUrlState]);

  const studyRecommendations = useMemo(() => {
    const candidates: Array<{
      room: RoomResponse;
      bay: AnonymousMicroZone;
      areaM2: number;
      score: number;
      reasonVi: string;
    }> = [];

    visibleFloorRooms.forEach((room, idx) => {
      const preset = resolveRoomPreset(room, idx);
      const roomType = preset?.roomType ?? room.type ?? 'STUDY_ROOM';

      if (roomType === 'BOOK_STORAGE') return;

      const tel = roomTelemetryMap[room.id];
      if (!tel || tel.isSynthetic || room.id.startsWith('PRESET_')) return;
      const bays = synthesizeAnonymousMicroZones(room, tel, idx);
      const areaM2 = preset?.areaM2 ?? 120;

      for (const bay of bays) {
        let matchScore = bay.metrics.comfortScore;
        let reasonVi = `${bay.metrics.temperature}°C · ${bay.metrics.noiseAvg} dBA · ${bay.metrics.lux} lx`;

        if (studyFilter === 'quiet') {
          if (bay.metrics.noiseAvg <= 42) matchScore += 25;
          else if (bay.metrics.noiseAvg <= 46) matchScore += 10;
          else matchScore -= 20;
          if (bay.tags.includes('quiet')) matchScore += 15;
          reasonVi = `Yên tĩnh ${bay.metrics.noiseAvg} dBA (< 42 dBA) · ${bay.metrics.temperature}°C · ${bay.seatCapacity} chỗ`;
        } else if (studyFilter === 'group') {
          if (bay.tags.includes('group') || areaM2 <= 60) matchScore += 35;
          else matchScore -= 15;
          reasonVi = `Thảo luận nhóm (${bay.seatCapacity} chỗ) · Cách âm tốt · Wi-Fi ${bay.metrics.wifiRssi} dBm`;
        } else if (studyFilter === 'bright_cool') {
          if (
            bay.metrics.lux >= 300 &&
            bay.metrics.lux <= 580 &&
            bay.metrics.temperature <= 23.5
          ) {
            matchScore += 28;
          }
          if (bay.tags.includes('window') || bay.tags.includes('ac_cool')) {
            matchScore += 12;
          }
          reasonVi = `Sáng chuẩn ${bay.metrics.lux} lx · Mát ${bay.metrics.temperature}°C · Ẩm ${bay.metrics.humidity}%`;
        } else if (studyFilter === 'multimedia') {
          if (
            bay.tags.includes('multimedia') ||
            room.name.toLowerCase().includes('multimedia')
          ) {
            matchScore += 32;
          }
          reasonVi = `Tra cứu CSDL & PC · Wi-Fi ${bay.metrics.wifiRssi} dBm · ${bay.metrics.temperature}°C`;
        }

        candidates.push({
          room,
          bay,
          areaM2,
          score: matchScore,
          reasonVi,
        });
      }
    });

    return candidates.sort((a, b) => b.score - a.score).slice(0, 4);
  }, [visibleFloorRooms, roomTelemetryMap, studyFilter]);

  const librarianAdvisories = useMemo(() => {
    const list: Array<{
      id: string;
      roomId: string;
      deviceId?: string;
      roomCode: string;
      roomName: string;
      roomType: string;
      zoneCode: string;
      category: 'mold_humidity' | 'noise' | 'heat' | 'air';
      badgeText: string;
      valueText: string;
      recommendation: string;
      targetLayer: HeatmapLayerMetric;
    }> = [];

    visibleFloorRooms.forEach((room, idx) => {
      const preset = resolveRoomPreset(room, idx);
      const roomType = preset?.roomType ?? room.type ?? 'STUDY_ROOM';
      const zoneCode = preset?.zoneCode ?? 'ZONE_A';
      const tel = roomTelemetryMap[room.id];
      if (!tel || tel.isSynthetic || room.id.startsWith('PRESET_')) return;

      const resolved = resolveRoomThresholds(roomType, room.thresholds);
      const hum = tel.environment?.humidity;
      const noise = tel.acoustics?.noiseAvg;
      const temp = tel.environment?.temperature;
      const pm25 = tel.airQuality?.pm2_5;

      const humCrit = resolved.humidityMax;
      const humWarn =
        roomType === 'BOOK_STORAGE'
          ? Math.max(resolved.humidityMin, humCrit - 2.5)
          : humCrit;
      if (
        (roomType === 'BOOK_STORAGE' || room.thresholds?.humidityMax != null) &&
        typeof hum === 'number' &&
        Number.isFinite(hum) &&
        hum >= humWarn
      ) {
        list.push({
          id: `adv-hum-${room.id}`,
          roomId: room.id,
          roomCode: room.code,
          roomName: room.name,
          roomType,
          zoneCode,
          category: 'mold_humidity',
          badgeText:
            roomType === 'BOOK_STORAGE'
              ? 'Bảo quản Kho sách (Độ ẩm)'
              : 'Độ ẩm cao',
          valueText: `${hum.toFixed(1)}%RH`,
          recommendation: `Phòng "${room.name}" có độ ẩm tiến sát/vượt ngưỡng ${humCrit}%RH. Kiểm tra máy hút ẩm và thông gió.`,
          targetLayer: 'humidity',
        });
      }

      const noiseCrit = resolved.noiseAvgMax;
      const noiseWarn = Math.max(45.0, Math.round(noiseCrit * 0.85));
      if (
        roomType === 'STUDY_ROOM' &&
        typeof noise === 'number' &&
        Number.isFinite(noise) &&
        noise >= noiseWarn
      ) {
        list.push({
          id: `adv-noise-${room.id}`,
          roomId: room.id,
          roomCode: room.code,
          roomName: room.name,
          roomType,
          zoneCode,
          category: 'noise',
          badgeText: 'Nhắc nhở trật tự phòng đọc',
          valueText: `${noise.toFixed(1)} dBA`,
          recommendation: `Phòng đọc "${room.name}" tiến sát ngưỡng ${noiseCrit} dBA. Nhắc độc giả giữ trật tự hoặc chuyển sang phòng nhóm.`,
          targetLayer: 'noiseAvg',
        });
      }

      const tempCrit = resolved.tempMax;
      const tempWarn =
        roomType === 'BOOK_STORAGE'
          ? Math.min(tempCrit, 22.0)
          : Math.min(tempCrit - 3.0, 28.0);
      if (typeof temp === 'number' && Number.isFinite(temp) && temp >= tempWarn) {
        list.push({
          id: `adv-heat-${room.id}`,
          roomId: room.id,
          roomCode: room.code,
          roomName: room.name,
          roomType,
          zoneCode,
          category: 'heat',
          badgeText: 'Điều chỉnh làm mát',
          valueText: `${temp.toFixed(1)}°C`,
          recommendation: `Nhiệt độ tại "${room.name}" chạm ${temp.toFixed(1)}°C (ngưỡng ${tempCrit}°C). Hạ rèm hoặc tăng làm mát điều hòa.`,
          targetLayer: 'temperature',
        });
      }

      const pmCrit = resolved.pm25Max;
      const pmWarn = Math.round(pmCrit * 0.7);
      if (typeof pm25 === 'number' && Number.isFinite(pm25) && pm25 >= pmWarn) {
        list.push({
          id: `adv-air-${room.id}`,
          roomId: room.id,
          roomCode: room.code,
          roomName: room.name,
          roomType,
          zoneCode,
          category: 'air',
          badgeText: 'Tăng cấp khí tươi AHU',
          valueText: `${pm25.toFixed(1)} µg/m³`,
          recommendation: `Mật độ bụi mịn PM2.5 tại "${room.name}" tăng cao (ngưỡng ${pmCrit} µg/m³). Kiểm tra lọc khí hoặc tăng cấp khí tươi.`,
          targetLayer: 'pm2_5',
        });
      }
    });

    return list;
  }, [visibleFloorRooms, roomTelemetryMap]);

  const maintenanceDiagnostics = useMemo(() => {
    const onlineCount = floorDevices.filter(
      (d) => d.online || d.connectionState === 'ONLINE'
    ).length;
    const offlineDevices = floorDevices.filter(
      (d) => !d.online && d.connectionState !== 'ONLINE'
    );
    const weakWifiRooms: Array<{ room: RoomResponse; rssi: number }> = [];
    const hvacImbalanceRooms: Array<{
      room: RoomResponse;
      deltaT: number;
      minT: number;
      maxT: number;
    }> = [];
    const blindspotRooms: Array<{
      room: RoomResponse;
      blindspotPct: number;
    }> = [];

    if (!isMaintenanceView) {
      return {
        totalDevices: floorDevices.length,
        onlineCount,
        offlineDevices,
        weakWifiRooms,
        hvacImbalanceRooms,
        blindspotRooms,
      };
    }

    visibleFloorRooms.forEach((room) => {
      if (room.id.startsWith('PRESET_')) return;
      const tel = roomTelemetryMap[room.id];
      const roomDevs = floorDevices.filter((d) => d.roomId === room.id);
      const onlineDevs = roomDevs.filter(
        (d) => d.online || d.connectionState === 'ONLINE'
      );

      if (
        typeof tel?.wifiRssi === 'number' &&
        classifyWifiRssi(tel.wifiRssi).isWeak
      ) {
        weakWifiRooms.push({ room, rssi: tel.wifiRssi });
      }

      const realTemps = onlineDevs
        .map((d) => deviceTelemetryMap[d.id]?.environment?.temperature)
        .filter((t): t is number => typeof t === 'number' && Number.isFinite(t));
      if (realTemps.length >= 2) {
        const minT = Math.min(...realTemps);
        const maxT = Math.max(...realTemps);
        const deltaT = +(maxT - minT).toFixed(1);
        if (deltaT >= 1.5) {
          hvacImbalanceRooms.push({ room, deltaT, minT, maxT });
        }
      }

      const bsRatio = roomBlindspotRatioMap[room.id];
      if (typeof bsRatio === 'number' && bsRatio >= 0.15) {
        blindspotRooms.push({
          room,
          blindspotPct: Math.round(bsRatio * 100),
        });
      }
    });

    return {
      totalDevices: floorDevices.length,
      onlineCount,
      offlineDevices,
      weakWifiRooms,
      hvacImbalanceRooms,
      blindspotRooms,
    };
  }, [
    isMaintenanceView,
    floorDevices,
    visibleFloorRooms,
    roomTelemetryMap,
    deviceTelemetryMap,
    roomBlindspotRatioMap,
  ]);

  const handleSelectRoom = useCallback((room: RoomResponse) => {
    setSelectedRoomId(room.id);
    setFocusedDeviceId(null);
  }, []);

  const handleSelectDevice = useCallback(
    (device: DeviceResponse, room?: RoomResponse) => {
      if (room) setSelectedRoomId(room.id);
      setFocusedDeviceId(device.id);
    },
    []
  );

  const handleSelectBay = useCallback(
    (bay: AnonymousMicroZone, room: RoomResponse) => {
      setSelectedRoomId(room.id);
      setSelectedBayId(bay.bayId);
    },
    []
  );

  const handleUpdateFurnitureItems = useCallback(
    (nextItems: FurnitureItem[]) => {
      if (!selectedRoomId) return;
      setFurnitureDraftByRoom((prev) => ({
        ...prev,
        [selectedRoomId]: nextItems,
      }));
    },
    [selectedRoomId]
  );

  const handleCommitFurnitureItems = useCallback(
    (nextItems: FurnitureItem[]) => {
      if (!selectedRoomId) return;
      commitRoomFurnitureItems(selectedRoomId, nextItems);
    },
    [selectedRoomId, commitRoomFurnitureItems]
  );

  if (!canViewFloorplan) {
    return (
      <div className="space-y-6">
        <ForbiddenState />
      </div>
    );
  }

  return (
    <div
      ref={workspaceFullscreenRef}
      data-testid="floorplan-workspace"
      className={
        isFullscreen
          ? 'flex h-screen w-full flex-col gap-1.5 overflow-y-auto bg-canvas p-2.5'
          : 'w-full max-w-none space-y-1.5'
      }
    >

      {!isStudentView && capabilities.canViewAlerts && (
        <div
          data-testid="alert-live-region"
          role="alert"
          aria-live="assertive"
          className="sr-only"
        >
          {liveAlertAnnouncement}
        </div>
      )}

      {realBuildingRooms.map((r) => (
        <RoomStreamSubscriber key={r.id} roomId={r.id} />
      ))}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <h1 className="text-page-title font-semibold tracking-tight text-ink">
            {fp.title}
          </h1>

          <nav
            aria-label={fp.breadcrumbAriaLabel}
            data-testid="floorplan-breadcrumb"
            className="hidden items-center gap-1.5 text-caption text-ink-muted sm:flex"
          >
            <button
              type="button"
              data-testid="breadcrumb-floor-btn"
              onClick={() => {
                setSelectedRoomId(null);
                setZoomedRoomId(null);
                setFocusedDeviceId(null);
                setSelectedBayId(null);
              }}
              className={`rounded font-medium transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                !selectedRoom ? 'text-ink' : 'text-primary hover:underline'
              }`}
            >
              {fp.floorOption(selectedFloor)}
            </button>
            <span aria-hidden="true" className="text-ink-subtle">
              ›
            </span>
            {selectedRoom ? (
              <span
                data-testid="breadcrumb-room-label"
                className="max-w-[200px] truncate font-medium text-ink"
                title={`${selectedRoom.code} — ${selectedRoom.name}`}
              >
                {selectedRoom.code} — {selectedRoom.name}
              </span>
            ) : (
              <span className="text-ink-muted">
                {fp.roomsCountLabel(visibleFloorRooms.length)}
              </span>
            )}
          </nav>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {!isStudentView && (
            <button
              type="button"
              data-testid="only-exceeding-toggle"
              aria-pressed={onlyExceedingThreshold}
              onClick={() => setOnlyExceedingThreshold((v) => !v)}
              className={`h-8 rounded-control border px-2.5 text-caption font-medium transition-colors ${
                onlyExceedingThreshold
                  ? 'border-status-warn-border bg-status-warn-bg text-status-warn'
                  : 'border-border-strong bg-surface text-ink hover:bg-page'
              }`}
              title={fp.controls.onlyExceedingThresholdTitle}
            >
              {fp.controls.onlyExceedingThreshold}
            </button>
          )}

          {!isStudentView && (
            <button
              type="button"
              data-testid="reliability-toggle-btn"
              aria-pressed={showReliabilityLayer}
              onClick={() => setShowReliabilityLayer((v) => !v)}
              className={`h-8 rounded-control border px-2.5 text-caption font-medium transition-colors ${
                showReliabilityLayer
                  ? 'border-primary bg-primary-soft text-primary'
                  : 'border-border-strong bg-surface text-ink hover:bg-page'
              }`}
              title={fp.controls.reliabilityLayerTitle}
            >
              {fp.controls.reliabilityLayer}
            </button>
          )}

          <button
            type="button"
            data-testid="furniture-layer-toggle-btn"
            aria-pressed={showFurnitureLayer}
            onClick={() => setShowFurnitureLayer((v) => !v)}
            className={`h-8 rounded-control border px-2.5 text-caption font-medium transition-colors ${
              showFurnitureLayer
                ? 'border-status-good-border bg-status-good-bg text-status-good'
                : 'border-border-strong bg-surface text-ink hover:bg-page'
            }`}
          >
            {fp.furniture.layerToggle}
          </button>

          {canEditFurnitureInCurrentView && (
            <button
              type="button"
              data-testid="furniture-edit-toggle-btn"
              aria-pressed={furnitureEditMode}
              onClick={() => {
                const nextEdit = !furnitureEditMode;
                setFurnitureEditMode(nextEdit);
                if (nextEdit) {
                  setShowFurnitureLayer(true);
                  const targetRoomId =
                    selectedRoomId ??
                    (realFloorRooms[0] ?? visibleFloorRooms[0])?.id ??
                    null;
                  if (targetRoomId) {
                    setSelectedRoomId(targetRoomId);
                    setZoomedRoomId(targetRoomId);
                  }
                  if (
                    typeof window !== 'undefined' &&
                    window.innerWidth < 1440
                  ) {
                    window.dispatchEvent(
                      new CustomEvent('tqb:sidebar-collapse', {
                        detail: { collapsed: true },
                      })
                    );
                  }
                } else {
                  setSelectedFurnitureIds([]);
                }
              }}
              className={`h-8 rounded-control border px-2.5 text-caption font-medium transition-colors ${
                furnitureEditMode
                  ? 'border-primary bg-primary text-surface'
                  : 'border-border-strong bg-surface text-ink hover:bg-page'
              }`}
            >
              {furnitureEditMode
                ? fp.furniture.exitEdit
                : fp.furniture.editButton}
            </button>
          )}
        </div>
      </div>

      <div className="flex h-9 flex-nowrap items-center gap-2 overflow-x-auto rounded-surface border border-border-base bg-surface px-2">
        <div
          className="flex shrink-0 items-center gap-1"
          role="group"
          aria-label={fp.floorsAllGroupAriaLabel}
        >
          {floorOptions.map((f) => {
            const active = selectedFloor === f;
            return (
              <button
                key={f}
                type="button"
                onClick={() => {
                  setSelectedFloor(f);
                  setSelectedRoomId(null);
                  setZoomedRoomId(null);
                  setFocusedDeviceId(null);
                  setSelectedBayId(null);
                }}
                className={`h-7 whitespace-nowrap rounded-control border px-2.5 text-caption font-medium transition-colors ${
                  active
                    ? 'border-primary bg-primary-soft text-primary'
                    : 'border-transparent text-ink-muted hover:bg-page hover:text-ink'
                }`}
              >
                {fp.floorOption(f)}
              </button>
            );
          })}
        </div>

        <span className="h-4 w-px shrink-0 bg-border-base" aria-hidden="true" />

        <div
          className="flex shrink-0 items-center gap-1"
          role="group"
          aria-label={fp.metricGroupAriaLabel}
        >
          {LAYER_OPTIONS.map((opt) => {
            const active = selectedLayer === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                data-testid={`layer-btn-${opt.key}`}
                aria-pressed={active}
                onClick={() => setSelectedLayer(opt.key)}
                className={`h-7 whitespace-nowrap rounded-control border px-2.5 text-caption font-medium transition-colors ${
                  active
                    ? 'border-primary bg-primary-soft text-primary'
                    : 'border-transparent text-ink-muted hover:bg-page hover:text-ink'
                }`}
              >
                {fp.metricShortLabels[opt.key] ?? opt.shortLabel}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setIncludeTqbArchitecturePresets((v) => !v)}
          className={`ml-auto h-7 shrink-0 whitespace-nowrap rounded-control border px-2.5 text-caption font-medium transition-colors ${
            includeTqbArchitecturePresets
              ? 'border-primary bg-primary-soft text-primary'
              : 'border-border-base bg-surface text-ink-muted hover:text-ink'
          }`}
        >
          CAD ({visibleFloorRooms.length})
        </button>
      </div>

      {!stompConnected && (
        <div
          role="status"
          data-testid="ws-reconnecting-banner"
          className="rounded-surface border border-status-warn-border bg-status-warn-bg px-3 py-2 text-caption text-status-warn"
        >
          {locale === 'en'
            ? 'Real-time stream disconnected. Polling every 15 seconds.'
            : UI_TEXT_VI.wsReconnectingBanner}
        </div>
      )}

      {!isStudentView &&
        (offlineFloorDevices.length > 0 || staleFloorRooms.length > 0) && (
          <div
            role="status"
            data-testid="silent-sensor-banner"
            className="flex flex-wrap items-center justify-between gap-2 rounded-surface border border-status-warn-border bg-status-warn-bg px-3 py-2 text-caption text-status-warn"
          >
            <span>
              {offlineFloorDevices.length > 0 &&
                `${offlineFloorDevices.length} ${
                  locale === 'en'
                    ? 'sensor(s) silent or disconnected'
                    : 'cảm biến đang im lặng/mất kết nối'
                }`}
              {offlineFloorDevices.length > 0 &&
                staleFloorRooms.length > 0 &&
                ' · '}
              {staleFloorRooms.length > 0 &&
                `${staleFloorRooms.length} ${
                  locale === 'en'
                    ? 'room(s) with data delayed > 2 min'
                    : 'phòng dữ liệu trễ > 2 phút'
                }`}
            </span>
            <button
              type="button"
              data-testid="silent-sensor-inspect-btn"
              onClick={() => {
                setShowReliabilityLayer(true);
                setShowBlindspots(true);
                const targetRoomId =
                  offlineFloorDevices[0]?.roomId ?? staleFloorRooms[0]?.id;
                if (targetRoomId) {
                  setSelectedRoomId(targetRoomId);
                  setZoomedRoomId(targetRoomId);
                }
              }}
              className="h-7 rounded-control border border-status-warn-border bg-surface px-2.5 text-caption font-medium text-status-warn hover:bg-page"
            >
              {fp.controls.drawerOpen}
            </button>
          </div>
        )}

      {roomsQuery.isError && (
        <ErrorBanner
          message={fp.panels.noSensorData}
          onRetry={() => void roomsQuery.refetch()}
        />
      )}

      {alertsQuery.isError && !isStudentView && capabilities.canViewAlerts && (
        <ErrorBanner
          message={
            locale === 'en'
              ? 'Unable to load floor alerts.'
              : 'Không thể tải danh sách cảnh báo trên bản đồ.'
          }
          onRetry={() => void alertsQuery.refetch()}
        />
      )}

      {devicesQuery.isError && !isStudentView && capabilities.canViewDevices && (
        <ErrorBanner
          message={
            locale === 'en'
              ? 'Unable to load floor devices.'
              : 'Không thể tải danh sách cảm biến trên bản đồ.'
          }
          onRetry={() => void devicesQuery.refetch()}
        />
      )}

      {allRoomsQuery.data &&
        allRoomsQuery.data.totalElements > allBackendRooms.length && (
          <div
            role="status"
            className="rounded-surface border border-status-warn-border bg-status-warn-bg px-3 py-2 text-caption text-status-warn"
          >
            {locale === 'en'
              ? `Showing ${allBackendRooms.length} of ${allRoomsQuery.data.totalElements} rooms (100-room limit).`
              : `Đang hiển thị ${allBackendRooms.length}/${allRoomsQuery.data.totalElements} phòng (giới hạn 100 phòng).`}
          </div>
        )}

      {roomsQuery.isLoading ? (
        <Skeleton className="h-[520px] w-full" />
      ) : visibleFloorRooms.length === 0 ? (
        <EmptyState
          title={UI_TEXT_VI.emptyRoomsFloor}
          description={fp.kiosk.emptyFloor}
        />
      ) : (
        <div className="space-y-3">
          <div className="w-full">
            <div
              className={`relative min-w-0 w-full ${
                selectedRoom
                  ? 'flex flex-col gap-3 lg:flex-row lg:items-start'
                  : ''
              }`}
              data-testid="floorplan-main-stage"
              data-drawer-open={selectedRoom ? 'true' : 'false'}
            >
              <div className="relative min-w-0 flex-1 overflow-hidden rounded-surface border border-border-base bg-[#FFFFFF]">
                <FloorplanCanvas
                  rooms={visibleFloorRooms}
                  devices={floorDevices}
                  roomTelemetryMap={effectiveRoomTelemetryMap}
                  deviceTelemetryMap={effectiveDeviceTelemetryMap}
                  activeFloor={selectedFloor}
                  layer={selectedLayer}
                  selectedRoomId={selectedRoomId}
                  onSelectRoom={handleSelectRoom}
                  onSelectDevice={handleSelectDevice}
                  focusedDeviceId={focusedDeviceId}
                  alertingDeviceIds={alertingDeviceIds}
                  zoomedRoomId={zoomedRoomId}
                  onZoomRoomChange={setZoomedRoomId}
                  selectedBayId={selectedBayId}
                  onSelectBay={handleSelectBay}
                  showBlindspots={showBlindspots}
                  showReliabilityLayer={showReliabilityLayer}
                  roomReliabilityMap={roomReliabilityMap}
                  showTechOverlay={isMaintenanceView}
                  defaultLabelDensity="clean"
                  highlightedZoneIds={
                    onlyAssignedZones ? assignedZones : undefined
                  }
                  firingRoomIds={firingRoomIds}
                  roomAlertCounts={roomAlertCounts}
                  roomAlertSeverities={roomAlertSeverities}
                  overdueRoomIds={overdueRoomIds}
                  activeStatusFilter={statusFilter}
                  roomMatchesFilterMap={roomMatchesFilterMap}
                  onlyExceedingThreshold={onlyExceedingThreshold}
                  roomTelemetryHistoryMap={roomTelemetryHistoryMap}
                  initialViewport={restoredInitialViewport}
                  onViewportChange={setViewportState}
                  roomDeltaMap={roomDeltaMap}
                  playbackRoomStateMap={activePlaybackFrame?.roomStates}
                  isFullscreen={isFullscreen}
                  onToggleFullscreen={handleToggleFullscreen}
                  maxViewportHeightPx={maxViewportHeightPx}
                  showFurnitureLayer={showFurnitureLayer}
                  furnitureItems={
                    furnitureEditMode && selectedRoom
                      ? selectedRoomFurnitureItems
                      : floorFurnitureItems
                  }
                  furnitureOpacity={furnitureOpacity}
                  furnitureEditMode={
                    furnitureEditMode && canEditFurnitureInCurrentView
                  }
                  selectedFurnitureIds={selectedFurnitureIds}
                  invalidFurnitureIds={invalidFurnitureIds}
                  invalidFurnitureReasons={
                    furnitureEditMode
                      ? selectedRoomFurnitureValidation?.errorsByItemId
                      : undefined
                  }
                  hideSensitiveFurniture={hideSensitiveFurniture}
                  furnitureCatalog={FURNITURE_CATALOG}
                  snapFurnitureGrid={snapFurnitureGrid}
                  snapStepM={0.1}
                  onSelectFurnitureIds={setSelectedFurnitureIds}
                  onUpdateFurnitureItems={handleUpdateFurnitureItems}
                  onCommitFurnitureItems={handleCommitFurnitureItems}
                  nowMs={nowMs}
                />
                <FloorplanLegend
                  layer={selectedLayer}
                  onlyExceedingThreshold={onlyExceedingThreshold}
                  activeRoomTypes={visibleFloorRooms.map(
                    (r) => r.type ?? 'STUDY_ROOM'
                  )}
                  showReliabilityKey={showReliabilityLayer}
                  floating
                  className="m-2 lg:absolute lg:bottom-3 lg:left-3 lg:z-20 lg:m-0 lg:max-w-sm"
                />
              </div>

            {selectedRoom && (
              <aside
                role="complementary"
                data-testid="room-detail-drawer"
                aria-label={`${fp.controls.viewRoomDetail}: ${selectedRoom.name}`}
                style={
                  maxViewportHeightPx
                    ? { maxHeight: `${Math.max(460, maxViewportHeightPx + 40)}px` }
                    : undefined
                }
                className="w-full shrink-0 space-y-3.5 overflow-y-auto rounded-surface border border-border-base bg-surface p-4 lg:w-[332px] xl:w-[352px]"
              >
                <div className="flex items-start justify-between gap-2 border-b border-border-subtle pb-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 text-caption text-ink-muted">
                      <span className="font-mono font-semibold text-ink">
                        {selectedRoom.code}
                      </span>
                      {(selectedRoom.id.startsWith('PRESET_') ||
                        selectedRoomTelemetry?.isSynthetic) && (
                        <span className="rounded border border-status-warn-border bg-status-warn-bg px-1.5 py-0.5 font-sans text-caption font-medium text-status-warn">
                          {fp.panels.presetBadge}
                        </span>
                      )}
                      {isTelemetryStale(
                        selectedRoomTelemetry?.timestamp,
                        nowMs,
                        selectedRoomTelemetry?.isSynthetic ||
                          selectedRoom.id.startsWith('PRESET_')
                      ) && (
                        <span className="rounded border border-border-base bg-page px-1.5 py-0.5 font-sans text-caption font-medium text-ink-muted">
                          {fp.reliability.STALE.badge}
                        </span>
                      )}
                      <span>·</span>
                      <span>{fp.floorOption(selectedRoom.floor)}</span>
                      {selectedRoomPreset && (
                        <>
                          <span>·</span>
                          <span>{selectedRoomPreset.areaM2} m²</span>
                        </>
                      )}
                      <span>·</span>
                      <span>
                        {selectedRoom.capacity ??
                          selectedRoomPreset?.capacity ??
                          60}
                      </span>
                    </div>
                    <h2 className="mt-1 truncate text-section font-semibold text-ink">
                      {selectedRoom.name}
                    </h2>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {canEditFurnitureInCurrentView && (
                      <button
                        type="button"
                        data-testid="drawer-furniture-edit-btn"
                        aria-pressed={furnitureEditMode}
                        onClick={() => {
                          const next = !furnitureEditMode;
                          setFurnitureEditMode(next);
                          if (next) {
                            setShowFurnitureLayer(true);
                            setZoomedRoomId(selectedRoom.id);
                            if (
                              typeof window !== 'undefined' &&
                              window.innerWidth < 1440
                            ) {
                              window.dispatchEvent(
                                new CustomEvent('tqb:sidebar-collapse', {
                                  detail: { collapsed: true },
                                })
                              );
                            }
                          } else {
                            setSelectedFurnitureIds([]);
                          }
                        }}
                        className={`btn-sm h-7 rounded-md border px-2 text-caption font-medium transition-colors ${
                          furnitureEditMode
                            ? 'border-sky-600 bg-sky-700 text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {furnitureEditMode ? 'Xong nội thất' : 'Nội thất'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setZoomedRoomId(
                          zoomedRoomId === selectedRoom.id
                            ? null
                            : selectedRoom.id
                        )
                      }
                      className="btn-secondary btn-sm h-7 px-2 text-caption"
                    >
                      {zoomedRoomId === selectedRoom.id ? 'Thu nhỏ' : 'Phóng to'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedRoomId(null);
                        setZoomedRoomId(null);
                        setFocusedDeviceId(null);
                      }}
                      aria-label="Đóng bảng chi tiết"
                      className="btn-icon h-7 w-7"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50/60 px-3 py-2">
                  <GradeBadge
                    grade={selectedRoomTelemetry?.comfortScore?.grade}
                    score={selectedRoomTelemetry?.comfortScore?.overall}
                  />
                  <div className="flex items-baseline gap-0.5">
                    <span className="text-lg font-semibold tabular-nums text-slate-900">
                      {formatMetrics.comfortScore(
                        selectedRoomTelemetry?.comfortScore?.overall
                      )}
                    </span>
                    <span className="text-caption text-slate-400">/100</span>
                  </div>
                </div>

                {!isStudentView &&
                  (selectedRoomDelta || selectedRoomPlaybackState) && (
                    <div
                      data-testid="drawer-time-analysis-card"
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-200 bg-sky-50/80 px-3 py-2 text-xs"
                    >
                      {selectedRoomDelta && (
                        <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                          <span className="text-slate-600">Biến động -1h:</span>
                          <span data-testid="drawer-delta-1h" className="tabular-nums text-sky-900">
                            {selectedRoomDelta.textWithContext}
                          </span>
                        </div>
                      )}
                      {selectedRoomPlaybackState && (
                        <div className="flex items-center gap-1.5 font-semibold">
                          <span className="text-slate-600">Phát lại sự cố:</span>
                          <span
                            data-testid="drawer-playback-role"
                            className={`rounded px-1.5 py-0.5 ${
                              selectedRoomPlaybackState.propagationRole === 'ORIGIN'
                                ? 'bg-rose-100 text-rose-900'
                                : selectedRoomPlaybackState.propagationRole === 'SPREAD'
                                  ? 'bg-amber-100 text-amber-900'
                                  : 'bg-slate-200 text-slate-800'
                            }`}
                          >
                            {selectedRoomPlaybackState.propagationLabelVi}
                          </span>
                        </div>
                      )}
                    </div>
                  )}

                {!isStudentView && selectedRoomReliability && (
                  <div
                    data-testid="drawer-reliability-card"
                    title={selectedRoomReliability.tooltipText}
                    className="rounded-lg border border-slate-200 bg-slate-50/80 px-3 py-2 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-800">
                        Độ tin cậy số liệu
                      </span>
                      <div className="flex items-center gap-1.5">
                        <span className="rounded bg-slate-200/80 px-1.5 py-0.5 font-mono text-caption font-semibold text-slate-800">
                          {selectedRoomReliability.qualityLabel}
                        </span>
                        <span className="font-semibold text-slate-900">
                          {selectedRoomReliability.badgeText}
                        </span>
                      </div>
                    </div>
                    <p className="mt-1 text-caption leading-snug text-slate-600">
                      {selectedRoomReliability.tooltipText}
                    </p>
                    <div className="mt-1 flex items-center justify-between text-caption text-slate-500">
                      <span>
                        Cập nhật: {selectedRoomReliability.relativeTimeText}
                      </span>
                      {selectedRoomReliability.totalDeviceCount > 0 && (
                        <span>
                          Trạm hoạt động:{' '}
                          {selectedRoomReliability.onlineDeviceCount}/
                          {selectedRoomReliability.totalDeviceCount}
                        </span>
                      )}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div className="rounded-lg border border-slate-100 bg-slate-50/40 p-2">
                    <span className="block text-caption text-slate-500">Độ ồn</span>
                    <span className="mt-0.5 block font-semibold tabular text-slate-800">
                      {formatMetrics.noise(
                        selectedRoomTelemetry?.acoustics?.noiseAvg
                      )}
                    </span>
                  </div>
                  <div className="rounded-lg border border-slate-100 bg-slate-50/40 p-2">
                    <span className="block text-caption text-slate-500">Nhiệt độ</span>
                    <span className="mt-0.5 block font-semibold tabular text-slate-800">
                      {formatMetrics.temperature(
                        selectedRoomTelemetry?.environment?.temperature
                      )}
                    </span>
                  </div>
                  <div className="rounded-lg border border-slate-100 bg-slate-50/40 p-2">
                    <span className="block text-caption text-slate-500">Độ ẩm</span>
                    <span className="mt-0.5 block font-semibold tabular text-slate-800">
                      {formatMetrics.humidity(
                        selectedRoomTelemetry?.environment?.humidity
                      )}
                    </span>
                  </div>
                  <div className="rounded-lg border border-slate-100 bg-slate-50/40 p-2">
                    <span className="block text-caption text-slate-500">
                      Ánh sáng
                    </span>
                    <span className="mt-0.5 block font-semibold tabular text-slate-800">
                      {formatMetrics.lux(selectedRoomTelemetry?.environment?.lux)}
                    </span>
                  </div>
                  <div className="rounded-lg border border-slate-100 bg-slate-50/40 p-2">
                    <span className="block text-caption text-slate-500">CO2</span>
                    <span className="mt-0.5 block font-semibold tabular text-slate-800">
                      {formatMetrics.co2(selectedRoomTelemetry?.environment?.co2)}
                    </span>
                  </div>
                  <div className="rounded-lg border border-slate-100 bg-slate-50/40 p-2">
                    <span className="block text-caption text-slate-500">PM2.5</span>
                    <span className="mt-0.5 block font-semibold tabular text-slate-800">
                      {formatMetrics.pm(
                        selectedRoomTelemetry?.airQuality?.pm2_5
                      )}
                    </span>
                  </div>
                  <div className="rounded-lg border border-slate-100 bg-slate-50/40 p-2">
                    <span className="block text-caption text-slate-500">Wi-Fi</span>
                    <span className="mt-0.5 block font-semibold tabular text-slate-800">
                      {formatMetrics.rssi(selectedRoomTelemetry?.wifiRssi)}
                    </span>
                  </div>
                </div>

                {!isStudentView &&
                  focusedDevice &&
                  focusedDevice.roomId === selectedRoom.id && (
                    <div className="rounded-lg border border-rose-300 bg-rose-50/70 p-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-rose-900">
                          <MapPin className="h-3.5 w-3.5 text-rose-600" />
                          <span>Node cảm biến đang định vị</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => setFocusedDeviceId(null)}
                          className="text-caption font-medium text-rose-700 hover:underline"
                        >
                          Bỏ ghim
                        </button>
                      </div>
                      <div className="mt-1.5 flex items-center justify-between gap-2 rounded border border-rose-200 bg-white px-2.5 py-1.5">
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-slate-900">
                            {focusedDevice.name}
                          </p>
                          <p className="font-mono text-caption text-rose-700">
                            {focusedDevice.hardwareId}
                          </p>
                        </div>
                        <ConnectionBadge online={focusedDevice.online} />
                      </div>
                    </div>
                  )}

                {!isStudentView && selectedRoomAlerts.length > 0 && (
                  <AlertInspectorDrawer
                    alerts={selectedRoomAlerts}
                    room={selectedRoom}
                    nowMs={nowMs}
                    overdueAlertMs={TIMING_CONFIG.overdueAlertMs}
                    canAcknowledge={capabilities.canAcknowledgeAlert}
                    canResolve={capabilities.canResolveAlert}
                    isSubmitting={updateAlertWorkflowMutation.isPending}
                    onUpdateWorkflow={handleUpdateAlertWorkflow}
                    onAcknowledgeRoomAlerts={handleAcknowledgeRoomAlerts}
                    onFlyToAlert={focusAlertOnMap}
                  />
                )}

                {furnitureEditMode && canEditFurnitureInCurrentView && (
                  <FurnitureLayerEditor
                    room={selectedRoom}
                    roomPolygon={selectedRoomPolygon}
                    structuralColumns={selectedRoomColumns}
                    catalog={FURNITURE_CATALOG}
                    hideSensitive={hideSensitiveFurniture}
                    items={selectedRoomFurnitureItems}
                    canUndo={
                      (selectedRoomFurnitureHistory?.past.length ?? 0) > 0
                    }
                    canRedo={
                      (selectedRoomFurnitureHistory?.future.length ?? 0) > 0
                    }
                    selectedIds={selectedFurnitureIds}
                    onSelectIds={setSelectedFurnitureIds}
                    onCommitItems={(nextItems) =>
                      commitRoomFurnitureItems(selectedRoom.id, nextItems)
                    }
                    onUndo={() => handleUndoFurniture(selectedRoom.id)}
                    onRedo={() => handleRedoFurniture(selectedRoom.id)}
                    validation={selectedRoomFurnitureValidation}
                    snapEnabled={snapFurnitureGrid}
                    gridStepM={0.1}
                    onSnapEnabledChange={setSnapFurnitureGrid}
                    showLayer={showFurnitureLayer}
                    onShowLayerChange={setShowFurnitureLayer}
                    opacity={furnitureOpacity}
                    onOpacityChange={setFurnitureOpacity}
                    version={selectedRoomServerFurniture?.version ?? null}
                    updatedBy={selectedRoomServerFurniture?.updatedBy}
                    updatedAt={selectedRoomServerFurniture?.updatedAt}
                    auditHistory={
                      selectedRoomServerFurniture?.auditHistory ?? []
                    }
                    isSaving={updateFurnitureMutation.isPending}
                    hasConflict={furnitureConflictRoomId === selectedRoom.id}
                    errorMessage={furnitureErrorMsg}
                    isReadOnlyPreset={selectedRoom.id.startsWith('PRESET_')}
                    onSave={(note) =>
                      void handleSaveFurniture(selectedRoom.id, note)
                    }
                    onReload={() => void handleReloadFurniture(selectedRoom.id)}
                    onExitEdit={() => {
                      setFurnitureEditMode(false);
                      setSelectedFurnitureIds([]);
                    }}
                  />
                )}

                {selectedRoomMicroZones.length > 0 && (
                  <CollapsibleSection
                    title="Phân khu bàn đọc"
                    badge={
                      <span className="badge-neutral">
                        {selectedRoomMicroZones.length} dãy
                      </span>
                    }
                    compact
                    defaultOpen={false}
                  >
                    <div className="space-y-1.5">
                      {selectedRoomMicroZones.map((bay) => {
                        const isBayActive = bay.bayId === selectedBayId;
                        return (
                          <button
                            key={bay.bayId}
                            type="button"
                            onClick={() => {
                              setSelectedBayId(bay.bayId);
                              setZoomedRoomId(selectedRoom.id);
                            }}
                            className={`w-full rounded-md border p-2 text-left text-xs transition-colors ${
                              isBayActive
                                ? 'border-primary bg-primary-soft'
                                : 'border-border-base bg-page hover:bg-surface'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate font-medium text-slate-900">
                                {bay.nameVi}
                              </span>
                              <span className="font-mono text-caption font-semibold text-slate-700">
                                {formatLayerMetricValue(
                                  bay.metrics[selectedLayer],
                                  selectedLayer
                                )}
                              </span>
                            </div>
                            <div className="mt-1 flex items-center gap-2 font-mono text-caption text-slate-500">
                              <span>{bay.seatCapacity} chỗ</span>
                              <span>·</span>
                              <span>{bay.metrics.temperature}°C</span>
                              <span>·</span>
                              <span>{bay.metrics.noiseAvg} dBA</span>
                              <span>·</span>
                              <span>{bay.metrics.lux} lx</span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </CollapsibleSection>
                )}

                {!isStudentView &&
                  (capabilities.canViewDevices ||
                    selectedRoomDevices.length > 0) && (
                    <CollapsibleSection
                      key={focusedDeviceId ? 'dev-open' : 'dev-closed'}
                      title="Thiết bị cảm biến"
                      badge={
                        <span className="badge-neutral">
                          {selectedRoomDevices.length} trạm
                        </span>
                      }
                      compact
                      defaultOpen={Boolean(focusedDeviceId)}
                    >
                      {selectedRoomDevices.length === 0 ? (
                        <p className="text-caption text-slate-400">
                          Chưa gắn trạm đo vật lý.
                        </p>
                      ) : (
                        <div className="max-h-44 space-y-1.5 overflow-y-auto pr-1">
                          {selectedRoomDevices.map((d) => {
                            const devTel = deviceTelemetryMap[d.id];
                            const devVal = extractLayerMetricValue(
                              devTel,
                              selectedLayer
                            );
                            const isDevFocused =
                              focusedDeviceId === d.id ||
                              focusedDeviceId === d.hardwareId;
                            return (
                              <div
                                key={d.id}
                                onClick={() => setFocusedDeviceId(d.id)}
                                className={`flex cursor-pointer items-center justify-between rounded-md border p-2 text-xs transition-colors ${
                                  isDevFocused
                                    ? 'border-rose-500 bg-rose-50/60 ring-1 ring-rose-300'
                                    : 'border-slate-100 bg-slate-50/40 hover:bg-slate-100/60'
                                }`}
                              >
                                <div className="min-w-0 pr-2">
                                  <p className="truncate font-medium text-slate-800">
                                    {d.name}
                                  </p>
                                  <p className="font-mono text-caption text-slate-400">
                                    {d.hardwareId}
                                  </p>
                                </div>
                                <div className="flex shrink-0 flex-col items-end gap-1">
                                  <ConnectionBadge online={d.online} />
                                  {devVal !== null && (
                                    <span className="font-mono text-caption font-semibold tabular text-slate-700">
                                      {formatLayerMetricValue(
                                        devVal,
                                        selectedLayer
                                      )}
                                    </span>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </CollapsibleSection>
                  )}

                {!selectedRoom.id.startsWith('PRESET_') && (
                  <div className="flex items-center gap-2 border-t border-slate-100 pt-3">
                    <Link
                      href={`/rooms/${selectedRoom.id}`}
                      className="btn-primary btn-sm flex-1 text-center"
                    >
                      <span>Chi tiết phòng</span>
                      <ChevronRight className="h-3.5 w-3.5" />
                    </Link>

                    {capabilities.canManageRooms && !isStudentView && (
                      <Link
                        href={`/admin/rooms/${selectedRoom.id}/polygon`}
                        className="btn-secondary btn-sm text-center"
                      >
                        <span>Mặt bằng CAD</span>
                      </Link>
                    )}
                  </div>
                )}
              </aside>
            )}
            </div>
          </div>
        </div>
      )}

      {!roomsQuery.isLoading &&
        visibleFloorRooms.length > 0 &&
        unconfiguredRooms.length > 0 &&
        !isStudentView && (
          <CollapsibleSection
            title={
              locale === 'en'
                ? 'Rooms without saved custom polygons'
                : 'Phòng chưa lưu đa giác tùy chỉnh'
            }
            summary={
              locale === 'en'
                ? 'Using default CAD preset geometry'
                : 'Đang áp dụng đa giác CAD mặc định'
            }
            badge={
              <span className="badge-warning">
                {unconfiguredRooms.length}
              </span>
            }
            compact
            defaultOpen={false}
          >
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {unconfiguredRooms.map((room) => (
                <div
                  key={room.id}
                  className="flex items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50/50 p-2 text-xs"
                >
                  <span className="truncate font-medium text-slate-800">
                    {room.code} — {room.name}
                  </span>
                  {capabilities.canManageRooms && (
                    <Link
                      href={`/admin/rooms/${room.id}/polygon`}
                      className="btn-secondary btn-sm h-6 px-2 text-caption"
                    >
                      Sửa CAD
                    </Link>
                  )}
                </div>
              ))}
            </div>
          </CollapsibleSection>
        )}

      {isStudentView ? (
        <CollapsibleSection
          title="Gợi ý chỗ ngồi học tối ưu"
          summary={
            studyRecommendations[0]
              ? `Đề xuất #1: ${studyRecommendations[0].bay.nameVi} (${studyRecommendations[0].room.code} · ${studyRecommendations[0].bay.metrics.comfortScore}đ)`
              : 'Chọn nhu cầu học tập để định vị dãy bàn'
          }
          badge={
            <span className="badge-neutral">
              {studyRecommendations.length} đề xuất
            </span>
          }
          compact
          defaultOpen={false}
        >
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  {
                    key: 'quiet',
                    label: 'Yên tĩnh (< 42 dBA)',
                    layer: 'noiseAvg' as HeatmapLayerMetric,
                  },
                  {
                    key: 'group',
                    label: 'Thảo luận nhóm (Tầng 5)',
                    layer: 'comfortScore' as HeatmapLayerMetric,
                  },
                  {
                    key: 'bright_cool',
                    label: 'Đủ sáng & Mát mẻ',
                    layer: 'lux' as HeatmapLayerMetric,
                  },
                  {
                    key: 'multimedia',
                    label: 'Multimedia / PC',
                    layer: 'comfortScore' as HeatmapLayerMetric,
                  },
                ] as const
              ).map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    setStudyFilter(item.key);
                    setSelectedLayer(item.layer);
                    if (item.key === 'group' && selectedFloor !== 5) {
                      setSelectedFloor(5);
                      setZoomedRoomId(null);
                    }
                  }}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    studyFilter === item.key
                      ? 'border border-primary bg-primary-soft text-primary'
                      : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              {studyRecommendations.map((rec, idx) => {
                const isChosen =
                  selectedRoomId === rec.room.id &&
                  selectedBayId === rec.bay.bayId;
                return (
                  <button
                    key={rec.bay.bayId}
                    type="button"
                    onClick={() => {
                      setSelectedRoomId(rec.room.id);
                      setSelectedBayId(rec.bay.bayId);
                      setZoomedRoomId(rec.room.id);
                    }}
                    className={`flex flex-col justify-between rounded-lg border p-3 text-left transition-colors ${
                      isChosen
                        ? 'border-primary bg-primary-soft'
                        : 'border-border-base bg-surface hover:border-border-strong'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-caption font-medium text-slate-500">
                          #{idx + 1} · {rec.room.code}
                        </span>
                        <span className="font-mono text-xs font-semibold text-slate-900">
                          {rec.bay.metrics.comfortScore}đ
                        </span>
                      </div>
                      <h3 className="mt-1 truncate text-xs font-semibold text-slate-900">
                        {rec.bay.nameVi}
                      </h3>
                      <p className="mt-0.5 truncate text-caption text-slate-500">
                        {rec.reasonVi}
                      </p>
                    </div>
                    <div className="mt-2 flex items-center justify-between border-t border-slate-100 pt-1.5 text-caption text-slate-500">
                      <span>{rec.bay.seatCapacity} chỗ</span>
                      <span className="inline-flex items-center gap-0.5 font-medium text-slate-700">
                        <span>Định vị</span>
                        <ArrowUpRight className="h-3 w-3" />
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </CollapsibleSection>
      ) : isMaintenanceView ? (
        <CollapsibleSection
          title="Chẩn đoán kỹ thuật & Hạ tầng"
          summary={`${maintenanceDiagnostics.onlineCount}/${maintenanceDiagnostics.totalDevices} trạm trực tuyến · ${maintenanceDiagnostics.hvacImbalanceRooms.length} lệch nhiệt · ${maintenanceDiagnostics.blindspotRooms.length} vùng mù`}
          actions={
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowBlindspots((v) => !v)}
                className={`rounded-md border px-2 py-1 text-caption font-medium transition-colors ${
                  showBlindspots
                    ? 'border-primary bg-primary-soft text-primary'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                Vùng mù: {showBlindspots ? 'Bật' : 'Tắt'}
              </button>
              <button
                type="button"
                onClick={() => setSelectedLayer('wifiRssi')}
                className="rounded-md border border-slate-200 bg-white px-2 py-1 text-caption font-medium text-slate-600 hover:bg-slate-50"
              >
                Lớp Wi-Fi
              </button>
            </div>
          }
          compact
          defaultOpen={false}
        >
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-3">
              <span className="text-caption text-slate-500">Trạm ESP32</span>
              <p className="mt-0.5 text-sm font-semibold text-slate-900">
                {maintenanceDiagnostics.onlineCount} /{' '}
                {maintenanceDiagnostics.totalDevices} trực tuyến
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-3">
              <span className="text-caption text-slate-500">Lệch nhiệt (ΔT)</span>
              <p className="mt-0.5 text-sm font-semibold text-slate-900">
                {maintenanceDiagnostics.hvacImbalanceRooms.length} phòng
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-3">
              <span className="text-caption text-slate-500">Vùng mù cảm biến</span>
              <p className="mt-0.5 text-sm font-semibold text-slate-900">
                {maintenanceDiagnostics.blindspotRooms.length} phòng cần bổ sung
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-3">
              <span className="text-caption text-slate-500">Tín hiệu Wi-Fi</span>
              <p className="mt-0.5 text-sm font-semibold text-slate-900">
                {maintenanceDiagnostics.weakWifiRooms.length === 0
                  ? 'Ổn định (≥ -75 dBm)'
                  : `${maintenanceDiagnostics.weakWifiRooms.length} vùng sóng yếu`}
              </p>
            </div>
          </div>
        </CollapsibleSection>
      ) : (
        <CollapsibleSection
          title="Điều phối vận hành tầng"
          summary={
            librarianAdvisories.length > 0
              ? `${librarianAdvisories.length} khuyến nghị môi trường cần kiểm tra`
              : 'Mọi không gian trên tầng đang trong ngưỡng tiêu chuẩn'
          }
          badge={
            activeAlerts.length > 0 ? (
              <span className="badge-danger">
                {activeAlerts.length} cảnh báo
              </span>
            ) : (
              <span className="badge-neutral">Ổn định</span>
            )
          }
          actions={
            <button
              type="button"
              onClick={() => setOnlyAssignedZones((v) => !v)}
              className={`rounded-md border px-2 py-1 text-caption font-medium transition-colors ${
                onlyAssignedZones
                  ? 'border-primary bg-primary-soft text-primary'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              Phân khu phụ trách ({assignedZones.join(', ')})
            </button>
          }
          compact
          defaultOpen={false}
        >
          {librarianAdvisories.length === 0 ? (
            <p className="text-xs text-slate-500">
              Tất cả kho sách, phòng đọc và sảnh lưu thông trên tầng đang duy trì chỉ số trong ngưỡng tiêu chuẩn.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {librarianAdvisories.slice(0, 3).map((item) => {
                const isSelected = selectedRoomId === item.roomId;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSelectedRoomId(item.roomId);
                      setZoomedRoomId(item.roomId);
                      setSelectedLayer(item.targetLayer);
                    }}
                    className={`flex flex-col justify-between rounded-lg border p-3 text-left transition-colors ${
                      isSelected
                        ? 'border-primary bg-primary-soft'
                        : 'border-border-base bg-surface hover:border-border-strong'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-semibold text-slate-900">
                          {item.roomCode} · {item.badgeText}
                        </span>
                        <span className="font-mono text-caption font-semibold text-slate-700">
                          {item.valueText}
                        </span>
                      </div>
                      <p className="mt-1 line-clamp-2 text-caption text-slate-500">
                        {item.recommendation}
                      </p>
                    </div>
                    <div className="mt-2 flex items-center justify-between border-t border-slate-100 pt-1.5 text-caption text-slate-500">
                      <span>{item.roomName}</span>
                      <span className="inline-flex items-center gap-0.5 font-medium text-slate-700">
                        <span>Định vị</span>
                        <ArrowUpRight className="h-3 w-3" />
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </CollapsibleSection>
      )}

      <CollapsibleSection
        title={`Bảng dữ liệu Tầng ${selectedFloor}`}
        badge={
          <span className="badge-neutral">
            {visibleFloorRooms.length} phòng
          </span>
        }
        defaultOpen={false}
      >
        <div className="table-wrap -mx-4 -my-3.5">
          <table className="data-table">
            <thead>
              <tr>
                <th>Phòng</th>
                <th>Diện tích</th>
                <th>
                  {
                    LAYER_OPTIONS.find((l) => l.key === selectedLayer)
                      ?.shortLabel
                  }
                </th>
                <th>Độ ồn</th>
                <th>Nhiệt độ</th>
                <th>Độ ẩm</th>
                <th>Ánh sáng</th>
                <th>CO2</th>
                <th>Hạng</th>
                <th className="text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {visibleFloorRooms.map((room, idx) => {
                const tel = effectiveRoomTelemetryMap[room.id];
                const preset = resolveRoomPreset(room, idx);
                const layerVal = extractLayerMetricValue(tel, selectedLayer);

                return (
                  <tr key={room.id}>
                    <td>
                      <div className="flex items-center gap-1.5 font-medium text-slate-900">
                        <span>{room.name}</span>
                        {(room.id.startsWith('PRESET_') || tel?.isSynthetic) && (
                          <span className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-caption font-semibold text-amber-800">
                            Mô phỏng
                          </span>
                        )}
                      </div>
                      <div className="font-mono text-caption text-slate-400">
                        {room.code}
                      </div>
                    </td>
                    <td className="font-mono text-xs tabular">
                      {preset ? `${preset.areaM2} m²` : '—'}
                    </td>
                    <td className="font-medium tabular text-slate-800">
                      {formatLayerMetricValue(layerVal, selectedLayer)}
                    </td>
                    <td className="tabular text-xs">
                      {formatMetrics.noise(tel?.acoustics?.noiseAvg)}
                    </td>
                    <td className="tabular text-xs">
                      {formatMetrics.temperature(
                        tel?.environment?.temperature
                      )}
                    </td>
                    <td className="tabular text-xs">
                      {formatMetrics.humidity(tel?.environment?.humidity)}
                    </td>
                    <td className="tabular text-xs">
                      {formatMetrics.lux(tel?.environment?.lux)}
                    </td>
                    <td className="tabular text-xs">
                      {formatMetrics.co2(tel?.environment?.co2)}
                    </td>
                    <td>
                      <GradeBadge
                        grade={tel?.comfortScore?.grade}
                        score={tel?.comfortScore?.overall}
                      />
                    </td>
                    <td className="text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedRoomId(room.id);
                          setZoomedRoomId(room.id);
                        }}
                        className="btn-secondary btn-sm"
                      >
                        Định vị
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </CollapsibleSection>
    </div>
  );
}
