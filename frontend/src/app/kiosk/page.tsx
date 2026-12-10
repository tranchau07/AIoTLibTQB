'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQueries } from '@tanstack/react-query';
import {
  Building2,
  LayoutDashboard,
  LogOut,
  Radio,
} from 'lucide-react';
import {
  resolveGradeFromScore,
  type HeatmapLayerMetric,
} from '@/config/thresholds';
import {
  resolveRoomPolygon,
  resolveRoomPreset,
} from '@/config/tqb-floorplan-presets';
import { FloorplanCanvas } from '@/features/floorplan/components/FloorplanCanvas';
import { FloorplanLegend } from '@/features/floorplan/components/FloorplanLegend';
import { useFloorplanI18n, useI18n, type Locale } from '@/i18n';
import { formatMetrics } from '@/lib/format/metrics';
import {
  formatRelativeTime,
  isTelemetryStale,
} from '@/lib/format/datetime';
import {
  parseRoomDisplay,
  resolveDynamicFloors,
} from '@/lib/format/roomDisplay';
import {
  mergeRealtimeTelemetry,
  stompManager,
} from '@/lib/realtime/stomp-client';
import {
  useRoomTelemetryStream,
  useStompConnectionState,
} from '@/lib/realtime/use-room-stream';
import {
  EmptyState,
  ErrorBanner,
  GradeBadge,
  Skeleton,
} from '@/components/ui/primitives';
import { authApi } from '@/features/auth/api';
import {
  hasStoredKioskRefreshToken,
  useAuthStore,
} from '@/features/auth/store';
import { defaultRefreshCoordinator } from '@/lib/http/refresh-queue';
import { roomsApi } from '@/features/rooms/api';
import {
  roomKeys,
  useAllRoomsQuery,
  usePublicRoomsQuery,
} from '@/features/rooms/queries';
import {
  telemetryKeys,
  useRoomsLatestTelemetryQuery,
} from '@/features/telemetry/queries';
import { telemetryApi } from '@/features/telemetry/api';
import type {
  ComfortGrade,
  DeviceResponse,
  FurnitureItem,
  RoomResponse,
  TelemetryResponse,
  TelemetrySummaryResponse,
} from '@/types/api';

const EMPTY_DEVICES: DeviceResponse[] = [];

const KIOSK_TIME_FORMATTERS: Record<'vi-VN' | 'en-GB', Intl.DateTimeFormat> = {
  'vi-VN': new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }),
  'en-GB': new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }),
};

const KIOSK_DATE_FORMATTERS: Record<'vi-VN' | 'en-GB', Intl.DateTimeFormat> = {
  'vi-VN': new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }),
  'en-GB': new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }),
};

const KioskClock = React.memo(function KioskClockInner({ locale }: { locale: Locale }) {
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    setNow(new Date());
    const timer = window.setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const dateLocaleTag: 'vi-VN' | 'en-GB' = locale === 'en' ? 'en-GB' : 'vi-VN';

  const formattedTime = now
    ? KIOSK_TIME_FORMATTERS[dateLocaleTag].format(now)
    : '--:--:--';

  const formattedDate = now
    ? KIOSK_DATE_FORMATTERS[dateLocaleTag].format(now)
    : '---';

  return (
    <div
      data-testid="kiosk-clock"
      className="flex items-center gap-1.5 rounded-control border border-border-base bg-page px-2 py-1 text-caption tabular-nums sm:gap-2 sm:px-2.5"
    >
      <span className="font-mono font-semibold text-ink">
        {formattedTime}
      </span>
      <span className="hidden text-ink-muted sm:inline">·</span>
      <span className="hidden text-ink-muted sm:inline">{formattedDate}</span>
    </div>
  );
});

function toComfortGrade(
  grade: ComfortGrade | 'N/A' | null | undefined
): ComfortGrade | null {
  return grade && grade !== 'N/A' ? grade : null;
}

function KioskRoomStreamSubscriber({ roomId }: { roomId: string }) {
  useRoomTelemetryStream(roomId);
  return null;
}

const KIOSK_LAYERS: readonly HeatmapLayerMetric[] = [
  'comfortScore',
  'noiseAvg',
  'temperature',
  'humidity',
  'lux',
  'co2',
  'pm2_5',
];

export default function KioskLobbyPage() {
  const router = useRouter();
  const { fp, locale, setLocale } = useFloorplanI18n();
  const { t } = useI18n();
  const accessToken = useAuthStore((s) => s.accessToken);
  const refreshToken = useAuthStore((s) => s.refreshToken);
  const hydrated = useAuthStore((s) => s.hydrated);
  const isKioskSession = useAuthStore((s) => s.isKioskSession);
  const capabilities = useAuthStore((s) => s.capabilities);
  const hydrateFromStorage = useAuthStore((s) => s.hydrateFromStorage);
  const clearSession = useAuthStore((s) => s.clearSession);

  const stompConnected = useStompConnectionState();
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [kioskMapFloor, setKioskMapFloor] = useState<number>(3);
  const [isLockedKiosk, setIsLockedKiosk] = useState<boolean>(
    process.env.NEXT_PUBLIC_KIOSK_LOCKED === 'true'
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('locked') === '1' || params.get('locked') === 'true') {
      setIsLockedKiosk(true);
    }
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 15_000);
    return () => window.clearInterval(timer);
  }, []);
  const [kioskMapLayer, setKioskMapLayer] =
    useState<HeatmapLayerMetric>('comfortScore');
  const [kioskSelectedRoomId, setKioskSelectedRoomId] = useState<string | null>(
    null
  );
  const [kioskZoomedRoomId, setKioskZoomedRoomId] = useState<string | null>(
    null
  );

  const handleExitKiosk = async () => {
    try {
      if (accessToken || refreshToken) {
        await authApi.logout({
          token: accessToken ?? '',
          refreshToken: refreshToken ?? undefined,
        });
      }
    } catch {

    } finally {
      clearSession();
      router.replace('/login');
    }
  };

  const handleSelectRoom = useCallback((rm: RoomResponse) => {
    setKioskSelectedRoomId(rm.id);
    setKioskZoomedRoomId((prev) => (prev === rm.id ? null : rm.id));
  }, []);

  useEffect(() => {
    let cancelled = false;
    const useKioskStorage = hasStoredKioskRefreshToken();
    const storedRefresh = hydrateFromStorage(useKioskStorage);
    const state = useAuthStore.getState();
    if (!state.accessToken && storedRefresh) {
      void defaultRefreshCoordinator
        .executeRefresh(() => authApi.refresh({ token: storedRefresh }))
        .then((res) => {
          if (!cancelled) {
            useAuthStore
              .getState()
              .setTokens(res.token, res.refreshToken, useKioskStorage);
          }
        })
        .catch(() => {
          if (!cancelled) {
            useAuthStore.getState().clearSession('expired');
          }
        });
    }
    return () => {
      cancelled = true;
    };
  }, [hydrateFromStorage]);

  const hasSession = Boolean(accessToken || refreshToken);

  useEffect(() => {
    if (hydrated && !hasSession) {
      stompManager.activate(true);
      return () => {
        stompManager.deactivate();
      };
    }
    return undefined;
  }, [hydrated, hasSession]);

  const roomsQuery = useAllRoomsQuery({}, hasSession);
  const publicRoomsQuery = usePublicRoomsQuery(
    undefined,
    !hasSession,
    stompConnected ? false : 15000
  );

  const rooms: RoomResponse[] = useMemo(() => {
    if (hasSession) {
      return (roomsQuery.data?.content ?? []).filter(
        (r) => r.type !== 'BOOK_STORAGE' && r.publicVisible !== false
      );
    }
    return (publicRoomsQuery.data ?? []).map((pr) => ({
      id: pr.id,
      code: pr.code,
      name: pr.name,
      floor: pr.floor,
      type: pr.type ?? 'STUDY_ROOM',
      capacity: pr.capacity ?? 0,
      structuralColumns: pr.structuralColumns,
      boundaryPolygon: pr.boundaryPolygon,
    }));
  }, [hasSession, roomsQuery.data, publicRoomsQuery.data]);

  const kioskFloorOptions = useMemo(() => {
    const dbFloors = resolveDynamicFloors(rooms);
    return dbFloors.length > 0 ? dbFloors : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  }, [rooms]);

  useEffect(() => {
    if (kioskFloorOptions.length > 0 && !kioskFloorOptions.includes(kioskMapFloor)) {
      setKioskMapFloor(kioskFloorOptions[0]);
    }
  }, [kioskFloorOptions, kioskMapFloor]);

  const roomMap = useMemo(() => {
    const map = new Map<string, RoomResponse>();
    for (const r of rooms) {
      map.set(r.id, r);
    }
    return map;
  }, [rooms]);

  const roomIds = useMemo(() => rooms.map((r) => r.id), [rooms]);
  const authBatchLatestQuery = useRoomsLatestTelemetryQuery(
    roomIds,
    hasSession && roomIds.length > 0,
    stompConnected
  );

  const roomLatestQueries = useQueries({
    queries: rooms.map((room) => ({
      queryKey: telemetryKeys.roomLatest(room.id),
      queryFn: () => telemetryApi.getRoomLatest(room.id),
      enabled: false,
    })),
  });

  const roomTelemetryMap = useMemo(() => {
    const map: Record<string, TelemetryResponse | null | undefined> = {};
    if (hasSession) {
      const batchData = authBatchLatestQuery.data ?? {};
      rooms.forEach((room) => {
        map[room.id] = batchData[room.id];
      });
    } else {
      const streamCacheByRoom = new Map<string, TelemetryResponse>();
      rooms.forEach((room, idx) => {
        const cached = roomLatestQueries[idx]?.data;
        if (cached) {
          streamCacheByRoom.set(room.id, cached);
        }
      });

      (publicRoomsQuery.data ?? []).forEach((pr) => {
        const live = streamCacheByRoom.get(pr.id);
        const hasTelemetryData = Boolean(
          pr.timestamp ||
            pr.comfortScore ||
            pr.environment ||
            pr.acoustics ||
            pr.airQuality
        );
        const polled: TelemetryResponse | null = hasTelemetryData
          ? {
              id: `pub-${pr.id}`,
              timestamp: pr.timestamp ?? '',
              metadata: {
                deviceId: `pub-${pr.id}`,
                hardwareId: pr.code,
                roomId: pr.id,
              },
              acoustics: pr.acoustics ?? null,
              airQuality: pr.airQuality ?? null,
              environment: pr.environment ?? null,
              comfortScore: pr.comfortScore ?? null,
              wifiRssi: null,
              stale: pr.stale ?? null,
            }
          : null;

        if (live && polled) {
          map[pr.id] = mergeRealtimeTelemetry(live, polled);
        } else if (live) {
          map[pr.id] = live;
        } else if (polled) {
          map[pr.id] = polled;
        }
      });
    }
    return map;
  }, [hasSession, rooms, authBatchLatestQuery.data, roomLatestQueries, publicRoomsQuery.data]);

  const roomStaleMap = useMemo(() => {
    const map: Record<string, boolean> = {};
    for (const room of rooms) {
      const tel = roomTelemetryMap[room.id];
      if (!tel) {
        map[room.id] = false;
        continue;
      }
      const parsedTs = tel.timestamp ? Date.parse(tel.timestamp) : Number.NaN;
      map[room.id] =
        tel.stale === true ||
        !Number.isFinite(parsedTs) ||
        isTelemetryStale(tel.timestamp, nowMs, tel.isSynthetic);
    }
    return map;
  }, [rooms, roomTelemetryMap, nowMs]);

  const summary: TelemetrySummaryResponse = useMemo(() => {
    const scoredRooms = rooms.filter((r) => {
      const score = roomTelemetryMap[r.id]?.comfortScore?.overall;
      return (
        typeof score === 'number' &&
        Number.isFinite(score) &&
        !roomStaleMap[r.id]
      );
    });
    const avgScore =
      scoredRooms.length > 0
        ? Math.round(
            (scoredRooms.reduce(
              (acc, r) => acc + (roomTelemetryMap[r.id]?.comfortScore?.overall ?? 0),
              0
            ) /
              scoredRooms.length) *
              10
          ) / 10
        : 0;

    const optimalCount = scoredRooms.filter(
      (r) => (roomTelemetryMap[r.id]?.comfortScore?.overall ?? 0) >= 75
    ).length;

    const bestRoom =
      scoredRooms.length > 0
        ? [...scoredRooms].sort(
            (a, b) =>
              (roomTelemetryMap[b.id]?.comfortScore?.overall ?? -1) -
              (roomTelemetryMap[a.id]?.comfortScore?.overall ?? -1)
          )[0]
        : null;

    const bestTel = bestRoom ? roomTelemetryMap[bestRoom.id] : null;
    const bestScoreVal = bestTel?.comfortScore?.overall ?? null;

    const freshBestRoom = bestRoom
      ? {
          roomId: bestRoom.id,
          roomName: bestRoom.name,
          comfortScore: bestScoreVal,
          grade: toComfortGrade(
            bestTel?.comfortScore?.grade ?? resolveGradeFromScore(bestScoreVal)
          ),
          temperature: bestTel?.environment?.temperature ?? null,
          humidity: bestTel?.environment?.humidity ?? null,
          noiseAvg: bestTel?.acoustics?.noiseAvg ?? null,
          pm25: bestTel?.airQuality?.pm2_5 ?? null,
          bottleneckReason: null,
        }
      : null;

    return {
      totalRooms: rooms.length,
      optimalRoomsCount: optimalCount,
      averageComfortScore: avgScore,
      overallGrade:
        scoredRooms.length > 0 ? resolveGradeFromScore(avgScore) : 'N/A',
      bestRoom: freshBestRoom,
      attentionRoom: null,
      worstRoom: null,
    };
  }, [rooms, roomTelemetryMap, roomStaleMap]);

  const bestRoomInfo = summary.bestRoom;
  const bestRoomEntity = bestRoomInfo
    ? (roomMap.get(bestRoomInfo.roomId) ?? ({
        id: bestRoomInfo.roomId,
        code: bestRoomInfo.roomName,
        name: bestRoomInfo.roomName,
        floor: kioskMapFloor,
      } as RoomResponse))
    : null;
  const bestRoomTelemetry = bestRoomInfo
    ? roomTelemetryMap[bestRoomInfo.roomId]
    : null;

  const kioskFloorRooms: RoomResponse[] = useMemo(() => {
    return rooms
      .filter((r) => r.floor === kioskMapFloor && r.type !== 'BOOK_STORAGE')
      .map((r, idx) => {
        const poly = resolveRoomPolygon(r, idx);
        const preset = resolveRoomPreset(r, idx);
        return {
          ...r,
          type: r.type ?? preset?.roomType ?? 'STUDY_ROOM',
          capacity:
            typeof r.capacity === 'number' && Number.isFinite(r.capacity)
              ? r.capacity
              : (preset?.capacity ?? 60),
          boundaryPolygon: poly ? [...poly] : r.boundaryPolygon,
        };
      });
  }, [rooms, kioskMapFloor]);

  const sortedFloorRooms = useMemo(() => {
    return [...kioskFloorRooms].sort((a, b) => {
      const staleA = roomStaleMap[a.id] ? 1 : 0;
      const staleB = roomStaleMap[b.id] ? 1 : 0;
      if (staleA !== staleB) {
        return staleA - staleB;
      }
      const rawA = roomTelemetryMap[a.id]?.comfortScore?.overall;
      const rawB = roomTelemetryMap[b.id]?.comfortScore?.overall;
      const sa = typeof rawA === 'number' && Number.isFinite(rawA) ? rawA : -1;
      const sb = typeof rawB === 'number' && Number.isFinite(rawB) ? rawB : -1;
      return sb - sa;
    });
  }, [kioskFloorRooms, roomTelemetryMap, roomStaleMap]);

  const realKioskFloorRooms = useMemo(
    () => kioskFloorRooms.filter((r) => !r.id.startsWith('PRESET_')),
    [kioskFloorRooms]
  );

  const kioskFurnitureQueries = useQueries({
    queries: realKioskFloorRooms.map((room) => ({
      queryKey: roomKeys.furniture(room.id, true),
      queryFn: () => roomsApi.getPublicFurniture(room.id),
      enabled: Boolean(room.id) && !room.id.startsWith('PRESET_'),
      staleTime: 60000,
    })),
  });

  const kioskFurnitureSig = realKioskFloorRooms
    .map((r, idx) => {
      const q = kioskFurnitureQueries[idx];
      return `${r.id}:${q?.data?.version ?? 0}:${q?.dataUpdatedAt ?? 0}`;
    })
    .join('|');

  const kioskFloorFurnitureItems: FurnitureItem[] = useMemo(() => {
    const merged: FurnitureItem[] = [];
    realKioskFloorRooms.forEach((room, idx) => {
      const items = kioskFurnitureQueries[idx]?.data?.items;
      if (Array.isArray(items) && items.length > 0) {
        merged.push(...items);
      }
    });
    return merged;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [realKioskFloorRooms, kioskFurnitureSig]);

  const kioskFloorTelemetryMap = useMemo(() => {
    return roomTelemetryMap;
  }, [roomTelemetryMap]);

  const isLoadingOverview = hasSession
    ? roomsQuery.isLoading
    : publicRoomsQuery.isLoading;

  const isOverviewError = hasSession
    ? roomsQuery.isError || authBatchLatestQuery.isError
    : publicRoomsQuery.isError;

  const bestDisplay = bestRoomEntity ? parseRoomDisplay(bestRoomEntity) : null;
  const bestGrade: ComfortGrade | null =
    bestRoomInfo?.grade ??
    (bestRoomInfo?.comfortScore !== null && bestRoomInfo?.comfortScore !== undefined
      ? toComfortGrade(resolveGradeFromScore(bestRoomInfo.comfortScore))
      : null);

  return (
    <main className="min-h-screen bg-page text-ink">
      {rooms.map((r) => (
        <KioskRoomStreamSubscriber key={r.id} roomId={r.id} />
      ))}

      <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-border-base bg-surface px-4 lg:px-6">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-control border border-border-base bg-primary-soft text-primary">
            <Building2 className="h-5 w-5" strokeWidth={1.5} aria-hidden="true" />
          </div>
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate text-base font-semibold text-ink">
              {fp.kiosk.brandTitle}
            </span>
            <span className="hidden rounded border border-border-base bg-primary-soft px-2 py-0.5 text-caption font-medium text-primary sm:inline-flex">
              {fp.kiosk.kioskBadge}
            </span>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2.5">
          <span
            data-testid="kiosk-header-connection"
            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-caption font-medium ${
              isOverviewError
                ? 'border-status-danger-border bg-status-danger-bg text-status-danger'
                : stompConnected
                  ? 'border-status-good-border bg-status-good-bg text-status-good'
                  : 'border-status-warn-border bg-status-warn-bg text-status-warn'
            }`}
          >
            <Radio className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
            <span>
              {isOverviewError
                ? fp.kiosk.connectionLost
                : stompConnected
                  ? fp.kiosk.realtimeLive
                  : fp.kiosk.realtimePolling}
            </span>
          </span>

          <KioskClock locale={locale} />

          <div
            role="group"
            aria-label="Language"
            className="inline-flex h-8 items-center overflow-hidden rounded-control border border-border-base bg-page p-0.5"
          >
            <button
              type="button"
              data-testid="kiosk-locale-vi"
              onClick={() => setLocale('vi')}
              className={`h-7 rounded-[4px] px-2 text-caption font-medium transition-colors ${
                locale === 'vi'
                  ? 'bg-surface text-primary shadow-none'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              VN
            </button>
            <button
              type="button"
              data-testid="kiosk-locale-en"
              onClick={() => setLocale('en')}
              className={`h-7 rounded-[4px] px-2 text-caption font-medium transition-colors ${
                locale === 'en'
                  ? 'bg-surface text-primary shadow-none'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              EN
            </button>
          </div>

          {hasSession &&
          !isKioskSession &&
          !isLockedKiosk &&
          capabilities.canViewDashboard ? (
            <Link
              href="/dashboard"
              className="inline-flex h-8 items-center gap-1.5 rounded-control border border-border-strong bg-surface px-2.5 text-caption font-medium text-ink transition-colors hover:bg-page"
            >
              <LayoutDashboard className="h-4 w-4 text-ink-muted" strokeWidth={1.5} aria-hidden="true" />
              <span className="hidden md:inline">{t.kiosk.backToDashboard}</span>
            </Link>
          ) : !hasSession && !isLockedKiosk ? (
            <Link
              href="/login"
              className="inline-flex h-8 items-center rounded-control border border-border-strong bg-surface px-2.5 text-caption font-medium text-ink transition-colors hover:bg-page"
            >
              {fp.kiosk.signIn}
            </Link>
          ) : null}

          {hasSession && isKioskSession && (
            <button
              type="button"
              onClick={handleExitKiosk}
              className="inline-flex h-8 items-center gap-1.5 rounded-control border border-border-strong bg-surface px-2.5 text-caption font-medium text-ink transition-colors hover:bg-page"
            >
              <LogOut className="h-4 w-4 text-ink-muted" strokeWidth={1.5} aria-hidden="true" />
              <span className="hidden md:inline">{fp.kiosk.exitKiosk}</span>
            </button>
          )}
        </div>
      </header>

      <div className="mx-auto max-w-[1440px] space-y-4 px-4 py-4 lg:px-6">
        {isOverviewError && (
          <ErrorBanner
            message={`${t.kiosk.loadErrorTitle} — ${t.kiosk.loadErrorDesc}`}
            onRetry={() => {
              if (hasSession) {
                void roomsQuery.refetch();
                void authBatchLatestQuery.refetch();
              } else {
                void publicRoomsQuery.refetch();
              }
            }}
          />
        )}

        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-12">

          <section className="space-y-3 lg:col-span-8">

            <div className="flex min-h-10 flex-wrap items-center gap-1.5 rounded-surface border border-border-base bg-surface px-2 py-1.5 sm:flex-nowrap sm:overflow-x-auto">
              <div
                className="flex shrink-0 items-center gap-1"
                role="group"
                aria-label={fp.floorsAllGroupAriaLabel}
              >
                {kioskFloorOptions.map((f) => {
                  const active = kioskMapFloor === f;
                  return (
                    <button
                      key={f}
                      type="button"
                      data-testid={`kiosk-floor-btn-${f}`}
                      aria-pressed={active}
                      onClick={() => {
                        setKioskMapFloor(f);
                        setKioskSelectedRoomId(null);
                        setKioskZoomedRoomId(null);
                      }}
                      className={`min-h-8 whitespace-nowrap rounded-control border px-2.5 text-caption font-medium transition-colors ${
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

              <span className="hidden h-4 w-px shrink-0 bg-border-base sm:inline-block" aria-hidden="true" />

              <div
                className="flex shrink-0 flex-wrap items-center gap-1 sm:flex-nowrap"
                role="group"
                aria-label={fp.metricGroupAriaLabel}
              >
                {KIOSK_LAYERS.map((metric) => {
                  const active = kioskMapLayer === metric;
                  return (
                    <button
                      key={metric}
                      type="button"
                      data-testid={`kiosk-layer-btn-${metric}`}
                      aria-pressed={active}
                      onClick={() => setKioskMapLayer(metric)}
                      className={`min-h-8 whitespace-nowrap rounded-control border px-2.5 text-caption font-medium transition-colors ${
                        active
                          ? 'border-primary bg-primary-soft text-primary'
                          : 'border-transparent text-ink-muted hover:bg-page hover:text-ink'
                      }`}
                    >
                      {metric === 'comfortScore' && locale === 'en'
                        ? 'Comfort (LCS)'
                        : fp.metricShortLabels[metric]}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="relative overflow-hidden rounded-surface border border-border-base bg-[#FFFFFF]">
              <FloorplanCanvas
                rooms={kioskFloorRooms}
                devices={EMPTY_DEVICES}
                roomTelemetryMap={kioskFloorTelemetryMap}
                activeFloor={kioskMapFloor}
                layer={kioskMapLayer}
                selectedRoomId={kioskSelectedRoomId}
                zoomedRoomId={kioskZoomedRoomId}
                onZoomRoomChange={setKioskZoomedRoomId}
                onSelectRoom={handleSelectRoom}
                showFurnitureLayer={true}
                furnitureItems={kioskFloorFurnitureItems}
                hideSensitiveFurniture={true}
                nowMs={nowMs}
              />

              <FloorplanLegend
                layer={kioskMapLayer}
                floating
                className="m-2 lg:absolute lg:bottom-3 lg:left-3 lg:z-20 lg:m-0 lg:max-w-sm"
              />
            </div>
          </section>

          <aside className="space-y-4 lg:col-span-4">

            <section
              data-testid="kiosk-best-room-card"
              className="rounded-surface border border-border-base bg-surface p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-section font-semibold text-ink">
                  {fp.kiosk.bestRoomHeading}
                </h2>
                {bestGrade && (
                  <GradeBadge
                    grade={bestGrade}
                    score={bestRoomInfo?.comfortScore}
                  />
                )}
              </div>

              {isLoadingOverview ? (
                <div className="mt-3 space-y-2">
                  <Skeleton className="h-7 w-2/3" />
                  <Skeleton className="h-10 w-1/3" />
                </div>
              ) : bestRoomInfo && bestDisplay ? (
                <div className="mt-3 space-y-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-base font-semibold text-ink">
                        {bestDisplay.shortName}
                      </p>
                      <p className="text-caption text-ink-muted">
                        {bestRoomEntity?.code ?? bestRoomInfo.roomName} ·{' '}
                        {fp.floorOption(bestRoomEntity?.floor ?? kioskMapFloor)}
                        {bestRoomTelemetry?.timestamp
                          ? ` · ${formatRelativeTime(bestRoomTelemetry.timestamp, nowMs, locale)}`
                          : ''}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <span className="font-mono text-hero font-semibold leading-none text-ink tabular-nums">
                        {formatMetrics.comfortScore(bestRoomInfo.comfortScore)}
                      </span>
                      <span className="ml-0.5 text-caption text-ink-muted">
                        {fp.kiosk.comfortUnit}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 border-t border-border-subtle pt-3 text-caption">
                    <div className="rounded-control border border-border-subtle bg-page px-2.5 py-1.5">
                      <span className="block text-ink-muted">
                        {fp.kiosk.noise}
                      </span>
                      <span className="font-mono font-medium text-ink tabular-nums">
                        {formatMetrics.noise(
                          bestRoomTelemetry?.acoustics?.noiseAvg ??
                            bestRoomInfo.noiseAvg
                        )}
                      </span>
                    </div>
                    <div className="rounded-control border border-border-subtle bg-page px-2.5 py-1.5">
                      <span className="block text-ink-muted">
                        {fp.kiosk.pm25}
                      </span>
                      <span className="font-mono font-medium text-ink tabular-nums">
                        {formatMetrics.pm(
                          bestRoomTelemetry?.airQuality?.pm2_5 ??
                            bestRoomInfo.pm25
                        )}
                      </span>
                    </div>
                    <div className="rounded-control border border-border-subtle bg-page px-2.5 py-1.5">
                      <span className="block text-ink-muted">
                        {fp.kiosk.temperature}
                      </span>
                      <span className="font-mono font-medium text-ink tabular-nums">
                        {formatMetrics.temperature(
                          bestRoomTelemetry?.environment?.temperature ??
                            bestRoomInfo.temperature
                        )}
                      </span>
                    </div>
                    <div className="rounded-control border border-border-subtle bg-page px-2.5 py-1.5">
                      <span className="block text-ink-muted">
                        {fp.kiosk.humidity}
                      </span>
                      <span className="font-mono font-medium text-ink tabular-nums">
                        {formatMetrics.humidity(
                          bestRoomTelemetry?.environment?.humidity ??
                            bestRoomInfo.humidity
                        )}
                      </span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="mt-3">
                  <EmptyState
                    title={fp.kiosk.noData}
                    description={fp.panels.noSensorData}
                  />
                </div>
              )}
            </section>

            <section
              data-testid="kiosk-overview-card"
              className="rounded-surface border border-border-base bg-surface p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-section font-semibold text-ink">
                  {fp.kiosk.overviewHeading}
                </h2>
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-caption font-medium ${
                    stompConnected
                      ? 'border-status-good-border bg-status-good-bg text-status-good'
                      : 'border-status-warn-border bg-status-warn-bg text-status-warn'
                  }`}
                >
                  <Radio className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                  <span>
                    {stompConnected
                      ? fp.kiosk.realtimeLive
                      : fp.kiosk.realtimePolling}
                  </span>
                </span>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-3 border-t border-border-subtle pt-3">
                <div>
                  <span className="block text-caption text-ink-muted">
                    {fp.kiosk.avgComfort}
                  </span>
                  <span className="mt-0.5 block font-mono text-2xl font-semibold text-ink tabular-nums">
                    {summary.totalRooms > 0 &&
                    Number.isFinite(summary.averageComfortScore) &&
                    summary.averageComfortScore > 0
                      ? `${formatMetrics.comfortScore(summary.averageComfortScore)}${fp.kiosk.comfortUnit}`
                      : '—'}
                  </span>
                </div>
                <div>
                  <span className="block text-caption text-ink-muted">
                    {fp.kiosk.optimalRooms}
                  </span>
                  <span className="mt-0.5 block font-mono text-2xl font-semibold text-ink tabular-nums">
                    {summary.optimalRoomsCount} / {summary.totalRooms}
                  </span>
                </div>
              </div>
            </section>

            <section
              data-testid="kiosk-floor-rooms-list"
              className="rounded-surface border border-border-base bg-surface p-4"
            >
              <div className="flex items-center justify-between gap-2 border-b border-border-subtle pb-2">
                <h2 className="text-section font-semibold text-ink">
                  {fp.kiosk.floorRoomsTitle(kioskMapFloor)}
                </h2>
                <span className="font-mono text-caption text-ink-muted tabular-nums">
                  {fp.roomsCountLabel(sortedFloorRooms.length)}
                </span>
              </div>

              {sortedFloorRooms.length === 0 ? (
                <p className="py-4 text-center text-caption text-ink-muted">
                  {fp.kiosk.emptyFloor}
                </p>
              ) : (
                <ul className="mt-2 max-h-[340px] space-y-1.5 overflow-y-auto pr-1">
                  {sortedFloorRooms.map((room) => {
                    const tel = kioskFloorTelemetryMap[room.id];
                    const isStale = Boolean(roomStaleMap[room.id]);
                    const rawScore = tel?.comfortScore?.overall;
                    const score =
                      typeof rawScore === 'number' && Number.isFinite(rawScore)
                        ? rawScore
                        : null;
                    const grade = (tel?.comfortScore?.grade ??
                      (score !== null
                        ? resolveGradeFromScore(score)
                        : 'Poor')) as ComfortGrade;
                    const disp = parseRoomDisplay(room);
                    const isSelected = kioskSelectedRoomId === room.id;

                    return (
                      <li key={room.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setKioskSelectedRoomId(room.id);
                            setKioskZoomedRoomId((prev) =>
                              prev === room.id ? null : room.id
                            );
                          }}
                          className={`flex w-full items-center justify-between gap-2 rounded-control border px-3 py-2 text-left transition-colors ${
                            isSelected
                              ? 'border-primary bg-primary-soft text-primary'
                              : 'border-border-subtle bg-page text-ink hover:border-border-base'
                          } ${isStale ? 'opacity-70' : ''}`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <p className="truncate text-caption font-semibold">
                                {disp.shortName}
                              </p>
                              {isStale && (
                                <span
                                  data-testid={`kiosk-room-stale-${room.id}`}
                                  className="shrink-0 rounded border border-status-warn-border bg-status-warn-bg px-1.5 py-0.5 text-[10px] font-medium text-status-warn"
                                >
                                  {fp.kiosk.staleBadge}
                                </span>
                              )}
                            </div>
                            <p className="font-mono text-caption text-ink-muted tabular-nums">
                              {formatMetrics.noise(tel?.acoustics?.noiseAvg)} ·{' '}
                              {formatMetrics.temperature(
                                tel?.environment?.temperature
                              )}
                              {tel?.timestamp
                                ? ` · ${formatRelativeTime(tel.timestamp, nowMs, locale)}`
                                : ''}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <span className="font-mono text-xs font-semibold text-ink tabular-nums">
                              {formatMetrics.comfortScore(score)}
                            </span>
                            {score !== null && !isStale && (
                              <GradeBadge grade={grade} score={score} />
                            )}
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </aside>
        </div>
      </div>
    </main>
  );
}
