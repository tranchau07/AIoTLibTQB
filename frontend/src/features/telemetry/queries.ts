import { useQuery } from '@tanstack/react-query';
import { telemetryApi } from './api';
import type { BucketInterval } from '@/types/api';
import { validateBucketRange } from '@/lib/format/metrics';

export const telemetryKeys = {
  summary: ['telemetry', 'summary'] as const,
  roomLatest: (roomId: string) => ['telemetry', 'room-latest', roomId] as const,
  roomsLatest: (roomIdsKey: string) => ['telemetry', 'rooms-latest', roomIdsKey] as const,
  deviceLatest: (deviceId: string) => ['telemetry', 'device-latest', deviceId] as const,
  roomBuckets: (roomId: string, interval: BucketInterval, start: string, end: string) =>
    ['telemetry', 'buckets', roomId, interval, start, end] as const,
  rawHistory: (mode: 'room' | 'device', targetId: string, start: string, end: string) =>
    ['telemetry', 'raw', mode, targetId, start, end] as const,
};

export function useOverviewSummaryQuery(
  enabled = true,
  refetchIntervalMs: number | false = false
) {
  return useQuery({
    queryKey: telemetryKeys.summary,
    queryFn: () => telemetryApi.getOverviewSummary(),
    enabled,
    refetchInterval: refetchIntervalMs,
  });
}

export function useRoomLatestTelemetryQuery(
  roomId: string | undefined,
  stompConnected: boolean
) {
  return useQuery({
    queryKey: telemetryKeys.roomLatest(roomId ?? ''),
    queryFn: () => telemetryApi.getRoomLatest(roomId!),
    enabled: Boolean(roomId),
    refetchInterval: stompConnected ? false : 15000,
  });
}

export function useRoomsLatestTelemetryQuery(
  roomIds: readonly string[],
  enabled: boolean,
  stompConnected: boolean
) {
  const normalizedIds = [...new Set(roomIds.filter((id) => Boolean(id) && !id.startsWith('PRESET_')))].sort();
  const key = normalizedIds.join(',');
  return useQuery({
    queryKey: telemetryKeys.roomsLatest(key),
    queryFn: ({ signal }) => telemetryApi.getRoomsLatest(normalizedIds, { signal }),
    enabled: enabled && normalizedIds.length > 0,
    refetchInterval: stompConnected ? false : 15000,
  });
}

export function useRoomBucketsQuery(params: {
  roomId: string | undefined;
  interval: BucketInterval;
  start: string;
  end: string;
}) {
  const check = validateBucketRange(params.start, params.end, params.interval);
  return useQuery({
    queryKey: telemetryKeys.roomBuckets(
      params.roomId ?? '',
      params.interval,
      params.start,
      params.end
    ),
    queryFn: ({ signal }) =>
      telemetryApi.getRoomBuckets(
        {
          roomId: params.roomId!,
          interval: params.interval,
          start: params.start,
          end: params.end,
        },
        { signal }
      ),
    enabled: Boolean(params.roomId) && check.valid,
  });
}

export function useRawTelemetryQuery(params: {
  mode: 'room' | 'device';
  targetId: string;
  start: string;
  end: string;
  enabled: boolean;
}) {
  return useQuery({
    queryKey: telemetryKeys.rawHistory(
      params.mode,
      params.targetId,
      params.start,
      params.end
    ),
    queryFn: () =>
      params.mode === 'room'
        ? telemetryApi.getRoomRawHistory({
            roomId: params.targetId,
            start: params.start,
            end: params.end,
          })
        : telemetryApi.getDeviceRawHistory({
            deviceId: params.targetId,
            start: params.start,
            end: params.end,
          }),
    enabled: params.enabled && Boolean(params.targetId),
  });
}
