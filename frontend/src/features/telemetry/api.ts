import { httpClient } from '@/lib/http/client';
import type {
  BucketInterval,
  TelemetryBucketResponse,
  TelemetryResponse,
  TelemetrySummaryResponse,
} from '@/types/api';

export interface RawHistoryTruncationMeta {
  readonly truncated: boolean;
  readonly limit: number;
}

const rawHistoryMetaMap = new WeakMap<
  TelemetryResponse[],
  RawHistoryTruncationMeta
>();

export function getRawHistoryTruncationMeta(
  rows: TelemetryResponse[] | null | undefined
): RawHistoryTruncationMeta | undefined {
  if (!rows) return undefined;
  return rawHistoryMetaMap.get(rows);
}

export const telemetryApi = {
  getOverviewSummary: () =>
    httpClient.get<TelemetrySummaryResponse>('/telemetry/overview/summary'),

  getRoomLatest: (roomId: string) =>
    httpClient.get<TelemetryResponse | null>(
      `/telemetry/room/${encodeURIComponent(roomId)}/latest`
    ),

  getRoomsLatest: async (
    roomIds?: readonly string[],
    options?: { signal?: AbortSignal }
  ): Promise<Record<string, TelemetryResponse | null>> => {
    const cleanIds = (roomIds ?? []).filter((id) => id && !id.startsWith('PRESET_'));
    const query =
      cleanIds.length > 0
        ? `?roomIds=${encodeURIComponent(cleanIds.join(','))}`
        : '';
    try {
      return await httpClient.get<Record<string, TelemetryResponse | null>>(
        `/telemetry/rooms/latest${query}`,
        { signal: options?.signal }
      );
    } catch (err) {
      const isAbort =
        err instanceof Error && err.name === 'AbortError';
      const httpStatus =
        err && typeof err === 'object' && 'httpStatus' in err
          ? (err as { httpStatus?: number }).httpStatus
          : undefined;
      const shouldFallback =
        !isAbort &&
        cleanIds.length > 0 &&
        (httpStatus === 404 || httpStatus === undefined);
      if (!shouldFallback) {
        throw err;
      }
      const entries = await Promise.all(
        cleanIds.map(async (id) => {
          const val = await telemetryApi.getRoomLatest(id);
          return [id, val] as const;
        })
      );
      return Object.fromEntries(entries);
    }
  },

  getDeviceLatest: (deviceId: string) =>
    httpClient.get<TelemetryResponse | null>(
      `/telemetry/device/${encodeURIComponent(deviceId)}/latest`
    ),

  getRoomBuckets: (
    params: {
      roomId: string;
      interval: BucketInterval;
      start: string;
      end: string;
    },
    options?: { signal?: AbortSignal }
  ) => {
    const search = new URLSearchParams({
      interval: params.interval,
      start: params.start,
      end: params.end,
    });
    return httpClient.get<TelemetryBucketResponse>(
      `/telemetry/room/${encodeURIComponent(params.roomId)}/buckets?${search.toString()}`,
      { signal: options?.signal }
    );
  },

  getRoomRawHistory: async (params: {
    roomId: string;
    start: string;
    end: string;
  }) => {
    const search = new URLSearchParams({
      start: params.start,
      end: params.end,
    });
    const { data, headers } = await httpClient.getWithMeta<TelemetryResponse[]>(
      `/telemetry/room/${encodeURIComponent(params.roomId)}?${search.toString()}`
    );
    const truncatedHeader = headers.get('X-Data-Truncated');
    const limitHeader = Number.parseInt(headers.get('X-Data-Limit') ?? '', 10);
    if (Array.isArray(data) && truncatedHeader !== null) {
      rawHistoryMetaMap.set(data, {
        truncated: truncatedHeader.toLowerCase() === 'true',
        limit: Number.isFinite(limitHeader) && limitHeader > 0 ? limitHeader : 2000,
      });
    }
    return data;
  },

  getDeviceRawHistory: async (params: {
    deviceId: string;
    start: string;
    end: string;
  }) => {
    const search = new URLSearchParams({
      start: params.start,
      end: params.end,
    });
    const { data, headers } = await httpClient.getWithMeta<TelemetryResponse[]>(
      `/telemetry/device/${encodeURIComponent(params.deviceId)}?${search.toString()}`
    );
    const truncatedHeader = headers.get('X-Data-Truncated');
    const limitHeader = Number.parseInt(headers.get('X-Data-Limit') ?? '', 10);
    if (Array.isArray(data) && truncatedHeader !== null) {
      rawHistoryMetaMap.set(data, {
        truncated: truncatedHeader.toLowerCase() === 'true',
        limit: Number.isFinite(limitHeader) && limitHeader > 0 ? limitHeader : 2000,
      });
    }
    return data;
  },
};
