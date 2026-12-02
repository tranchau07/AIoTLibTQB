'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Search,
  ShieldAlert,
} from 'lucide-react';
import {
  filterBuildingFloorTree,
  getRoomHealthBadgeStyle,
  type FloorTreeFloorNode,
  type FloorTreeRoomNode,
} from '@/lib/floorplan/floorTreeBuilder';
import { useFloorplanI18n } from '@/i18n';
import type { RoomResponse } from '@/types/api';

type VisibleTreeEntry =
  | { type: 'floor'; key: string; floorNode: FloorTreeFloorNode }
  | { type: 'room'; key: string; roomNode: FloorTreeRoomNode };

export interface FloorRoomTreeProps {
  treeNodes: readonly FloorTreeFloorNode[];
  selectedFloor: number;
  selectedRoomId: string | null;
  onSelectFloor: (floor: number) => void;
  onSelectRoom: (room: RoomResponse) => void;
  defaultExpandedFloors?: readonly number[];
  defaultCollapsed?: boolean;
  isCollapsed?: boolean;
  onCollapsedChange?: (collapsed: boolean) => void;
  className?: string;
}

export function FloorRoomTree({
  treeNodes,
  selectedFloor,
  selectedRoomId,
  onSelectFloor,
  onSelectRoom,
  defaultExpandedFloors,
  defaultCollapsed = false,
  isCollapsed: controlledCollapsed,
  onCollapsedChange,
  className = '',
}: FloorRoomTreeProps) {
  const { fp } = useFloorplanI18n();
  const [internalCollapsed, setInternalCollapsed] = useState(defaultCollapsed);
  const isCollapsed =
    controlledCollapsed !== undefined ? controlledCollapsed : internalCollapsed;

  const setCollapsed = useCallback(
    (next: boolean) => {
      if (controlledCollapsed === undefined) {
        setInternalCollapsed(next);
      }
      onCollapsedChange?.(next);
    },
    [controlledCollapsed, onCollapsedChange]
  );

  const [expandedFloors, setExpandedFloors] = useState<Set<number>>(
    () => new Set(defaultExpandedFloors ?? [selectedFloor])
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [onlyAlerts, setOnlyAlerts] = useState(false);

  const initialFocusKey = useMemo(() => {
    if (selectedRoomId) return `room:${selectedRoomId}`;
    const selectedF = treeNodes.find((f) => f.floor === selectedFloor);
    return selectedF?.key ?? treeNodes[0]?.key ?? '';
  }, [selectedRoomId, selectedFloor, treeNodes]);

  const [focusedKey, setFocusedKey] = useState<string>(initialFocusKey);
  const nodeRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  const registerNodeRef = useCallback(
    (key: string, el: HTMLDivElement | null) => {
      if (el) {
        nodeRefs.current.set(key, el);
      } else {
        nodeRefs.current.delete(key);
      }
    },
    []
  );

  const prevSelectedRoomIdRef = useRef<string | null>(selectedRoomId);
  useEffect(() => {
    if (!selectedRoomId) {
      prevSelectedRoomIdRef.current = null;
      return;
    }
    const ownerFloor = treeNodes.find((f) =>
      f.rooms.some((r) => r.id === selectedRoomId)
    );
    if (ownerFloor) {
      setExpandedFloors((prev) => {
        if (prev.has(ownerFloor.floor)) return prev;
        const next = new Set(prev);
        next.add(ownerFloor.floor);
        return next;
      });
      const targetKey = `room:${selectedRoomId}`;
      setFocusedKey(targetKey);
      if (prevSelectedRoomIdRef.current !== selectedRoomId) {
        prevSelectedRoomIdRef.current = selectedRoomId;
        window.requestAnimationFrame(() => {
          nodeRefs.current.get(targetKey)?.scrollIntoView?.({
            block: 'nearest',
          });
        });
      }
    }
  }, [selectedRoomId, treeNodes]);

  const prevSelectedFloorRef = useRef<number>(selectedFloor);
  useEffect(() => {
    if (prevSelectedFloorRef.current !== selectedFloor) {
      prevSelectedFloorRef.current = selectedFloor;
      setExpandedFloors((prev) => {
        if (prev.has(selectedFloor)) return prev;
        const next = new Set(prev);
        next.add(selectedFloor);
        return next;
      });
    }
  }, [selectedFloor]);

  const isFiltering = searchQuery.trim().length > 0 || onlyAlerts;

  const filteredTree = useMemo(
    () => filterBuildingFloorTree(treeNodes, searchQuery, onlyAlerts),
    [treeNodes, searchQuery, onlyAlerts]
  );

  const visibleEntries = useMemo<VisibleTreeEntry[]>(() => {
    const entries: VisibleTreeEntry[] = [];
    for (const floorNode of filteredTree) {
      entries.push({ type: 'floor', key: floorNode.key, floorNode });
      const expanded = isFiltering || expandedFloors.has(floorNode.floor);
      if (expanded) {
        for (const roomNode of floorNode.rooms) {
          entries.push({ type: 'room', key: roomNode.key, roomNode });
        }
      }
    }
    return entries;
  }, [filteredTree, isFiltering, expandedFloors]);

  const activeRovingKey = useMemo(() => {
    if (visibleEntries.some((e) => e.key === focusedKey)) return focusedKey;
    return visibleEntries[0]?.key ?? '';
  }, [visibleEntries, focusedKey]);

  const focusNodeByKey = useCallback((key: string) => {
    setFocusedKey(key);
    const el = nodeRefs.current.get(key);
    if (el) {
      el.focus();
      el.scrollIntoView?.({ block: 'nearest' });
    }
  }, []);

  const toggleFloorExpanded = useCallback((floor: number) => {
    setExpandedFloors((prev) => {
      const next = new Set(prev);
      if (next.has(floor)) next.delete(floor);
      else next.add(floor);
      return next;
    });
  }, []);

  const handleTreeKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>, entry: VisibleTreeEntry) => {
      const currentIdx = visibleEntries.findIndex((x) => x.key === entry.key);
      if (currentIdx < 0) return;

      switch (e.key) {
        case 'ArrowDown': {
          e.preventDefault();
          const next = visibleEntries[currentIdx + 1];
          if (next) focusNodeByKey(next.key);
          break;
        }
        case 'ArrowUp': {
          e.preventDefault();
          const prev = visibleEntries[currentIdx - 1];
          if (prev) focusNodeByKey(prev.key);
          break;
        }
        case 'Home': {
          e.preventDefault();
          if (visibleEntries[0]) focusNodeByKey(visibleEntries[0].key);
          break;
        }
        case 'End': {
          e.preventDefault();
          const last = visibleEntries[visibleEntries.length - 1];
          if (last) focusNodeByKey(last.key);
          break;
        }
        case 'ArrowRight': {
          e.preventDefault();
          if (entry.type === 'floor') {
            const expanded =
              isFiltering || expandedFloors.has(entry.floorNode.floor);
            if (!expanded) {
              setExpandedFloors((prev) => {
                const next = new Set(prev);
                next.add(entry.floorNode.floor);
                return next;
              });
            } else if (entry.floorNode.rooms.length > 0) {
              focusNodeByKey(entry.floorNode.rooms[0].key);
            }
          }
          break;
        }
        case 'ArrowLeft': {
          e.preventDefault();
          if (entry.type === 'room') {
            focusNodeByKey(`floor:${entry.roomNode.floor}`);
          } else if (entry.type === 'floor') {
            const expanded = expandedFloors.has(entry.floorNode.floor);
            if (expanded && !isFiltering) {
              setExpandedFloors((prev) => {
                const next = new Set(prev);
                next.delete(entry.floorNode.floor);
                return next;
              });
            }
          }
          break;
        }
        case 'Enter':
        case ' ': {
          e.preventDefault();
          if (entry.type === 'floor') {
            onSelectFloor(entry.floorNode.floor);
          } else {
            onSelectRoom(entry.roomNode.room);
          }
          break;
        }
      }
    },
    [
      visibleEntries,
      isFiltering,
      expandedFloors,
      focusNodeByKey,
      onSelectFloor,
      onSelectRoom,
    ]
  );

  if (isCollapsed) {
    return (
      <aside
        data-testid="floor-room-tree-panel"
        data-collapsed="true"
        aria-label={fp.tree.title}
        style={{ width: '44px' }}
        className={`flex w-11 shrink-0 flex-col items-center gap-1.5 rounded-surface border border-border-base bg-surface py-1.5 ${className}`}
      >
        <button
          type="button"
          data-testid="tree-collapse-toggle"
          onClick={() => setCollapsed(false)}
          aria-label={fp.tree.expandPanel}
          title={fp.tree.expandPanel}
          className="flex min-h-[40px] w-full items-center justify-center rounded-control text-ink-muted transition-colors hover:bg-page hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <ChevronRight className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
        </button>

        <div className="h-px w-7 bg-border-base" aria-hidden="true" />

        <div
          className="flex flex-1 flex-col items-center gap-1 overflow-y-auto px-1"
          role="group"
          aria-label={fp.tree.ariaLabel}
        >
          {treeNodes.map((floorNode) => {
            const style = getRoomHealthBadgeStyle(floorNode.worstStatusLevel);
            const isSelected = floorNode.floor === selectedFloor;
            return (
              <button
                key={floorNode.key}
                type="button"
                data-testid={`collapsed-floor-dot-${floorNode.floor}`}
                onClick={() => onSelectFloor(floorNode.floor)}
                aria-label={`${fp.floorOption(floorNode.floor)} (${style.labelVi}${
                  floorNode.totalOpenAlerts > 0
                    ? `, ${fp.tree.openAlertCount(floorNode.totalOpenAlerts)}`
                    : ''
                })`}
                title={`${fp.floorOption(floorNode.floor)} · ${style.labelVi}${
                  floorNode.totalOpenAlerts > 0
                    ? ` · !${floorNode.totalOpenAlerts}`
                    : ''
                }`}
                className={`relative flex min-h-[40px] w-10 flex-col items-center justify-center rounded-control border text-caption font-medium transition-colors ${
                  isSelected
                    ? 'border-primary bg-primary-soft text-primary'
                    : 'border-border-base bg-page text-ink hover:bg-surface'
                }`}
              >
                <span>
                  {fp.floorPrefix[0]}
                  {floorNode.floor}
                </span>
                <span
                  aria-hidden="true"
                  className={`mt-0.5 inline-block h-2 w-2 rounded-full ${style.dotBgClass}`}
                />
                {floorNode.totalOpenAlerts > 0 && (
                  <span
                    aria-hidden="true"
                    className="mt-0.5 text-caption font-semibold text-status-danger"
                  >
                    !{floorNode.totalOpenAlerts}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </aside>
    );
  }

  return (
    <aside
      data-testid="floor-room-tree-panel"
      data-collapsed="false"
      aria-label={fp.tree.title}
      className={`flex w-full shrink-0 flex-col rounded-surface border border-border-base bg-surface lg:w-72 ${className}`}
    >
      <div className="flex items-center justify-between gap-2 border-b border-border-subtle px-3 py-2">
        <span className="text-caption font-semibold text-ink">
          {fp.tree.title}
        </span>
        <button
          type="button"
          data-testid="tree-collapse-toggle"
          onClick={() => setCollapsed(true)}
          aria-label={fp.tree.collapsePanel}
          title={fp.tree.collapsePanel}
          className="inline-flex h-8 items-center gap-1 rounded-control border border-border-base bg-page px-2 text-caption font-medium text-ink-muted transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <ChevronLeft className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
          <span>{fp.tree.collapseShort}</span>
        </button>
      </div>

      <div className="space-y-2 border-b border-border-subtle px-3 py-2">
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
            strokeWidth={1.5}
            aria-hidden="true"
          />
          <input
            type="search"
            data-testid="tree-search-input"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={fp.tree.searchPlaceholder}
            aria-label={fp.tree.searchPlaceholder}
            className="h-9 w-full rounded-control border border-border-base bg-page pl-8 pr-2.5 text-caption text-ink placeholder:text-ink-muted focus:border-primary focus:bg-surface focus:outline-none focus:ring-2 focus:ring-primary/20"
          />
        </div>

        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            data-testid="tree-only-alerts-btn"
            aria-pressed={onlyAlerts}
            onClick={() => setOnlyAlerts((v) => !v)}
            className={`inline-flex h-8 items-center gap-1.5 rounded-control border px-2.5 text-caption font-medium transition-colors ${
              onlyAlerts
                ? 'border-status-danger bg-status-danger-bg text-status-danger'
                : 'border-border-base bg-surface text-ink-muted hover:text-ink'
            }`}
          >
            <ShieldAlert className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
            <span>{fp.tree.onlyAlerts}</span>
          </button>

          <span className="text-caption text-ink-muted tabular-nums">
            {fp.tree.roomsCount(
              filteredTree.reduce((sum, f) => sum + f.rooms.length, 0)
            )}
          </span>
        </div>
      </div>

      <div className="max-h-[560px] flex-1 overflow-y-auto p-2">
        {filteredTree.length === 0 ? (
          <p
            data-testid="tree-empty-state"
            className="px-2 py-4 text-center text-caption text-ink-muted"
          >
            {fp.tree.empty}
          </p>
        ) : (
          <ul
            role="tree"
            aria-label={fp.tree.ariaLabel}
            className="space-y-1"
          >
            {filteredTree.map((floorNode) => {
              const isExpanded =
                isFiltering || expandedFloors.has(floorNode.floor);
              const isFloorSelected =
                selectedFloor === floorNode.floor && !selectedRoomId;
              const floorStyle = getRoomHealthBadgeStyle(
                floorNode.worstStatusLevel
              );
              const floorDisplayLabel = fp.floorOption(floorNode.floor);
              const floorAriaLabel = `${floorDisplayLabel}, ${fp.tree.roomsCount(
                floorNode.totalRooms
              )}, ${styleToLabel(floorStyle.labelVi)}${
                floorNode.avgComfortScore !== null
                  ? `, ${floorNode.avgComfortScore}${fp.tree.pointsSuffix}`
                  : ''
              }${
                floorNode.totalOpenAlerts > 0
                  ? `, ${fp.tree.openAlertCount(floorNode.totalOpenAlerts)}`
                  : ''
              }`;

              return (
                <li key={floorNode.key} role="none">
                  <div
                    role="treeitem"
                    aria-level={1}
                    aria-expanded={isExpanded}
                    aria-selected={isFloorSelected}
                    aria-label={floorAriaLabel}
                    tabIndex={activeRovingKey === floorNode.key ? 0 : -1}
                    ref={(el) => registerNodeRef(floorNode.key, el)}
                    data-testid={`tree-floor-${floorNode.floor}`}
                    onFocus={() => setFocusedKey(floorNode.key)}
                    onKeyDown={(e) =>
                      handleTreeKeyDown(e, {
                        type: 'floor',
                        key: floorNode.key,
                        floorNode,
                      })
                    }
                    onClick={() => {
                      setFocusedKey(floorNode.key);
                      onSelectFloor(floorNode.floor);
                    }}
                    className={`flex cursor-pointer items-center justify-between gap-1.5 rounded-control px-2 py-1.5 text-caption transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                      isFloorSelected
                        ? 'bg-primary-soft font-semibold text-primary'
                        : selectedFloor === floorNode.floor
                          ? 'bg-page font-semibold text-ink'
                          : 'font-medium text-ink hover:bg-page'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span
                        aria-hidden="true"
                        data-testid={`tree-floor-toggle-${floorNode.floor}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setFocusedKey(floorNode.key);
                          toggleFloorExpanded(floorNode.floor);
                        }}
                        className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded hover:bg-border-subtle"
                      >
                        {isExpanded ? (
                          <ChevronDown className="h-4 w-4" strokeWidth={1.5} />
                        ) : (
                          <ChevronRight className="h-4 w-4" strokeWidth={1.5} />
                        )}
                      </span>
                      <span
                        aria-hidden="true"
                        className={`text-caption font-semibold ${
                          isFloorSelected
                            ? 'text-primary'
                            : floorStyle.textColorClass
                        }`}
                      >
                        {floorStyle.symbol}
                      </span>
                      <span className="truncate">{floorDisplayLabel}</span>
                      <span className="text-caption text-ink-muted tabular-nums">
                        ({floorNode.rooms.length})
                      </span>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {floorNode.avgComfortScore !== null && (
                        <span
                          className={`font-mono text-caption tabular-nums ${
                            isFloorSelected ? 'text-primary' : 'text-ink-muted'
                          }`}
                        >
                          {floorNode.avgComfortScore}
                          {fp.tree.pointsSuffix}
                        </span>
                      )}
                      {floorNode.totalOpenAlerts > 0 && (
                        <span className="rounded-full bg-status-danger-bg px-1.5 py-0.5 font-mono text-caption font-semibold leading-none text-status-danger tabular-nums">
                          !{floorNode.totalOpenAlerts}
                        </span>
                      )}
                    </div>
                  </div>

                  {isExpanded && floorNode.rooms.length > 0 && (
                    <ul
                      role="group"
                      aria-label={floorDisplayLabel}
                      className="mt-0.5 space-y-0.5 pl-4"
                    >
                      {floorNode.rooms.map((roomNode) => {
                        const isRoomSelected = selectedRoomId === roomNode.id;
                        const roomStyle = getRoomHealthBadgeStyle(
                          roomNode.statusLevel
                        );
                        const roomAriaLabel = `${roomNode.code} ${roomNode.name}, ${roomStyle.labelVi}${
                          roomNode.comfortScore !== null
                            ? `, ${roomNode.comfortScore}${fp.tree.pointsSuffix}`
                            : ''
                        }${
                          roomNode.openAlertsCount > 0
                            ? `, ${fp.tree.openAlertCount(roomNode.openAlertsCount)}`
                            : ''
                        }`;

                        return (
                          <li key={roomNode.key} role="none">
                            <div
                              role="treeitem"
                              aria-level={2}
                              aria-selected={isRoomSelected}
                              aria-label={roomAriaLabel}
                              tabIndex={
                                activeRovingKey === roomNode.key ? 0 : -1
                              }
                              ref={(el) => registerNodeRef(roomNode.key, el)}
                              data-testid={`tree-room-${roomNode.code}`}
                              data-room-id={roomNode.id}
                              onFocus={() => setFocusedKey(roomNode.key)}
                              onKeyDown={(e) =>
                                handleTreeKeyDown(e, {
                                  type: 'room',
                                  key: roomNode.key,
                                  roomNode,
                                })
                              }
                              onClick={() => {
                                setFocusedKey(roomNode.key);
                                onSelectRoom(roomNode.room);
                              }}
                              className={`flex cursor-pointer items-center justify-between gap-1.5 rounded-control px-2 py-1.5 text-caption transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                                isRoomSelected
                                  ? 'bg-primary-soft font-semibold text-primary'
                                  : 'text-ink hover:bg-page'
                              }`}
                            >
                              <div className="flex min-w-0 items-center gap-1.5">
                                <span
                                  aria-hidden="true"
                                  className={`shrink-0 text-caption font-semibold ${
                                    isRoomSelected
                                      ? 'text-primary'
                                      : roomStyle.textColorClass
                                  }`}
                                >
                                  {roomNode.symbol}
                                </span>
                                <span className="truncate">
                                  <span className="font-mono font-medium">
                                    {roomNode.shortCode}
                                  </span>{' '}
                                  <span
                                    className={
                                      isRoomSelected
                                        ? 'text-primary'
                                        : 'text-ink-muted'
                                    }
                                  >
                                    {roomNode.name}
                                  </span>
                                </span>
                              </div>

                              <div className="flex shrink-0 items-center gap-1">
                                {roomNode.comfortScore !== null && (
                                  <span
                                    className={`font-mono text-caption tabular-nums ${
                                      isRoomSelected
                                        ? 'text-primary'
                                        : 'text-ink-muted'
                                    }`}
                                  >
                                    {roomNode.comfortScore}
                                    {fp.tree.pointsSuffix}
                                  </span>
                                )}
                                {roomNode.openAlertsCount > 0 && (
                                  <span className="rounded-full bg-status-danger-bg px-1.5 py-0.5 font-mono text-caption font-semibold leading-none text-status-danger tabular-nums">
                                    !{roomNode.openAlertsCount}
                                  </span>
                                )}
                              </div>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </aside>
  );
}

function styleToLabel(label: string): string {
  return label;
}
