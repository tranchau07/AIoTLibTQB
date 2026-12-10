'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useAuthStore } from '@/features/auth/store';
import {
  AlertSeverityBadge,
  AlertStatusBadge,
  AlertTypeBadge,
} from '@/features/alerts/components/AlertBadges';
import { resolveAlertFloorplanTarget } from '@/features/alerts/navigation';
import {
  useAlertsQuery,
  useUnreadAlertsCountQuery,
} from '@/features/alerts/queries';
import { useAllRoomsQuery } from '@/features/rooms/queries';
import { DashboardRoomsTable } from '@/features/telemetry/components/DashboardRoomsTable';
import {
  useOverviewSummaryQuery,
  useRoomsLatestTelemetryQuery,
} from '@/features/telemetry/queries';
import { useI18n } from '@/i18n';
import { formatDateTime, isTelemetryStale } from '@/lib/format/datetime';
import {
  formatBottleneckReason,
  formatNumber,
  MISSING_METRIC_PLACEHOLDER,
} from '@/lib/format/metrics';
import { parseRoomDisplay, resolveDynamicFloors } from '@/lib/format/roomDisplay';
import { useStompConnectionState } from '@/lib/realtime/use-room-stream';
import {
  ButtonLink,
  CollapsibleSection,
  EmptyState,
  ErrorBanner,
  ForbiddenState,
  GradeBadge,
  PageHeader,
  Skeleton,
  SummaryStrip,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
  TableScroll,
  TableSurface,
  type SummaryStripItem,
} from '@/components/ui/primitives';

export default function DashboardPage() {
  const capabilities = useAuthStore((s) => s.capabilities);
  const stompConnected = useStompConnectionState();
  const { locale, t } = useI18n();
  const [selectedFloor, setSelectedFloor] = useState<number | 'ALL'>('ALL');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 15_000);
    return () => window.clearInterval(timer);
  }, []);

  const canViewDashboard =
    capabilities.canViewDashboard || capabilities.isAdmin;
  const alertFallbackInterval = stompConnected ? (false as const) : 15000;

  const summaryQuery = useOverviewSummaryQuery(
    canViewDashboard,
    stompConnected ? 15000 : 10000
  );

  const roomsQuery = useAllRoomsQuery({}, canViewDashboard);

  const unreadAlertsQuery = useUnreadAlertsCountQuery(
    capabilities.canViewAlerts,
    alertFallbackInterval
  );

  const recentAlertsQuery = useAlertsQuery(
    { page: 0, size: 5, sortBy: 'startedAt', direction: 'DESC' },
    capabilities.canViewAlerts,
    alertFallbackInterval
  );

  const rooms = useMemo(
    () => roomsQuery.data?.content ?? [],
    [roomsQuery.data]
  );

  const roomIds = useMemo(() => rooms.map((r) => r.id), [rooms]);
  const roomLatestBatchQuery = useRoomsLatestTelemetryQuery(
    roomIds,
    canViewDashboard && rooms.length > 0,
    stompConnected
  );

  const freshOnlineRoomsCount = useMemo(() => {
    if (rooms.length === 0) return null;
    if (!roomLatestBatchQuery.isFetched) return null;
    const map = roomLatestBatchQuery.data ?? {};
    let count = 0;
    rooms.forEach((room) => {
      const latest = map[room.id];
      if (
        latest &&
        latest.stale !== true &&
        !isTelemetryStale(latest.timestamp, nowMs, latest.isSynthetic)
      ) {
        count += 1;
      }
    });
    return count;
  }, [rooms, roomLatestBatchQuery.isFetched, roomLatestBatchQuery.data, nowMs]);

  const roomLookupMap = useMemo(() => {
    const map = new Map<
      string,
      { shortName: string; fullName: string; code: string; floor: number }
    >();
    for (const r of rooms) {
      const parsed = parseRoomDisplay(r);
      map.set(r.id, {
        shortName: parsed.shortName,
        fullName: parsed.fullName,
        code: parsed.code,
        floor: r.floor,
      });
    }
    return map;
  }, [rooms]);

  const availableFloors = useMemo(() => resolveDynamicFloors(rooms), [rooms]);

  const filteredRooms = useMemo(() => {
    if (selectedFloor === 'ALL') return rooms;
    return rooms.filter((r) => r.floor === selectedFloor);
  }, [rooms, selectedFloor]);

  const summary = summaryQuery.data;
  const isSummaryEmpty =
    !summary || summary.totalRooms === 0 || summary.overallGrade === 'N/A';

  const unreadCount = unreadAlertsQuery.data ?? 0;

  const summaryItems: SummaryStripItem[] = [
    {
      key: 'online',
      label: t.dashboard.onlineRooms,
      value: summaryQuery.isLoading
        ? MISSING_METRIC_PLACEHOLDER
        : freshOnlineRoomsCount !== null
          ? freshOnlineRoomsCount
          : summary?.totalRooms ?? 0,
      unit: `/ ${rooms.length} ${t.dashboard.roomsUnit}`,
    },
    {
      key: 'optimal',
      label: t.dashboard.optimalRooms,
      value: summaryQuery.isLoading
        ? MISSING_METRIC_PLACEHOLDER
        : summary?.optimalRoomsCount ?? 0,
      unit: t.dashboard.roomsUnit,
    },
    {
      key: 'comfort',
      label: t.dashboard.avgComfort,
      value: summaryQuery.isLoading
        ? MISSING_METRIC_PLACEHOLDER
        : isSummaryEmpty
          ? MISSING_METRIC_PLACEHOLDER
          : formatNumber(summary?.averageComfortScore, 0, undefined, locale),
      unit: '/ 100',
      extra: (
        <GradeBadge
          grade={summary?.overallGrade ?? 'N/A'}
          score={isSummaryEmpty ? null : summary?.averageComfortScore}
        />
      ),
    },
    {
      key: 'alerts',
      label: t.dashboard.openAlerts,
      value: !capabilities.canViewAlerts
        ? MISSING_METRIC_PLACEHOLDER
        : unreadAlertsQuery.isLoading
          ? MISSING_METRIC_PLACEHOLDER
          : unreadCount,
      valueTone:
        capabilities.canViewAlerts && unreadCount > 0 ? 'danger' : 'default',
      extra: capabilities.canViewAlerts ? (
        <Link
          href="/alerts"
          className="text-caption font-medium text-primary hover:underline"
        >
          {t.common.details}
        </Link>
      ) : (
        <span className="text-caption text-ink-muted">
          {t.dashboard.internalOnly}
        </span>
      ),
    },
  ];

  const recentAlerts = recentAlertsQuery.data?.content ?? [];
  const roomsTruncated = Boolean(
    roomsQuery.data && roomsQuery.data.totalElements > rooms.length
  );

  if (!canViewDashboard) {
    return (
      <div className="page">
        <PageHeader title={t.dashboard.title} />
        <ForbiddenState showDashboardLink={false} />
      </div>
    );
  }

  return (
    <div className="page">

      <PageHeader
        title={t.dashboard.title}
        actions={
          <ButtonLink href="/floorplan" variant="secondary" size="md">
            {t.dashboard.floorplanButton}
          </ButtonLink>
        }
      />

      {summaryQuery.isError && (
        <ErrorBanner
          message={t.dashboard.loadError}
          onRetry={() => void summaryQuery.refetch()}
        />
      )}

      {roomsQuery.isError && (
        <ErrorBanner
          message={t.dashboard.loadError}
          onRetry={() => void roomsQuery.refetch()}
        />
      )}

      {roomsTruncated && roomsQuery.data && (
        <div
          role="status"
          className="rounded-surface border border-status-warn-border bg-status-warn-bg px-3 py-2 text-caption text-status-warn"
        >
          {t.dashboard.truncatedRoomsNotice(
            rooms.length,
            roomsQuery.data.totalElements
          )}
        </div>
      )}

      <SummaryStrip items={summaryItems} ariaLabel={t.dashboard.title} />

      <section aria-label={t.dashboard.roomListTitle} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="section-title">{t.dashboard.roomListTitle}</h2>

          <div
            className="flex flex-wrap items-center gap-2"
            role="group"
            aria-label={t.dashboard.floorFilterLabel}
          >
            <button
              type="button"
              onClick={() => setSelectedFloor('ALL')}
              aria-pressed={selectedFloor === 'ALL'}
              className={`h-9 whitespace-nowrap rounded-control border px-3 text-body font-medium transition-colors ${
                selectedFloor === 'ALL'
                  ? 'border-primary bg-primary-soft text-primary'
                  : 'border-border-input bg-surface text-ink-muted hover:bg-page hover:text-ink'
              }`}
            >
              {t.dashboard.allFloors(rooms.length)}
            </button>
            {availableFloors.map((fl) => (
              <button
                key={fl}
                type="button"
                onClick={() => setSelectedFloor(fl)}
                aria-pressed={selectedFloor === fl}
                className={`h-9 whitespace-nowrap rounded-control border px-3 text-body font-medium transition-colors ${
                  selectedFloor === fl
                    ? 'border-primary bg-primary-soft text-primary'
                    : 'border-border-input bg-surface text-ink-muted hover:bg-page hover:text-ink'
                }`}
              >
                {t.common.floor(fl)}
              </button>
            ))}
          </div>
        </div>

        <DashboardRoomsTable
          rooms={filteredRooms}
          stompConnected={stompConnected}
          isLoadingRooms={roomsQuery.isLoading}
          onResetFloor={
            selectedFloor !== 'ALL' ? () => setSelectedFloor('ALL') : undefined
          }
        />
      </section>

      {capabilities.canViewAlerts && (
        <CollapsibleSection
          title={t.dashboard.recentAlerts}
          badge={
            <span className="rounded-badge bg-status-empty-bg px-2 py-0.5 text-caption font-medium tabular-nums text-ink-muted">
              {recentAlerts.length}
            </span>
          }
          actions={
            <Link
              href="/alerts"
              className="text-caption font-medium text-primary hover:underline"
            >
              {t.dashboard.viewAllAlerts}
            </Link>
          }
          defaultOpen={unreadCount > 0}
        >
          {recentAlertsQuery.isLoading ? (
            <div className="space-y-2">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : recentAlerts.length === 0 ? (
            <p className="text-body text-ink-muted">
              {t.dashboard.emptyAlerts}
            </p>
          ) : (
            <TableSurface className="border-0">
              <TableScroll>
                <Table>
                  <TableHead>
                    <TableRow>
                      <TableHeaderCell>{t.alerts.columns.severity}</TableHeaderCell>
                      <TableHeaderCell>{t.alerts.columns.status}</TableHeaderCell>
                      <TableHeaderCell>{t.alerts.columns.incident}</TableHeaderCell>
                      <TableHeaderCell>{t.alerts.columns.room}</TableHeaderCell>
                      <TableHeaderCell>{t.dashboard.detailColumn}</TableHeaderCell>
                      <TableHeaderCell align="right">
                        {t.alerts.columns.time}
                      </TableHeaderCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {recentAlerts.map((alert) => {
                      const target = resolveAlertFloorplanTarget(alert, rooms);
                      const roomInfo = alert.roomId
                        ? roomLookupMap.get(alert.roomId)
                        : undefined;
                      const roomName = roomInfo
                        ? roomInfo.shortName
                        : alert.hardwareId || alert.roomId || t.alerts.globalRoom;

                      return (
                        <TableRow key={alert.id}>
                          <TableCell nowrap>
                            <AlertSeverityBadge severity={alert.severity} />
                          </TableCell>
                          <TableCell nowrap>
                            <AlertStatusBadge status={alert.status} />
                          </TableCell>
                          <TableCell nowrap>
                            <AlertTypeBadge type={alert.type} />
                          </TableCell>
                          <TableCell className="max-w-[220px]">
                            <Link
                              href={target.href}
                              className="block truncate font-medium text-ink hover:text-primary"
                            >
                              {roomName}
                            </Link>
                            {roomInfo?.code && (
                              <span className="block truncate font-mono text-caption text-ink-muted">
                                {roomInfo.code}
                              </span>
                            )}
                          </TableCell>
                          <TableCell className="max-w-[320px]">
                            <span className="line-clamp-1 text-ink-muted">
                              {alert.message
                                ? formatBottleneckReason(alert.message, locale)
                                : MISSING_METRIC_PLACEHOLDER}
                            </span>
                          </TableCell>
                          <TableCell align="right" numeric nowrap>
                            <span className="text-ink-muted">
                              {formatDateTime(alert.startedAt, locale)}
                            </span>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </TableScroll>
            </TableSurface>
          )}
        </CollapsibleSection>
      )}
    </div>
  );
}
