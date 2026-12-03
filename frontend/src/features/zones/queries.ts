import { useQuery } from '@tanstack/react-query';
import { zonesApi } from './api';

export const zoneKeys = {
  all: ['zones'] as const,
};

export function useZonesQuery(enabled = true) {
  return useQuery({
    queryKey: zoneKeys.all,
    queryFn: () => zonesApi.list(),
    enabled,
    staleTime: 10 * 60 * 1000,
  });
}
