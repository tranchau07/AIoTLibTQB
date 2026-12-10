'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignStartVertical,
  Copy,
  History,
  Lock,
  Redo2,
  RotateCw,
  Save,
  Trash2,
  Undo2,
  Unlock,
} from 'lucide-react';
import {
  FURNITURE_CATALOG,
  filterVisibleFurnitureCatalog,
  resolveFurnitureCatalogEntry,
  type FurnitureCatalogEntry,
} from '@/config/furniture-catalog';
import { formatVietnamDateTime } from '@/lib/format/datetime';
import { computeVisualPolygonCenter } from '@/lib/floorplan/polygon';
import {
  alignFurnitureItems,
  clampFurnitureDimensions,
  duplicateFurnitureItemsSmartly,
  findNearestValidPlacement,
  generateNextFurnitureLabel,
  metersToNormalizedPoint,
  normalizedToMetersPoint,
  snapToGridMeters,
  validateFurnitureLayout,
  type FurnitureAlignMode,
  type FurnitureValidationResult,
} from '@/lib/floorplan/furnitureGeometry';
import { useFloorplanI18n } from '@/i18n';
import type {
  FurnitureAuditEntry,
  FurnitureItem,
  Point2D,
  RoomResponse,
} from '@/types/api';

export interface FurnitureLayerEditorProps {
  room: RoomResponse;
  roomPolygon: readonly Point2D[];
  structuralColumns?: readonly Point2D[];
  catalog?: readonly FurnitureCatalogEntry[];
  hideSensitive?: boolean;
  items: readonly FurnitureItem[];
  canUndo: boolean;
  canRedo: boolean;
  selectedIds: readonly string[];
  onSelectIds: (ids: string[]) => void;
  onCommitItems: (nextItems: FurnitureItem[]) => void;
  onUndo: () => void;
  onRedo: () => void;
  validation?: FurnitureValidationResult;
  snapEnabled: boolean;
  gridStepM?: number;
  onSnapEnabledChange: (enabled: boolean) => void;
  showLayer: boolean;
  onShowLayerChange: (show: boolean) => void;
  opacity: number;
  onOpacityChange: (opacity: number) => void;
  version: number | null;
  updatedBy?: string | null;
  updatedAt?: string | null;
  auditHistory: readonly FurnitureAuditEntry[];
  isSaving?: boolean;
  hasConflict?: boolean;
  errorMessage?: string | null;
  isReadOnlyPreset?: boolean;
  onSave: (changeNote?: string) => void;
  onReload: () => void;
  onExitEdit?: () => void;
}

function generateFurnitureId(typeId: string): string {
  const slug = typeId.toLowerCase().replace(/[^a-z0-9]+/g, '_');
  const rand = Math.random().toString(36).slice(2, 7);
  return `furn_${slug}_${Date.now().toString(36)}_${rand}`;
}

export function FurnitureLayerEditor({
  room,
  roomPolygon,
  structuralColumns,
  catalog = FURNITURE_CATALOG,
  hideSensitive = false,
  items,
  canUndo,
  canRedo,
  selectedIds,
  onSelectIds,
  onCommitItems,
  onUndo,
  onRedo,
  validation: externalValidation,
  snapEnabled,
  gridStepM = 0.25,
  onSnapEnabledChange,
  showLayer,
  onShowLayerChange,
  opacity,
  onOpacityChange,
  version,
  updatedBy,
  updatedAt,
  auditHistory,
  isSaving = false,
  hasConflict = false,
  errorMessage = null,
  isReadOnlyPreset = false,
  onSave,
  onReload,
  onExitEdit,
}: FurnitureLayerEditorProps) {
  const { fp } = useFloorplanI18n();
  const [changeNote, setChangeNote] = useState<string>('');

  const visibleCatalog = useMemo(
    () => filterVisibleFurnitureCatalog(catalog, hideSensitive),
    [catalog, hideSensitive]
  );

  const validation = useMemo(
    () =>
      externalValidation ??
      validateFurnitureLayout(items, roomPolygon, catalog, structuralColumns),
    [externalValidation, items, roomPolygon, catalog, structuralColumns]
  );

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectedItems = useMemo(
    () => items.filter((it) => selectedSet.has(it.id)),
    [items, selectedSet]
  );
  const singleItem = selectedItems.length === 1 ? selectedItems[0] : null;
  const anySelectedUnlocked = selectedItems.some((it) => !it.locked);
  const anySelectedLocked = selectedItems.some((it) => it.locked);

  const handleAddItem = (entry: FurnitureCatalogEntry) => {
    const baseCenter =
      roomPolygon.length >= 3
        ? computeVisualPolygonCenter(roomPolygon)
        : { x: 0.5, y: 0.5 };
    const dims = clampFurnitureDimensions(
      entry.defaultWidthM,
      entry.defaultDepthM,
      entry.typeId,
      catalog
    );

    const chosenNorm = findNearestValidPlacement(
      {
        typeId: entry.typeId,
        widthM: dims.widthM,
        depthM: dims.depthM,
        rotationDeg: 0,
      },
      items,
      roomPolygon,
      structuralColumns,
      baseCenter,
      snapEnabled ? gridStepM : 0,
      catalog
    );

    const nextItem: FurnitureItem = {
      id: generateFurnitureId(entry.typeId),
      typeId: entry.typeId,
      label: generateNextFurnitureLabel(entry.typeId, items, catalog),
      x: chosenNorm.x,
      y: chosenNorm.y,
      widthM: dims.widthM,
      depthM: dims.depthM,
      rotationDeg: 0,
      locked: false,
    };

    onCommitItems([...items, nextItem]);
    onSelectIds([nextItem.id]);
  };

  const updateSingleItem = (
    itemId: string,
    updater: (prev: FurnitureItem) => FurnitureItem
  ) => {
    const target = items.find((i) => i.id === itemId);
    if (!target || target.locked) return;
    const next = items.map((it) => (it.id === itemId ? updater(it) : it));
    onCommitItems(next);
  };

  const handleDuplicateSelected = useCallback(
    (countCopies = 1) => {
      if (selectedItems.length === 0) return;
      const clones = duplicateFurnitureItemsSmartly(
        items,
        selectedIds,
        countCopies,
        roomPolygon,
        structuralColumns,
        snapEnabled ? gridStepM : 0,
        catalog
      );
      if (clones.length === 0) return;
      onCommitItems([...items, ...clones]);
      onSelectIds(clones.map((c) => c.id));
    },
    [
      selectedItems.length,
      items,
      selectedIds,
      roomPolygon,
      structuralColumns,
      snapEnabled,
      gridStepM,
      catalog,
      onCommitItems,
      onSelectIds,
    ]
  );

  const handleToggleLockSelected = () => {
    if (selectedItems.length === 0) return;
    const shouldLock = selectedItems.some((it) => !it.locked);
    onCommitItems(
      items.map((it) =>
        selectedSet.has(it.id) ? { ...it, locked: shouldLock } : it
      )
    );
  };

  const handleDeleteSelected = useCallback(() => {
    if (!anySelectedUnlocked) return;
    const next = items.filter(
      (it) => !(selectedSet.has(it.id) && !it.locked)
    );
    const remainingSelected = selectedIds.filter((id) =>
      next.some((it) => it.id === id)
    );
    onCommitItems(next);
    onSelectIds(remainingSelected);
  }, [anySelectedUnlocked, items, selectedSet, selectedIds, onCommitItems, onSelectIds]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTextInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        if (isTextInput) return;
        e.preventDefault();
        if (e.shiftKey) {
          if (canRedo) onRedo();
        } else if (canUndo) {
          onUndo();
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        if (isTextInput) return;
        e.preventDefault();
        if (canRedo) onRedo();
        return;
      }
      if (isTextInput) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        if (selectedItems.length > 0) {
          e.preventDefault();
          handleDuplicateSelected(1);
        }
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (anySelectedUnlocked) {
          e.preventDefault();
          handleDeleteSelected();
        }
        return;
      }

      if (e.key.toLowerCase() === 'r' && anySelectedUnlocked) {
        e.preventDefault();
        const deltaDeg = e.shiftKey ? 45 : 90;
        onCommitItems(
          items.map((it) =>
            selectedSet.has(it.id) && !it.locked
              ? { ...it, rotationDeg: (it.rotationDeg + deltaDeg) % 360 }
              : it
          )
        );
        return;
      }

      if (
        (e.key === 'ArrowUp' ||
          e.key === 'ArrowDown' ||
          e.key === 'ArrowLeft' ||
          e.key === 'ArrowRight') &&
        anySelectedUnlocked
      ) {
        e.preventDefault();
        const step = e.shiftKey ? 0.5 : gridStepM;
        const dxM = e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0;
        const dyM = e.key === 'ArrowDown' ? step : e.key === 'ArrowUp' ? -step : 0;
        onCommitItems(
          items.map((it) => {
            if (!selectedSet.has(it.id) || it.locked) return it;
            const curM = normalizedToMetersPoint({ x: it.x, y: it.y });
            const nextNorm = metersToNormalizedPoint({
              x: curM.x + dxM,
              y: curM.y + dyM,
            });
            return {
              ...it,
              x: Number(Math.max(0.01, Math.min(0.99, nextNorm.x)).toFixed(4)),
              y: Number(Math.max(0.01, Math.min(0.99, nextNorm.y)).toFixed(4)),
            };
          })
        );
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    canUndo,
    canRedo,
    onUndo,
    onRedo,
    selectedItems.length,
    anySelectedUnlocked,
    handleDuplicateSelected,
    handleDeleteSelected,
    onCommitItems,
    items,
    selectedSet,
    gridStepM,
  ]);

  const handleAlign = (mode: FurnitureAlignMode) => {
    const aligned = alignFurnitureItems(items, selectedIds, mode, roomPolygon);
    onCommitItems(aligned);
  };

  const singleMeters = singleItem
    ? normalizedToMetersPoint({ x: singleItem.x, y: singleItem.y })
    : null;

  const [numericDrafts, setNumericDrafts] = useState<
    Partial<Record<'xm' | 'ym' | 'width' | 'depth' | 'rotation', string>>
  >({});
  const singleItemId = singleItem?.id ?? null;

  useEffect(() => {
    setNumericDrafts({});
  }, [singleItemId]);

  const isIntermediateNumericInput = (raw: string): boolean => {
    const trimmed = raw.trim();
    return (
      trimmed === '' ||
      trimmed === '-' ||
      trimmed === '.' ||
      trimmed === '-.' ||
      trimmed.endsWith('.') ||
      trimmed.endsWith(',')
    );
  };

  const clearNumericDraft = (
    field: 'xm' | 'ym' | 'width' | 'depth' | 'rotation'
  ) => {
    setNumericDrafts((prev) => {
      if (!(field in prev)) return prev;
      const copy = { ...prev };
      delete copy[field];
      return copy;
    });
  };

  return (
    <div
      data-testid="furniture-layer-editor"
      className="space-y-3 rounded-surface border border-border-base bg-surface p-3 text-caption text-ink"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-2">
        <div>
          <h3 className="text-xs font-semibold text-ink">
            {fp.furniture.paletteTitle}
          </h3>
          <p className="text-caption text-ink-muted">
            {room.code} · {fp.furniture.versionLabel(version)}
            {updatedBy ? ` · ${updatedBy}` : ''}
            {updatedAt ? ` · ${formatVietnamDateTime(updatedAt)}` : ''}
          </p>
        </div>
        {onExitEdit && (
          <button
            type="button"
            data-testid="furniture-exit-edit-btn"
            onClick={onExitEdit}
            className="h-8 rounded-control border border-border-strong bg-surface px-2.5 text-caption font-medium text-ink hover:bg-page"
          >
            {fp.furniture.exitEdit}
          </button>
        )}
      </div>

      {hasConflict && (
        <div
          role="alert"
          data-testid="furniture-conflict-banner"
          className="space-y-1.5 rounded-control border border-status-warn-border bg-status-warn-bg p-2.5 text-status-warn"
        >
          <p className="text-caption font-medium">
            {fp.furniture.conflictBanner}
          </p>
          <button
            type="button"
            data-testid="furniture-reload-btn"
            onClick={onReload}
            className="h-8 rounded-control border border-status-warn-border bg-surface px-2.5 text-caption font-medium text-status-warn hover:bg-page"
          >
            {fp.furniture.reloadButton}
          </button>
        </div>
      )}

      {errorMessage && !hasConflict && (
        <div
          role="alert"
          data-testid="furniture-error-banner"
          className="rounded-control border border-status-danger-border bg-status-danger-bg px-2.5 py-2 text-caption font-medium text-status-danger"
        >
          {errorMessage}
        </div>
      )}

      {isReadOnlyPreset && (
        <div className="rounded-control border border-border-base bg-page px-2.5 py-2 text-caption text-ink-muted">
          {fp.furniture.presetReadonlyHint}
        </div>
      )}

      <div className="space-y-2 rounded-control border border-border-base bg-page p-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="inline-flex items-center gap-1.5 font-medium text-ink">
            <input
              type="checkbox"
              data-testid="furniture-layer-visibility-toggle"
              checked={showLayer}
              onChange={(e) => onShowLayerChange(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-border-strong accent-primary"
            />
            <span>{fp.furniture.layerToggle}</span>
          </label>

          <label className="inline-flex items-center gap-1.5 font-medium text-ink">
            <input
              type="checkbox"
              data-testid="furniture-snap-toggle"
              checked={snapEnabled}
              onChange={(e) => onSnapEnabledChange(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-border-strong accent-primary"
            />
            <span>{fp.furniture.snapGridLabel}</span>
          </label>
        </div>

        <div className="flex items-center gap-2">
          <span className="shrink-0 text-caption text-ink-muted">
            {fp.furniture.opacityLabel}:
          </span>
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={Math.round(opacity * 100)}
            aria-label={fp.furniture.opacityLabel}
            data-testid="furniture-opacity-slider"
            onChange={(e) =>
              onOpacityChange(
                Math.max(0, Math.min(1, Number(e.target.value) / 100))
              )
            }
            className="h-1.5 flex-1 accent-primary"
          />
          <span className="w-10 text-right font-mono text-caption font-medium text-ink tabular-nums">
            {Math.round(opacity * 100)}%
          </span>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        {visibleCatalog.map((entry) => (
          <button
            key={entry.typeId}
            type="button"
            data-testid={`furniture-catalog-add-${entry.typeId}`}
            onClick={() => handleAddItem(entry)}
            className="flex flex-col items-start rounded-control border border-border-base bg-surface p-2 text-left transition-colors hover:border-primary hover:bg-primary-soft/50"
          >
            <span className="line-clamp-1 font-medium text-ink">
              + {entry.labelVi}
            </span>
            <span className="font-mono text-caption text-ink-muted">
              {entry.defaultWidthM.toFixed(1)}×{entry.defaultDepthM.toFixed(1)}m
            </span>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-1 rounded-control border border-border-base bg-page p-1.5">
        <button
          type="button"
          data-testid="furniture-undo-btn"
          disabled={!canUndo}
          onClick={onUndo}
          title={`${fp.furniture.undoButton} (Ctrl+Z)`}
          className="inline-flex h-8 items-center gap-1 rounded px-2 text-caption font-medium text-ink hover:bg-surface disabled:opacity-40"
        >
          <Undo2 className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
          <span>{fp.furniture.undoButton}</span>
        </button>

        <button
          type="button"
          data-testid="furniture-redo-btn"
          disabled={!canRedo}
          onClick={onRedo}
          title={`${fp.furniture.redoButton} (Ctrl+Y)`}
          className="inline-flex h-8 items-center gap-1 rounded px-2 text-caption font-medium text-ink hover:bg-surface disabled:opacity-40"
        >
          <Redo2 className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
          <span>{fp.furniture.redoButton}</span>
        </button>

        <span className="mx-0.5 h-4 w-px bg-border-base" aria-hidden="true" />

        <button
          type="button"
          data-testid="furniture-duplicate-btn"
          disabled={selectedItems.length === 0}
          onClick={() => handleDuplicateSelected(1)}
          title={`${fp.furniture.duplicateButton} (Ctrl+D)`}
          className="inline-flex h-8 items-center gap-1 rounded px-2 text-caption font-medium text-ink hover:bg-surface disabled:opacity-40"
        >
          <Copy className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
          <span>{fp.furniture.duplicateButton}</span>
        </button>

        <button
          type="button"
          data-testid="furniture-duplicate-row-btn"
          disabled={selectedItems.length === 0}
          onClick={() => handleDuplicateSelected(3)}
          className="inline-flex h-8 items-center gap-1 rounded px-2 text-caption font-medium text-primary hover:bg-primary-soft disabled:opacity-40"
        >
          <span>{fp.furniture.duplicateRowButton}</span>
        </button>

        <button
          type="button"
          data-testid="furniture-lock-btn"
          disabled={selectedItems.length === 0}
          onClick={handleToggleLockSelected}
          className="inline-flex h-8 items-center gap-1 rounded px-2 text-caption font-medium text-ink hover:bg-surface disabled:opacity-40"
        >
          {anySelectedLocked && !anySelectedUnlocked ? (
            <>
              <Unlock className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
              <span>{fp.furniture.unlockButton}</span>
            </>
          ) : (
            <>
              <Lock className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
              <span>{fp.furniture.lockButton}</span>
            </>
          )}
        </button>

        <button
          type="button"
          data-testid="furniture-delete-btn"
          disabled={!anySelectedUnlocked}
          onClick={handleDeleteSelected}
          className="inline-flex h-8 items-center gap-1 rounded px-2 text-caption font-medium text-status-danger hover:bg-status-danger-bg disabled:opacity-40"
        >
          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
          <span>{fp.furniture.deleteButton}</span>
        </button>
      </div>

      {selectedItems.length >= 2 && (
        <div
          data-testid="furniture-align-bar"
          className="space-y-1.5 rounded-control border border-border-base bg-primary-soft/50 p-2"
        >
          <p className="text-caption font-medium text-primary">
            {fp.furniture.alignTitle} ({selectedItems.length})
          </p>
          <div className="flex flex-wrap gap-1">
            {(
              [
                {
                  mode: 'left' as FurnitureAlignMode,
                  label: fp.furniture.alignActions.left,
                  icon: AlignStartVertical,
                },
                {
                  mode: 'centerX' as FurnitureAlignMode,
                  label: fp.furniture.alignActions.centerX,
                  icon: AlignCenterVertical,
                },
                {
                  mode: 'right' as FurnitureAlignMode,
                  label: fp.furniture.alignActions.right,
                  icon: AlignEndVertical,
                },
                {
                  mode: 'top' as FurnitureAlignMode,
                  label: fp.furniture.alignActions.top,
                  icon: AlignStartHorizontal,
                },
                {
                  mode: 'middleY' as FurnitureAlignMode,
                  label: fp.furniture.alignActions.middleY,
                  icon: AlignCenterHorizontal,
                },
                {
                  mode: 'bottom' as FurnitureAlignMode,
                  label: fp.furniture.alignActions.bottom,
                  icon: AlignEndHorizontal,
                },
              ] as const
            ).map(({ mode, label, icon: Icon }) => (
              <button
                key={mode}
                type="button"
                data-testid={`furniture-align-${mode}`}
                onClick={() => handleAlign(mode)}
                className="inline-flex h-7 items-center gap-1 rounded border border-border-base bg-surface px-2 text-caption font-medium text-ink hover:bg-page"
              >
                <Icon className="h-3.5 w-3.5 text-primary" strokeWidth={1.5} aria-hidden="true" />
                <span>{label}</span>
              </button>
            ))}

            {selectedItems.length >= 3 && (
              <>
                <button
                  type="button"
                  data-testid="furniture-align-distributeX"
                  onClick={() => handleAlign('distributeX')}
                  className="h-7 rounded border border-border-base bg-surface px-2 text-caption font-medium text-ink hover:bg-page"
                >
                  {fp.furniture.alignActions.distributeX}
                </button>
                <button
                  type="button"
                  data-testid="furniture-align-distributeY"
                  onClick={() => handleAlign('distributeY')}
                  className="h-7 rounded border border-border-base bg-surface px-2 text-caption font-medium text-ink hover:bg-page"
                >
                  {fp.furniture.alignActions.distributeY}
                </button>
              </>
            )}
          </div>
        </div>
      )}

      <div className="max-h-36 space-y-1 overflow-y-auto rounded-control border border-border-base bg-surface p-1.5">
        {items.length === 0 ? (
          <p className="py-2 text-center text-caption text-ink-muted">
            {fp.furniture.emptyRoom}
          </p>
        ) : (
          items.map((item) => {
            const entry = resolveFurnitureCatalogEntry(item.typeId, catalog);
            const isSelected = selectedSet.has(item.id);
            const isInvalid = validation.invalidIds.has(item.id);
            return (
              <div
                key={item.id}
                data-testid={`furniture-list-item-${item.id}`}
                onClick={(ev) => {
                  if (ev.shiftKey) {
                    if (isSelected) {
                      onSelectIds(selectedIds.filter((id) => id !== item.id));
                    } else {
                      onSelectIds([...selectedIds, item.id]);
                    }
                  } else {
                    onSelectIds([item.id]);
                  }
                }}
                className={`flex cursor-pointer items-center justify-between gap-2 rounded border px-2 py-1.5 transition-colors ${
                  isInvalid
                    ? 'border-status-danger-border bg-status-danger-bg text-status-danger'
                    : isSelected
                      ? 'border-primary bg-primary-soft text-primary'
                      : 'border-border-subtle bg-page text-ink hover:bg-border-subtle/40'
                }`}
              >
                <div className="flex min-w-0 items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={isSelected}
                    aria-label={item.label || entry.shortLabel}
                    onClick={(ev) => ev.stopPropagation()}
                    onChange={(ev) => {
                      if (ev.target.checked) {
                        onSelectIds([...selectedIds, item.id]);
                      } else {
                        onSelectIds(selectedIds.filter((id) => id !== item.id));
                      }
                    }}
                    className="h-3.5 w-3.5 rounded border-border-strong accent-primary"
                  />
                  <span className="truncate font-medium">
                    {item.label || entry.shortLabel}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-1.5 font-mono text-caption text-ink-muted">
                  <span>
                    {item.widthM.toFixed(1)}×{item.depthM.toFixed(1)}m
                  </span>
                  <span>{Math.round(item.rotationDeg)}°</span>
                  {item.locked && (
                    <Lock
                      className="h-3.5 w-3.5 text-status-warn"
                      strokeWidth={1.5}
                    />
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {singleItem && singleMeters && (
        <div
          data-testid="furniture-item-inspector"
          className="space-y-2 rounded-control border border-border-base bg-page p-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-caption font-semibold text-ink">
              {fp.furniture.itemInspectorTitle}
            </span>
            <span className="font-mono text-caption text-ink-muted">
              {singleItem.typeId}
            </span>
          </div>

          {singleItem.locked && (
            <p
              data-testid="furniture-locked-hint"
              className="rounded border border-status-warn-border bg-status-warn-bg px-2 py-1 text-caption text-status-warn"
            >
              {fp.furniture.lockedHint}
            </p>
          )}

          <div className="grid grid-cols-2 gap-2">
            <label className="col-span-2 block">
              <span className="text-caption font-medium text-ink-muted">
                {fp.furniture.labelField}
              </span>
              <input
                type="text"
                disabled={singleItem.locked}
                data-testid="furniture-input-label"
                value={singleItem.label ?? ''}
                onChange={(e) =>
                  updateSingleItem(singleItem.id, (prev) => ({
                    ...prev,
                    label: e.target.value,
                  }))
                }
                className="mt-1 h-8 w-full rounded-control border border-border-strong bg-surface px-2.5 text-caption text-ink disabled:bg-page"
              />
            </label>

            <label className="block">
              <span className="text-caption font-medium text-ink-muted">
                {fp.furniture.xMetersField}
              </span>
              <input
                type="number"
                step={snapEnabled ? gridStepM : 0.1}
                disabled={singleItem.locked}
                data-testid="furniture-input-xm"
                value={
                  numericDrafts.xm !== undefined
                    ? numericDrafts.xm
                    : String(Number(singleMeters.x.toFixed(2)))
                }
                onChange={(e) => {
                  const raw = e.target.value;
                  if (isIntermediateNumericInput(raw)) {
                    setNumericDrafts((prev) => ({ ...prev, xm: raw }));
                    return;
                  }
                  const val = Number(raw);
                  if (!Number.isFinite(val)) {
                    setNumericDrafts((prev) => ({ ...prev, xm: raw }));
                    return;
                  }
                  clearNumericDraft('xm');
                  const nextM = snapEnabled
                    ? snapToGridMeters(val, gridStepM)
                    : val;
                  const norm = metersToNormalizedPoint({
                    x: nextM,
                    y: singleMeters.y,
                  });
                  updateSingleItem(singleItem.id, (prev) => ({
                    ...prev,
                    x: Number(norm.x.toFixed(4)),
                  }));
                }}
                onBlur={() => clearNumericDraft('xm')}
                className="mt-1 h-8 w-full rounded-control border border-border-strong bg-surface px-2.5 font-mono text-caption text-ink disabled:bg-page"
              />
            </label>

            <label className="block">
              <span className="text-caption font-medium text-ink-muted">
                {fp.furniture.yMetersField}
              </span>
              <input
                type="number"
                step={snapEnabled ? gridStepM : 0.1}
                disabled={singleItem.locked}
                data-testid="furniture-input-ym"
                value={
                  numericDrafts.ym !== undefined
                    ? numericDrafts.ym
                    : String(Number(singleMeters.y.toFixed(2)))
                }
                onChange={(e) => {
                  const raw = e.target.value;
                  if (isIntermediateNumericInput(raw)) {
                    setNumericDrafts((prev) => ({ ...prev, ym: raw }));
                    return;
                  }
                  const val = Number(raw);
                  if (!Number.isFinite(val)) {
                    setNumericDrafts((prev) => ({ ...prev, ym: raw }));
                    return;
                  }
                  clearNumericDraft('ym');
                  const nextM = snapEnabled
                    ? snapToGridMeters(val, gridStepM)
                    : val;
                  const norm = metersToNormalizedPoint({
                    x: singleMeters.x,
                    y: nextM,
                  });
                  updateSingleItem(singleItem.id, (prev) => ({
                    ...prev,
                    y: Number(norm.y.toFixed(4)),
                  }));
                }}
                onBlur={() => clearNumericDraft('ym')}
                className="mt-1 h-8 w-full rounded-control border border-border-strong bg-surface px-2.5 font-mono text-caption text-ink disabled:bg-page"
              />
            </label>

            <label className="block">
              <span className="text-caption font-medium text-ink-muted">
                {fp.furniture.widthField}
              </span>
              <input
                type="number"
                step={0.1}
                disabled={singleItem.locked}
                data-testid="furniture-input-width"
                value={
                  numericDrafts.width !== undefined
                    ? numericDrafts.width
                    : String(singleItem.widthM)
                }
                onChange={(e) => {
                  const raw = e.target.value;
                  if (isIntermediateNumericInput(raw) || raw.trim() === '0') {
                    setNumericDrafts((prev) => ({ ...prev, width: raw }));
                    return;
                  }
                  const rawW = Number(raw);
                  if (!Number.isFinite(rawW)) {
                    setNumericDrafts((prev) => ({ ...prev, width: raw }));
                    return;
                  }
                  clearNumericDraft('width');
                  const clamped = clampFurnitureDimensions(
                    rawW,
                    singleItem.depthM,
                    singleItem.typeId,
                    catalog
                  );
                  updateSingleItem(singleItem.id, (prev) => ({
                    ...prev,
                    widthM: clamped.widthM,
                  }));
                }}
                onBlur={() => clearNumericDraft('width')}
                className="mt-1 h-8 w-full rounded-control border border-border-strong bg-surface px-2.5 font-mono text-caption text-ink disabled:bg-page"
              />
            </label>

            <label className="block">
              <span className="text-caption font-medium text-ink-muted">
                {fp.furniture.depthField}
              </span>
              <input
                type="number"
                step={0.1}
                disabled={singleItem.locked}
                data-testid="furniture-input-depth"
                value={
                  numericDrafts.depth !== undefined
                    ? numericDrafts.depth
                    : String(singleItem.depthM)
                }
                onChange={(e) => {
                  const raw = e.target.value;
                  if (isIntermediateNumericInput(raw) || raw.trim() === '0') {
                    setNumericDrafts((prev) => ({ ...prev, depth: raw }));
                    return;
                  }
                  const rawD = Number(raw);
                  if (!Number.isFinite(rawD)) {
                    setNumericDrafts((prev) => ({ ...prev, depth: raw }));
                    return;
                  }
                  clearNumericDraft('depth');
                  const clamped = clampFurnitureDimensions(
                    singleItem.widthM,
                    rawD,
                    singleItem.typeId,
                    catalog
                  );
                  updateSingleItem(singleItem.id, (prev) => ({
                    ...prev,
                    depthM: clamped.depthM,
                  }));
                }}
                onBlur={() => clearNumericDraft('depth')}
                className="mt-1 h-8 w-full rounded-control border border-border-strong bg-surface px-2.5 font-mono text-caption text-ink disabled:bg-page"
              />
            </label>

            <div className="col-span-2 flex items-end gap-1.5">
              <label className="block flex-1">
                <span className="text-caption font-medium text-ink-muted">
                  {fp.furniture.rotationField}
                </span>
                <input
                  type="number"
                  step={15}
                  disabled={singleItem.locked}
                  data-testid="furniture-input-rotation"
                  value={
                    numericDrafts.rotation !== undefined
                      ? numericDrafts.rotation
                      : String(singleItem.rotationDeg)
                  }
                  onChange={(e) => {
                    const raw = e.target.value;
                    if (isIntermediateNumericInput(raw)) {
                      setNumericDrafts((prev) => ({ ...prev, rotation: raw }));
                      return;
                    }
                    const rawDeg = Number(raw);
                    if (!Number.isFinite(rawDeg)) {
                      setNumericDrafts((prev) => ({ ...prev, rotation: raw }));
                      return;
                    }
                    clearNumericDraft('rotation');
                    const normalizedDeg = ((rawDeg % 360) + 360) % 360;
                    updateSingleItem(singleItem.id, (prev) => ({
                      ...prev,
                      rotationDeg: normalizedDeg,
                    }));
                  }}
                  onBlur={() => clearNumericDraft('rotation')}
                  className="mt-1 h-8 w-full rounded-control border border-border-strong bg-surface px-2.5 font-mono text-caption text-ink disabled:bg-page"
                />
              </label>

              <button
                type="button"
                disabled={singleItem.locked}
                data-testid="furniture-rotate-45-btn"
                onClick={() =>
                  updateSingleItem(singleItem.id, (prev) => ({
                    ...prev,
                    rotationDeg: (prev.rotationDeg + 45) % 360,
                  }))
                }
                className="inline-flex h-8 items-center gap-1 rounded-control border border-border-base bg-surface px-2 text-caption font-medium text-ink hover:bg-page disabled:opacity-40"
              >
                <RotateCw className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                <span>+45°</span>
              </button>

              <button
                type="button"
                disabled={singleItem.locked}
                data-testid="furniture-rotate-90-btn"
                onClick={() =>
                  updateSingleItem(singleItem.id, (prev) => ({
                    ...prev,
                    rotationDeg: (prev.rotationDeg + 90) % 360,
                  }))
                }
                className="inline-flex h-8 items-center gap-1 rounded-control border border-border-base bg-surface px-2 text-caption font-medium text-ink hover:bg-page disabled:opacity-40"
              >
                <span>+90°</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {!validation.valid && (
        <div
          role="alert"
          data-testid="furniture-validation-errors"
          className="rounded-control border border-status-danger-border bg-status-danger-bg px-2.5 py-2 text-caption text-status-danger"
        >
          {validation.outOfBoundsIds.size > 0 && (
            <p className="font-medium">
              • {fp.furniture.outOfBoundsError} ({validation.outOfBoundsIds.size}{' '}
              {fp.furniture.itemsUnit})
            </p>
          )}
          {(validation.columnConflictIds?.size ?? 0) > 0 && (
            <p className="font-medium">
              • {fp.furniture.columnOverlapError} (
              {validation.columnConflictIds.size} {fp.furniture.itemsUnit})
            </p>
          )}
          {validation.overlappingPairs.length > 0 && (
            <p className="font-medium">
              • {fp.furniture.overlapError} ({validation.overlappingPairs.length}{' '}
              {fp.furniture.pairsUnit})
            </p>
          )}
        </div>
      )}

      <div className="space-y-2 border-t border-border-subtle pt-2">
        <label className="block">
          <span className="text-caption font-medium text-ink-muted">
            {fp.furniture.changeNoteLabel}
          </span>
          <input
            type="text"
            maxLength={200}
            value={changeNote}
            onChange={(e) => setChangeNote(e.target.value)}
            placeholder={fp.furniture.changeNotePlaceholder}
            className="mt-1 h-8 w-full rounded-control border border-border-strong bg-surface px-2.5 text-caption text-ink"
          />
        </label>

        <button
          type="button"
          data-testid="furniture-save-btn"
          disabled={!validation.valid || isSaving || isReadOnlyPreset || hasConflict}
          onClick={() => onSave(changeNote.trim() || undefined)}
          className="flex h-9 w-full items-center justify-center gap-1.5 rounded-control bg-primary px-3 text-caption font-medium text-surface transition-colors hover:bg-primary/90 disabled:opacity-45"
        >
          <Save className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
          <span>
            {isSaving ? fp.furniture.savingButton : fp.furniture.saveButton}
          </span>
        </button>
      </div>

      <details className="rounded-control border border-border-base bg-page px-2.5 py-2">
        <summary className="flex cursor-pointer list-none items-center justify-between text-caption font-medium text-ink">
          <span className="inline-flex items-center gap-1.5">
            <History className="h-4 w-4 text-ink-muted" strokeWidth={1.5} aria-hidden="true" />
            <span>{fp.furniture.auditTitle}</span>
          </span>
          <span className="font-mono text-caption text-ink-muted">
            {auditHistory.length}
          </span>
        </summary>
        <div
          data-testid="furniture-audit-history"
          className="mt-2 max-h-28 space-y-1.5 overflow-y-auto border-t border-border-subtle pt-1.5 text-caption"
        >
          {auditHistory.length === 0 ? (
            <p className="text-ink-muted">{fp.furniture.auditEmpty}</p>
          ) : (
            auditHistory.map((entry, idx) => (
              <div
                key={`${entry.version}-${entry.timestamp}-${idx}`}
                className="rounded border border-border-subtle bg-surface px-2 py-1"
              >
                <div className="flex items-center justify-between gap-2 font-medium text-ink">
                  <span>{entry.username}</span>
                  <span className="font-mono text-caption text-primary">
                    v{entry.version}
                  </span>
                </div>
                <p className="text-ink-muted">{entry.actionSummary}</p>
                <p className="text-caption text-ink-subtle">
                  {entry.timestamp ? formatVietnamDateTime(entry.timestamp) : ''}
                </p>
              </div>
            ))
          )}
        </div>
      </details>
    </div>
  );
}
