import { describe, expect, it } from 'vitest';
import { defaultZoneForRoom } from '../default-zone';
import type { DeviceResponse, ZoneResponse } from '@/types/api';

const CANONICAL_ZONES: ZoneResponse[] = [
  { id: 'ZONE_A', name: 'Phòng đọc & Cánh Tây' },
  { id: 'ZONE_B', name: 'Thảo luận nhóm & Cánh Đông' },
  { id: 'ZONE_C', name: 'Kho lưu trữ & Phòng truyền thống' },
  { id: 'ZONE_HALL', name: 'Sảnh trung tâm' },
];

function makeDevice(id: string, roomId: string | null, zoneId: string): DeviceResponse {
  return {
    id,
    name: id,
    hardwareId: id,
    zoneId,
    roomId,
    deviceType: 'ESP32_MULTI_SENSOR',
    location: null,
    posX: null,
    posY: null,
    active: true,
    connectionState: 'ONLINE',
    online: true,
    lastSeenAt: null,
    lastOfflineAt: null,
    firmwareVersion: null,
  };
}

describe('defaultZoneForRoom', () => {
  it('picks the majority canonical zone among devices already mapped to the room', () => {
    const devices = [
      makeDevice('d1', 'room-1', 'ZONE_B'),
      makeDevice('d2', 'room-1', 'ZONE_C'),
      makeDevice('d3', 'room-1', 'ZONE_B'),
      makeDevice('d4', 'room-2', 'ZONE_A'),
    ];

    expect(defaultZoneForRoom('room-1', devices, CANONICAL_ZONES)).toBe('ZONE_B');
  });

  it('ignores non-canonical legacy zones such as ZONE_FLOOR_1 when canonical zones are loaded', () => {
    const devices = [
      makeDevice('d1', 'room-1', 'ZONE_FLOOR_1'),
      makeDevice('d2', 'room-1', 'ZONE_C'),
    ];

    expect(defaultZoneForRoom('room-1', devices, CANONICAL_ZONES)).toBe('ZONE_C');
  });

  it('falls back to the first canonical zone when the room has no devices', () => {
    expect(defaultZoneForRoom('empty-room', [], CANONICAL_ZONES)).toBe('ZONE_A');
    expect(defaultZoneForRoom(null, [], CANONICAL_ZONES)).toBe('ZONE_A');
  });

  it('returns empty string when neither matching devices nor configured zones exist', () => {
    expect(defaultZoneForRoom('room-1', [], [])).toBe('');
  });
});
