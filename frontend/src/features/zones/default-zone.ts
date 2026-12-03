import type { DeviceResponse, ZoneResponse } from '@/types/api';

export function defaultZoneForRoom(
  roomId: string | null | undefined,
  devices: readonly DeviceResponse[],
  zones: readonly ZoneResponse[]
): string {
  const validZoneIds = zones.length > 0 ? new Set(zones.map((z) => z.id)) : null;
  if (roomId) {
    const counts = new Map<string, number>();
    for (const device of devices) {
      if (
        device.roomId === roomId &&
        device.zoneId &&
        (!validZoneIds || validZoneIds.has(device.zoneId))
      ) {
        counts.set(device.zoneId, (counts.get(device.zoneId) ?? 0) + 1);
      }
    }
    const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    if (sorted[0]?.[0]) {
      return sorted[0][0];
    }
  }
  return zones[0]?.id ?? '';
}
