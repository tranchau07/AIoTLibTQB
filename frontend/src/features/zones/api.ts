import { httpClient } from '@/lib/http/client';
import type { ZoneResponse } from '@/types/api';

export const zonesApi = {
  list: () => httpClient.get<ZoneResponse[]>('/zones'),
};
