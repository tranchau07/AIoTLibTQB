'use client';

import React, { memo, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ButtonLink,
  EmptyState,
  ErrorBanner,
  GradeBadge,
  RowActionMenu,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
  TableScroll,
  TableSurface,
} from '@/components/ui/primitives';
import {
  evaluateMetricStatus,
  isMetricExceedingAlertThreshold,
} from '@/config/thresholds';
import { useRoomsLatestTelemetryQuery } from '@/features/telemetry/queries';
import { useI18n } from '@/i18n';
import { formatRelativeTime, isTelemetryStale } from '@/lib/format/datetime';
import { formatNumber, MISSING_METRIC_PLACEHOLDER } from '@/lib/format/metrics';
import { parseRoomDisplay } from '@/lib/format/roomDisplay';
import { useRoomTelemetryStream } from '@/lib/realtime/use-room-stream';
import type { RoomResponse, TelemetryResponse } from '@/types/api';

const RoomStreamBridge = memo(function RoomStreamBridgeInner({
  roomId,
}: {
  roomId: string;
}) {
  useRoomTelemetryStream(roomId);
  return null;
});

export interface RoomWithTelemetry {
  readonly room: RoomResponse;
  readonly latest: TelemetryResponse | null | undefined;
  readonly isLoading: boolean;
}

function getScoreGroup(score: number | null): number {
  if (score === null || !Number.isFinite(score)) return 3;
  if (score < 60) return 0;
  if (score < 75) return 1;
  return 2;
}

export function sortRoomsBySeverityThenScore(
  items: readonly RoomWithTelemetry[]
): RoomWithTelemetry[] {
  return [...items].sort((a, b) => {
    const rawA = a.latest?.comfortScore?.overall;
    const rawB = b.latest?.comfortScore?.overall;
    const scoreA = typeof rawA === 'number' && Number.isFinite(rawA) ? rawA : null;
    const scoreB = typeof rawB === 'number' && Number.isFinite(rawB) ? rawB : null;
    const groupA = getScoreGroup(scoreA);
    const groupB = getScoreGroup(scoreB);
    if (groupA !== groupB) {
      return groupA - groupB;
    }
    if (scoreA !== null && scoreB !== null && scoreA !== scoreB) {
      return scoreA - scoreB;
    }
    if (a.room.floor !== b.room.floor) {
      return a.room.floor - b.room.floor;
    }
    return a.room.code.localeCompare(b.room.code);
  });
}

export type RoomMetricKind = 'temp' | 'humidity' | 'noise' | 'pm25';

export function isRoomMetricBreaching(
  room: RoomResponse,
  metric: RoomMetricKind,
  value: number | null | undefined
): boolean {
  const canonicalMetric =
    metric === 'temp'
      ? 'temperature'
      : metric === 'noise'
        ? 'noiseAvg'
        : metric === 'pm25'
          ? 'pm2_5'
          : 'humidity';
  return isMetricExceedingAlertThreshold(
    canonicalMetric,
    value,
    room.type,
    room.thresholds
  );
}

export function getRoomMetricTextClass(
  room: RoomResponse,
  metric: RoomMetricKind,
  value: number | null | undefined
): string {
  const canonicalMetric =
    metric === 'temp'
      ? 'temperature'
      : metric === 'noise'
        ? 'noiseAvg'
        : metric === 'pm25'
          ? 'pm2_5'
          : 'humidity';
  const status = evaluateMetricStatus(
    canonicalMetric,
    value,
    room.type,
    room.thresholds
  );
  if (status === 'CRITICAL') {
    return 'font-medium text-status-danger';
  }
  if (status === 'WARNING') {
    return 'font-medium text-status-warn';
  }
  return 'text-ink';
}

export interface DashboardRoomsTableProps {
  rooms: readonly RoomResponse[];
  stompConnected: boolean;
  isLoadingRooms?: boolean;
  onResetFloor?: () => void;
}

export function DashboardRoomsTable({
  rooms,
  stompConnected,
  isLoadingRooms = false,
  onResetFloor,
}: DashboardRoomsTableProps) {
  const { locale, t } = useI18n();
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 15_000);
    return () => window.clearInterval(timer);
  }, []);

  const roomIds = useMemo(() => rooms.map((r) => r.id), [rooms]);
  const latestBatchQuery = useRoomsLatestTelemetryQuery(
    roomIds,
    rooms.length > 0,
    stompConnected
  );

  const hasLatestError = latestBatchQuery.isError;

  const sortedRows = useMemo(() => {
    const map = latestBatchQuery.data ?? {};
    const combined: RoomWithTelemetry[] = rooms.map((room) => ({
      room,
      latest: map[room.id],
      isLoading: Boolean(latestBatchQuery.isLoading),
    }));
    return sortRoomsBySeverityThenScore(combined);
  }, [rooms, latestBatchQuery.data, latestBatchQuery.isLoading]);

  if (isLoadingRooms) {
    return (
      <div className="space-y-3 rounded-surface border border-border-base bg-surface p-4">
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
      </div>
    );
  }

  if (rooms.length === 0) {
    return (
      <EmptyState
        title={t.dashboard.emptyTitle}
        description={t.dashboard.emptyDesc}
        actionLabel={onResetFloor ? t.dashboard.showAllFloors : undefined}
        onAction={onResetFloor}
      />
    );
  }

  return (
    <>
      {rooms.map((room) => (
        <RoomStreamBridge key={room.id} roomId={room.id} />
      ))}

      {hasLatestError && (
        <ErrorBanner
          message={t.dashboard.telemetryLoadError}
          onRetry={() => {
            void latestBatchQuery.refetch();
          }}
        />
      )}

      <TableSurface>
        <TableScroll>
          <Table>
            <TableHead>
              <TableRow>
                <TableHeaderCell>{t.dashboard.columns.room}</TableHeaderCell>
                <TableHeaderCell>{t.dashboard.columns.floor}</TableHeaderCell>
                <TableHeaderCell align="right">
                  {t.dashboard.columns.comfort}
                </TableHeaderCell>
                <TableHeaderCell>{t.dashboard.columns.status}</TableHeaderCell>
                <TableHeaderCell align="right">
                  {t.dashboard.columns.temp}
                </TableHeaderCell>
                <TableHeaderCell align="right">
                  {t.dashboard.columns.humidity}
                </TableHeaderCell>
                <TableHeaderCell align="right">
                  {t.dashboard.columns.noise}
                </TableHeaderCell>
                <TableHeaderCell align="right">
                  {t.dashboard.columns.pm25}
                </TableHeaderCell>
                <TableHeaderCell align="right">
                  {t.dashboard.columns.actions}
                </TableHeaderCell>
              </TableRow>
            </TableHead>

            <TableBody>
              {sortedRows.map(({ room, latest, isLoading }) => {
                const parsed = parseRoomDisplay(room);
                const rawScore = latest?.comfortScore?.overall;
                const score =
                  typeof rawScore === 'number' && Number.isFinite(rawScore)
                    ? rawScore
                    : null;
                const grade = latest?.comfortScore?.grade ?? 'N/A';
                const temp = latest?.environment?.temperature;
                const humidity = latest?.environment?.humidity;
                const noiseAvg = latest?.acoustics?.noiseAvg;
                const pm25 = latest?.airQuality?.pm2_5;
                const isSynthetic =
                  room.id.startsWith('PRESET_') || Boolean(latest?.isSynthetic);
                const isStale = Boolean(
                  latest &&
                    (latest.stale === true ||
                      isTelemetryStale(
                        latest.timestamp,
                        nowMs,
                        latest.isSynthetic
                      ))
                );

                return (
                  <TableRow
                    key={room.id}
                    className={isStale ? 'opacity-70' : undefined}
                  >
                    <TableCell className="max-w-[260px]">
                      <div className="min-w-0">
                        <Link
                          href={`/rooms/${room.id}`}
                          title={parsed.fullName}
                          className="block truncate font-medium text-ink hover:text-primary"
                        >
                          {parsed.shortName}
                        </Link>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2">
                          <span className="font-mono text-caption text-ink-muted">
                            {parsed.code}
                          </span>
                          {latest?.timestamp && !isSynthetic && (
                            <span className="text-caption text-ink-muted tabular-nums">
                              · {formatRelativeTime(latest.timestamp, nowMs, locale)}
                            </span>
                          )}
                          {isSynthetic && (
                            <span className="rounded-badge bg-status-warn-bg px-1.5 py-0.5 text-caption font-medium text-status-warn">
                              {t.dashboard.simulatedBadge}
                            </span>
                          )}
                          {isStale && (
                            <span className="rounded-badge bg-status-warn-bg px-1.5 py-0.5 text-caption font-medium text-status-warn">
                              {t.dashboard.staleBadge}
                            </span>
                          )}
                        </div>
                      </div>
                    </TableCell>

                    <TableCell nowrap>{t.common.floor(room.floor)}</TableCell>

                    <TableCell align="right" numeric nowrap>
                      {isLoading ? (
                        <Skeleton className="ml-auto h-4 w-14" />
                      ) : score !== null ? (
                        <span
                          className={
                            score < 60
                              ? 'font-medium text-status-danger'
                              : 'font-medium text-ink'
                          }
                        >
                          {formatNumber(score, 0, undefined, locale)}
                          <span className="font-normal text-ink-muted">
                            {' '}
                            / 100
                          </span>
                        </span>
                      ) : (
                        <span className="text-ink-muted">
                          {MISSING_METRIC_PLACEHOLDER}
                        </span>
                      )}
                    </TableCell>

                    <TableCell nowrap>
                      {isLoading ? (
                        <Skeleton className="h-4 w-20" />
                      ) : (
                        <GradeBadge grade={grade} score={score} />
                      )}
                    </TableCell>

                    <TableCell align="right" numeric nowrap>
                      {isLoading ? (
                        <Skeleton className="ml-auto h-4 w-10" />
                      ) : (
                        <span
                          className={getRoomMetricTextClass(room, 'temp', temp)}
                        >
                          {formatNumber(temp, 1, undefined, locale)}
                        </span>
                      )}
                    </TableCell>

                    <TableCell align="right" numeric nowrap>
                      {isLoading ? (
                        <Skeleton className="ml-auto h-4 w-10" />
                      ) : (
                        <span
                          className={getRoomMetricTextClass(
                            room,
                            'humidity',
                            humidity
                          )}
                        >
                          {formatNumber(humidity, 0, undefined, locale)}
                        </span>
                      )}
                    </TableCell>

                    <TableCell align="right" numeric nowrap>
                      {isLoading ? (
                        <Skeleton className="ml-auto h-4 w-10" />
                      ) : (
                        <span
                          className={getRoomMetricTextClass(
                            room,
                            'noise',
                            noiseAvg
                          )}
                        >
                          {formatNumber(noiseAvg, 1, undefined, locale)}
                        </span>
                      )}
                    </TableCell>

                    <TableCell align="right" numeric nowrap>
                      {isLoading ? (
                        <Skeleton className="ml-auto h-4 w-10" />
                      ) : (
                        <span
                          className={getRoomMetricTextClass(room, 'pm25', pm25)}
                        >
                          {formatNumber(pm25, 1, undefined, locale)}
                        </span>
                      )}
                    </TableCell>

                    <TableCell align="right" nowrap>
                      <div className="inline-flex items-center justify-end gap-2">
                        <ButtonLink
                          href={`/rooms/${room.id}`}
                          variant="text"
                          size="sm"
                        >
                          {t.common.details}
                        </ButtonLink>
                        <RowActionMenu
                          testId={`dashboard-room-menu-${room.id}`}
                          items={[
                            {
                              key: 'details',
                              label: t.alerts.viewDetails,
                              href: `/rooms/${room.id}`,
                            },
                            {
                              key: 'map',
                              label: t.alerts.viewOnMap,
                              href: `/floorplan?floor=${room.floor}&roomId=${room.id}`,
                            },
                          ]}
                        />
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TableScroll>
      </TableSurface>
    </>
  );
}
