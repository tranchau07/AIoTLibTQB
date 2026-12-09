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
          qc.setQueryData<PageResponse<AlertResponse>>(queryKey, {
            ...prev,
            content: upsertRealtimeAlertList(prev.content, updated),
          });
        }
      }
      void qc.invalidateQueries({ queryKey: alertKeys.all });
    },
  });
}
