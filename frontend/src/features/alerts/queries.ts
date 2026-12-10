import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { upsertRealtimeAlertList } from '@/lib/realtime/stomp-client';
import type {
  AlertResponse,
  AlertWorkflowUpdateRequest,
  PageResponse,
} from '@/types/api';
import { alertsApi, type AlertFilterParams } from './api';

export const alertKeys = {
  all: ['alerts'] as const,
  list: (params: AlertFilterParams) => ['alerts', 'list', params] as const,
  unreadCount: ['alerts', 'unread-count'] as const,
  unassignedCount: ['alerts', 'unassigned-count'] as const,
};

export function useAlertsQuery(
  params: AlertFilterParams = {},
  enabled = true,
  refetchInterval: number | false = false
) {
  return useQuery({
    queryKey: alertKeys.list(params),
    queryFn: () => alertsApi.list(params),
    enabled,
    refetchInterval,
  });
}

export function useUnreadAlertsCountQuery(
  enabled = true,
  refetchInterval: number | false = false
) {
  return useQuery({
    queryKey: alertKeys.unreadCount,
    queryFn: () => alertsApi.getUnreadCount(),
    enabled,
    refetchInterval,
  });
}

export function useUnassignedAlertsCountQuery(
  enabled = true,
  refetchInterval: number | false = false
) {
  return useQuery({
    queryKey: alertKeys.unassignedCount,
    queryFn: () => alertsApi.getUnassignedCount(),
    enabled,
    refetchInterval,
    retry: false,
  });
}

export function useAcknowledgeAlertMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => alertsApi.acknowledge(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: alertKeys.all });
    },
  });
}

export function useResolveAlertMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => alertsApi.resolve(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: alertKeys.all });
    },
  });
}

export function useUpdateAlertWorkflowMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      body,
    }: {
      id: string;
      body: AlertWorkflowUpdateRequest;
    }) => alertsApi.updateWorkflow(id, body),
    onSuccess: (updated) => {
      if (updated) {
        const listQueries = qc.getQueriesData<PageResponse<AlertResponse>>({
          queryKey: ['alerts', 'list'],
        });
        for (const [queryKey, prev] of listQueries) {
          if (!prev) continue;
          const params = (queryKey[2] ?? {}) as AlertFilterParams;
          const matchesRoom = !params.roomId || params.roomId === updated.roomId;
          const matchesType = !params.type || params.type === updated.type;
          const matchesStatus = !params.status || params.status === updated.status;
          if (!matchesRoom || !matchesType) {
            continue;
          }
          if (!matchesStatus) {
            if (!prev.content.some((a) => a.id === updated.id)) {
              continue;
            }
            const nextContent = prev.content.filter((a) => a.id !== updated.id);
            const nextTotalElements = Math.max(0, prev.totalElements - 1);
            const pageSize = params.size ?? (prev.size > 0 ? prev.size : 10);
            const nextTotalPages =
              nextTotalElements === 0
                ? 0
                : Math.ceil(nextTotalElements / pageSize);
            qc.setQueryData<PageResponse<AlertResponse>>(queryKey, {
              ...prev,
              content: nextContent,
              totalElements: nextTotalElements,
              totalPages: nextTotalPages,
              last: nextTotalPages === 0 ? true : (prev.page ?? 0) + 1 >= nextTotalPages,
            });
            continue;
          }
          qc.setQueryData<PageResponse<AlertResponse>>(queryKey, {
            ...prev,
            content: upsertRealtimeAlertList(prev.content, updated, {
              sortBy: params.sortBy,
              direction: params.direction,
              maxSize: params.size ?? (prev.size > 0 ? prev.size : undefined),
            }),
          });
        }
      }
      void qc.invalidateQueries({ queryKey: alertKeys.all });
    },
  });
}
