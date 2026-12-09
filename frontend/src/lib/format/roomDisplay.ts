import {
  TQB_BUILDING_DEPTH_M,
  TQB_BUILDING_WIDTH_M,
  TQB_ROOM_PRESETS,
} from '@/config/tqb-floorplan-presets';
import { computePolygonSignedArea } from '@/lib/floorplan/polygon';
import type { RoomResponse } from '@/types/api';

export interface ParsedRoomDisplay {
  readonly shortName: string;
  readonly fullName: string;
  readonly code: string;
  readonly areaM2: number | null;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function findExactRoomPreset(
  room: Pick<RoomResponse, 'code' | 'name' | 'floor'>
) {
  const normalizedCode = room.code.trim().toUpperCase();
  const byCode = TQB_ROOM_PRESETS.find(
    (p) =>
      p.code.toUpperCase() === normalizedCode ||
      (p.legacyCodes?.some((lc) => lc.toUpperCase() === normalizedCode) ?? false)
  );
  if (byCode) return byCode;

  const lowerName = room.name.trim().toLowerCase();
  const byName = TQB_ROOM_PRESETS.find(
    (p) => p.floor === room.floor && p.name.trim().toLowerCase() === lowerName
  );
  return byName ?? null;
}

export function parseRoomDisplay(
  room: Pick<RoomResponse, 'code' | 'name' | 'floor' | 'boundaryPolygon'>
): ParsedRoomDisplay {
  const rawName = (room.name ?? '').trim();
  const code = (room.code ?? '').trim();

  let parsedArea: number | null = null;
  const areaMatch = rawName.match(/\((\d+(?:[.,]\d+)?)\s*m[²2]\)/i);
  if (areaMatch) {
    const val = Number.parseFloat(areaMatch[1].replace(',', '.'));
    if (Number.isFinite(val) && val > 0) {
      parsedArea = val;
    }
  }

  let shortName = rawName
    .replace(/\s*\(\d+(?:[.,]\d+)?\s*m[²2]\)/gi, '')
    .trim();

  if (code) {
    const codeRegex = new RegExp(`\\s*[\\(\\[]${escapeRegExp(code)}[\\)\\]]\\s*$`, 'i');
    shortName = shortName.replace(codeRegex, '').trim();
  }

  if (!shortName) {
    shortName = rawName || code;
  }

  let areaM2 = parsedArea;
  if (areaM2 === null) {
    const preset = findExactRoomPreset(room);
    if (
      typeof preset?.areaM2 === 'number' &&
      Number.isFinite(preset.areaM2) &&
      preset.areaM2 > 0
    ) {
      areaM2 = preset.areaM2;
    }
  }
  if (areaM2 === null && room.boundaryPolygon && room.boundaryPolygon.length >= 3) {
    const normArea = Math.abs(computePolygonSignedArea(room.boundaryPolygon));
    if (Number.isFinite(normArea) && normArea > 0.0001) {
      areaM2 = +(normArea * TQB_BUILDING_WIDTH_M * TQB_BUILDING_DEPTH_M).toFixed(1);
    }
  }

  return {
    shortName,
    fullName: rawName || code,
    code,
    areaM2,
  };
}

export function resolveDynamicFloors(
  rooms: readonly Pick<RoomResponse, 'floor'>[]
): number[] {
  const floors = new Set<number>();
  for (const r of rooms) {
    if (typeof r.floor === 'number' && Number.isFinite(r.floor)) {
      floors.add(r.floor);
    }
  }
  return Array.from(floors).sort((a, b) => a - b);
}
