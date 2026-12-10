'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Plus } from 'lucide-react';
import {
  Button,
  ButtonLink,
  CollapsibleSection,
  EmptyState,
  ErrorBanner,
  ForbiddenState,
  FormField,
  Input,
  ModalDialog,
  PageHeader,
  PaginationBar,
  RowActionMenu,
  Select,
  Skeleton,
  StatusIndicator,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
  TableScroll,
  TableSurface,
  Textarea,
  useToast,
} from '@/components/ui/primitives';
import { resolveRoomThresholds } from '@/config/thresholds';
import { useAuthStore } from '@/features/auth/store';
import {
  useAllRoomsQuery,
  useCreateRoomMutation,
  useDeleteRoomMutation,
  useRoomsQuery,
  useUpdateRoomMutation,
  useUpdateRoomThresholdsMutation,
} from '@/features/rooms/queries';
import { useI18n } from '@/i18n';
import { formatNumber, MISSING_METRIC_PLACEHOLDER } from '@/lib/format/metrics';
import { parseRoomDisplay, resolveDynamicFloors } from '@/lib/format/roomDisplay';
import { ApiError, getFriendlyErrorMessage } from '@/lib/http/error-mapper';
import type { RoomResponse, RoomType } from '@/types/api';

interface RoomFormState {
  code: string;
  name: string;
  floor: string;
  capacity: string;
  targetComfortScore: string;
  type: RoomType;
  description: string;
  noiseAvgMax: string;
  noisePeakMax: string;
  noisePeakImmediate: string;
  tempMin: string;
  tempMax: string;
  humidityMin: string;
  humidityMax: string;
  pm25Max: string;
}

function parseThresholdNumber(raw: string, fallback: number): number {
  const trimmed = raw.trim();
  if (trimmed === '') return fallback;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function getDefaultThresholdsForType(type: RoomType): Pick<
  RoomFormState,
  | 'noiseAvgMax'
  | 'noisePeakMax'
  | 'noisePeakImmediate'
  | 'tempMin'
  | 'tempMax'
  | 'humidityMin'
  | 'humidityMax'
  | 'pm25Max'
> {
  const th = resolveRoomThresholds(type);
  return {
    noiseAvgMax: String(th.noiseAvgMax),
    noisePeakMax: String(th.noisePeakMax),
    noisePeakImmediate: String(th.noisePeakImmediate),
    tempMin: String(th.tempMin),
    tempMax: String(th.tempMax),
    humidityMin: String(th.humidityMin),
    humidityMax: String(th.humidityMax),
    pm25Max: String(th.pm25Max),
  };
}

const DEFAULT_FORM: RoomFormState = {
  code: '',
  name: '',
  floor: '1',
  capacity: '80',
  targetComfortScore: '80',
  type: 'STUDY_ROOM',
  description: '',
  ...getDefaultThresholdsForType('STUDY_ROOM'),
};

export default function AdminRoomsPage() {
  const router = useRouter();
  const capabilities = useAuthStore((s) => s.capabilities);
  const { locale, t } = useI18n();
  const { pushToast } = useToast();

  const [page, setPage] = useState(0);
  const [selectedFloor, setSelectedFloor] = useState<number | undefined>(
    undefined
  );

  const allRoomsForFloorsQuery = useAllRoomsQuery(
    {},
    capabilities.canManageRooms
  );

  const roomsQuery = useRoomsQuery(
    {
      page,
      size: 10,
      floor: selectedFloor,
    },
    capabilities.canManageRooms
  );

  const createMutation = useCreateRoomMutation();
  const updateMutation = useUpdateRoomMutation();
  const updateThresholdsMutation = useUpdateRoomThresholdsMutation();
  const deleteMutation = useDeleteRoomMutation();

  const [formOpen, setFormOpen] = useState(false);
  const [editingRoom, setEditingRoom] = useState<RoomResponse | null>(null);
  const [form, setForm] = useState<RoomFormState>(DEFAULT_FORM);
  const [thresholdsCustomized, setThresholdsCustomized] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [deletingRoom, setDeletingRoom] = useState<RoomResponse | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const availableFloors = useMemo(() => {
    const source =
      allRoomsForFloorsQuery.data?.content ?? roomsQuery.data?.content ?? [];
    const floors = resolveDynamicFloors(source);
    if (selectedFloor !== undefined && !floors.includes(selectedFloor)) {
      return [...floors, selectedFloor].sort((a, b) => a - b);
    }
    return floors;
  }, [allRoomsForFloorsQuery.data, roomsQuery.data, selectedFloor]);

  useEffect(() => {
    const serverTotalPages = roomsQuery.data?.totalPages;
    if (
      typeof serverTotalPages === 'number' &&
      serverTotalPages > 0 &&
      page >= serverTotalPages
    ) {
      setPage(serverTotalPages - 1);
    }
  }, [roomsQuery.data?.totalPages, page]);

  const openCreateModal = () => {
    setEditingRoom(null);
    setForm({
      ...DEFAULT_FORM,
      floor: String(selectedFloor ?? availableFloors[0] ?? 1),
    });
    setThresholdsCustomized(false);
    setFormError(null);
    setFormOpen(true);
  };

  const openEditModal = (room: RoomResponse) => {
    setEditingRoom(room);
    const rType = room.type ?? 'STUDY_ROOM';
    const th = room.thresholds;
    const defaults = getDefaultThresholdsForType(rType);
    setForm({
      code: room.code,
      name: room.name,
      floor: String(room.floor),
      capacity: room.capacity !== undefined ? String(room.capacity) : '',
      targetComfortScore:
        room.targetComfortScore !== undefined
          ? String(room.targetComfortScore)
          : '80',
      type: rType,
      description: room.description ?? '',
      noiseAvgMax: String(th?.noiseAvgMax ?? defaults.noiseAvgMax),
      noisePeakMax: String(th?.noisePeakMax ?? defaults.noisePeakMax),
      noisePeakImmediate: String(
        th?.noisePeakImmediate ?? defaults.noisePeakImmediate
      ),
      tempMin: String(th?.tempMin ?? defaults.tempMin),
      tempMax: String(th?.tempMax ?? defaults.tempMax),
      humidityMin: String(th?.humidityMin ?? defaults.humidityMin),
      humidityMax: String(th?.humidityMax ?? defaults.humidityMax),
      pm25Max: String(th?.pm25Max ?? defaults.pm25Max),
    });
    setThresholdsCustomized(true);
    setFormError(null);
    setFormOpen(true);
  };

  const submitRoomForm = async (redirectToPolygon = false) => {
    setFormError(null);

    const trimmedCode = form.code.trim().toUpperCase();
    const trimmedName = form.name.trim();

    if (!editingRoom && !trimmedCode) {
      setFormError(t.errors[5003]);
      return;
    }
    if (!trimmedName) {
      setFormError(t.errors[5004]);
      return;
    }
    const parsedFloor =
      form.floor.trim() !== '' ? Number(form.floor) : Number.NaN;
    if (!Number.isInteger(parsedFloor) || parsedFloor < 0 || parsedFloor > 20) {
      setFormError(t.errors[9002]);
      return;
    }

    const parsedCapacity =
      form.capacity.trim() !== '' ? Number(form.capacity) : undefined;
    if (
      parsedCapacity !== undefined &&
      (!Number.isInteger(parsedCapacity) || parsedCapacity < 0)
    ) {
      setFormError(t.errors[9002]);
      return;
    }

    const parsedTarget =
      form.targetComfortScore.trim() !== ''
        ? Number(form.targetComfortScore)
        : undefined;
    if (
      parsedTarget !== undefined &&
      (!Number.isFinite(parsedTarget) || parsedTarget < 0 || parsedTarget > 100)
    ) {
      setFormError(t.errors[9002]);
      return;
    }

    const defaults = getDefaultThresholdsForType(form.type);
    const noiseAvg = parseThresholdNumber(
      form.noiseAvgMax,
      Number(defaults.noiseAvgMax)
    );
    const noisePeak = parseThresholdNumber(
      form.noisePeakMax,
      Number(defaults.noisePeakMax)
    );
    const noiseImmediate = parseThresholdNumber(
      form.noisePeakImmediate,
      Number(defaults.noisePeakImmediate)
    );
    const tempMin = parseThresholdNumber(form.tempMin, Number(defaults.tempMin));
    const tempMax = parseThresholdNumber(form.tempMax, Number(defaults.tempMax));
    const pm25Max = parseThresholdNumber(form.pm25Max, Number(defaults.pm25Max));
    const humMin =
      form.type === 'BOOK_STORAGE'
        ? parseThresholdNumber(form.humidityMin, Number(defaults.humidityMin))
        : editingRoom?.thresholds?.humidityMin ?? null;
    const humMax =
      form.type === 'BOOK_STORAGE'
        ? parseThresholdNumber(form.humidityMax, Number(defaults.humidityMax))
        : editingRoom?.thresholds?.humidityMax ?? null;

    if (
      (editingRoom && capabilities.canManageAlertConfig) ||
      (!editingRoom && thresholdsCustomized)
    ) {
      if (noiseAvg >= noisePeak || noisePeak > noiseImmediate) {
        setFormError(t.rooms.form.invalidNoiseThresholds);
        return;
      }
      if (tempMin >= tempMax) {
        setFormError(t.rooms.form.invalidTempThresholds);
        return;
      }
      if (
        form.type === 'BOOK_STORAGE' &&
        humMin !== null &&
        humMax !== null &&
        humMin >= humMax
      ) {
        setFormError(t.rooms.form.invalidHumidityThresholds);
        return;
      }
    }

    const thresholdPayload = {
      noiseAvgMax: noiseAvg,
      noisePeakMax: noisePeak,
      noisePeakImmediate: noiseImmediate,
      tempMin,
      tempMax,
      humidityMin: humMin,
      humidityMax: humMax,
      pm25Max,
    };

    try {
      if (editingRoom) {
        const shouldClearCapacity =
          form.capacity.trim() === '' &&
          editingRoom.capacity !== undefined &&
          editingRoom.capacity !== null;
        await updateMutation.mutateAsync({
          id: editingRoom.id,
          body: {
            name: trimmedName,
            floor: parsedFloor,
            capacity: parsedCapacity,
            clearCapacity: shouldClearCapacity ? true : undefined,
            targetComfortScore: parsedTarget,
            type: form.type,
            description: form.description.trim(),
          },
        });
        if (capabilities.canManageAlertConfig) {
          try {
            await updateThresholdsMutation.mutateAsync({
              id: editingRoom.id,
              body: thresholdPayload,
            });
          } catch (thErr) {
            const thMsg =
              thErr instanceof ApiError
                ? getFriendlyErrorMessage(thErr.code, thErr.httpStatus, locale)
                : t.errors[9999];
            setFormError(`${t.rooms.form.roomSavedThresholdsFailed} ${thMsg}`);
            return;
          }
        }
        pushToast({
          title: t.rooms.updatedToast,
          message: editingRoom.code,
          variant: 'success',
        });
        setFormOpen(false);
      } else {
        const created = await createMutation.mutateAsync({
          code: trimmedCode,
          name: trimmedName,
          floor: parsedFloor,
          capacity: parsedCapacity,
          targetComfortScore: parsedTarget,
          type: form.type,
          description: form.description.trim() || undefined,
          ...(thresholdsCustomized ? { thresholds: thresholdPayload } : {}),
        });
        pushToast({
          title: t.rooms.createdToast,
          message: trimmedCode,
          variant: 'success',
        });
        setFormOpen(false);
        if (redirectToPolygon && created?.id) {
          router.push(`/admin/rooms/${encodeURIComponent(created.id)}/polygon`);
        }
      }
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? getFriendlyErrorMessage(err.code, err.httpStatus, locale)
          : t.errors[9999];
      setFormError(msg);
    }
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitRoomForm(false);
  };

  const handleConfirmDelete = async () => {
    if (!deletingRoom) return;
    setDeleteError(null);
    try {
      await deleteMutation.mutateAsync(deletingRoom.id);
      pushToast({
        title: t.rooms.deletedToast,
        message: deletingRoom.code,
        variant: 'info',
      });
      setDeletingRoom(null);
    } catch (err) {
      if (err instanceof ApiError && err.code === 5006) {
        setDeleteError(t.errors[5006]);
      } else {
        setDeleteError(err instanceof ApiError ? err.message : t.errors[9999]);
      }
    }
  };

  const rooms = roomsQuery.data?.content ?? [];
  const totalPages = roomsQuery.data?.totalPages ?? 1;
  const totalElements = roomsQuery.data?.totalElements ?? 0;

  if (!capabilities.canManageRooms) {
    return (
      <div className="page">
        <ForbiddenState />
      </div>
    );
  }

  return (
    <div className="page">

      <PageHeader
        title={t.rooms.title}
        actions={
          <>
            <ButtonLink href="/floorplan" variant="secondary" size="md">
              {t.rooms.floorplanButton}
            </ButtonLink>
            <Button variant="primary" size="md" onClick={openCreateModal}>
              <Plus size={16} strokeWidth={1.5} aria-hidden="true" />
              <span>{t.rooms.addRoom}</span>
            </Button>
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-3">
        <span className="text-caption font-medium text-ink-muted">
          {t.rooms.floorFilterLabel}
        </span>
        <div
          className="flex flex-wrap items-center gap-2"
          role="group"
          aria-label={t.rooms.floorFilterLabel}
        >
          <button
            type="button"
            onClick={() => {
              setSelectedFloor(undefined);
              setPage(0);
            }}
            aria-pressed={selectedFloor === undefined}
            className={`h-9 whitespace-nowrap rounded-control border px-3 text-body font-medium transition-colors ${
              selectedFloor === undefined
                ? 'border-primary bg-primary-soft text-primary'
                : 'border-border-input bg-surface text-ink-muted hover:bg-page hover:text-ink'
            }`}
          >
            {t.rooms.allFloors}
          </button>
          {availableFloors.map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => {
                setSelectedFloor(f);
                setPage(0);
              }}
              aria-pressed={selectedFloor === f}
              className={`h-9 whitespace-nowrap rounded-control border px-3 text-body font-medium transition-colors ${
                selectedFloor === f
                  ? 'border-primary bg-primary-soft text-primary'
                  : 'border-border-input bg-surface text-ink-muted hover:bg-page hover:text-ink'
              }`}
            >
              {t.common.floor(f)}
            </button>
          ))}
        </div>
      </div>

      {roomsQuery.isLoading ? (
        <div className="space-y-3 rounded-surface border border-border-base bg-surface p-4">
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : roomsQuery.isError ? (
        <ErrorBanner
          message={
            roomsQuery.error instanceof ApiError
              ? roomsQuery.error.message
              : t.errors[9999]
          }
          onRetry={() => void roomsQuery.refetch()}
        />
      ) : rooms.length === 0 ? (
        <EmptyState
          title={t.rooms.emptyTitle}
          description={t.rooms.emptyDesc}
          actionLabel={t.rooms.addRoom}
          onAction={openCreateModal}
        />
      ) : (
        <TableSurface>
          <TableScroll>
            <Table>
              <TableHead>
                <TableRow>
                  <TableHeaderCell>{t.rooms.columns.room}</TableHeaderCell>
                  <TableHeaderCell>{t.rooms.columns.floor}</TableHeaderCell>
                  <TableHeaderCell>{t.rooms.columns.type}</TableHeaderCell>
                  <TableHeaderCell align="right">
                    {t.rooms.columns.area}
                  </TableHeaderCell>
                  <TableHeaderCell align="right">
                    {t.rooms.columns.capacity}
                  </TableHeaderCell>
                  <TableHeaderCell align="right">
                    {t.rooms.columns.targetScore}
                  </TableHeaderCell>
                  <TableHeaderCell>{t.rooms.columns.floorplan}</TableHeaderCell>
                  <TableHeaderCell align="right">
                    {t.rooms.columns.actions}
                  </TableHeaderCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {rooms.map((room) => {
                  const parsed = parseRoomDisplay(room);
                  const vertexCount = room.boundaryPolygon?.length ?? 0;
                  const hasValidPolygon = vertexCount >= 3;

                  return (
                    <TableRow key={room.id}>
                      <TableCell className="max-w-[260px]">
                        <Link
                          href={`/rooms/${room.id}`}
                          title={parsed.fullName}
                          className="block truncate font-medium text-ink hover:text-primary"
                        >
                          {parsed.shortName}
                        </Link>
                        <span className="block truncate font-mono text-caption text-ink-muted">
                          {parsed.code}
                        </span>
                      </TableCell>

                      <TableCell nowrap>{t.common.floor(room.floor)}</TableCell>

                      <TableCell nowrap>
                        <span className="text-ink-muted">
                          {room.type
                            ? t.rooms.types[room.type] ?? room.type
                            : MISSING_METRIC_PLACEHOLDER}
                        </span>
                      </TableCell>

                      <TableCell align="right" numeric nowrap>
                        {parsed.areaM2 !== null
                          ? formatNumber(parsed.areaM2, 1, undefined, locale)
                          : MISSING_METRIC_PLACEHOLDER}
                      </TableCell>

                      <TableCell align="right" numeric nowrap>
                        {room.capacity !== undefined
                          ? `${room.capacity} ${t.common.seatsUnit}`
                          : MISSING_METRIC_PLACEHOLDER}
                      </TableCell>

                      <TableCell align="right" numeric nowrap>
                        {room.targetComfortScore !== undefined
                          ? room.targetComfortScore
                          : MISSING_METRIC_PLACEHOLDER}
                      </TableCell>

                      <TableCell nowrap>
                        <StatusIndicator
                          tone={hasValidPolygon ? 'ok' : 'warn'}
                          label={
                            hasValidPolygon
                              ? t.rooms.polygonReady(vertexCount)
                              : t.rooms.polygonMissing
                          }
                        />
                      </TableCell>

                      <TableCell align="right" nowrap>
                        <div className="inline-flex items-center justify-end gap-2">
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => openEditModal(room)}
                          >
                            {t.common.edit}
                          </Button>
                          <RowActionMenu
                            testId={`rooms-menu-${room.id}`}
                            items={[
                              {
                                key: 'polygon',
                                label: hasValidPolygon
                                  ? t.rooms.editFloorplan
                                  : t.rooms.drawFloorplan,
                                href: `/admin/rooms/${room.id}/polygon`,
                              },
                              {
                                key: 'details',
                                label: t.common.details,
                                href: `/rooms/${room.id}`,
                              },
                              ...(capabilities.canDeleteRoom
                                ? [
                                    {
                                      key: 'delete',
                                      label: t.common.delete,
                                      danger: true,
                                      onClick: () => {
                                        setDeleteError(null);
                                        setDeletingRoom(room);
                                      },
                                    },
                                  ]
                                : []),
                            ]}
                          />
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableScroll>

          <PaginationBar
            page={page}
            totalPages={totalPages}
            totalElements={totalElements}
            onPageChange={setPage}
          />
        </TableSurface>
      )}

      <ModalDialog
        open={formOpen}
        size="lg"
        title={
          editingRoom
            ? t.rooms.editTitle(editingRoom.code)
            : t.rooms.createTitle
        }
        onClose={() => setFormOpen(false)}
      >
        <form onSubmit={(e) => void handleFormSubmit(e)} className="space-y-4">
          {formError && <ErrorBanner message={formError} />}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label={t.rooms.form.code} htmlFor="room-code" required>
              <Input
                id="room-code"
                type="text"
                required
                disabled={Boolean(editingRoom)}
                value={form.code}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, code: e.target.value }))
                }
                placeholder="TQB-301"
                className="font-mono"
              />
            </FormField>

            <FormField
              label={t.rooms.form.floor}
              htmlFor="room-floor"
              required
            >
              <Input
                id="room-floor"
                type="number"
                step={1}
                min={0}
                max={20}
                required
                value={form.floor}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    floor: e.target.value,
                  }))
                }
                className="tabular-nums"
              />
            </FormField>

            <div className="sm:col-span-2">
              <FormField
                label={t.rooms.form.name}
                htmlFor="room-name"
                required
              >
                <Input
                  id="room-name"
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, name: e.target.value }))
                  }
                />
              </FormField>
            </div>

            <div className="sm:col-span-2">
              <FormField label={t.rooms.form.type} htmlFor="room-type">
                <Select
                  id="room-type"
                  value={form.type}
                  onChange={(e) => {
                    const nextType = e.target.value as RoomType;
                    setForm((prev) => ({
                      ...prev,
                      type: nextType,
                      ...(!editingRoom && !thresholdsCustomized
                        ? getDefaultThresholdsForType(nextType)
                        : {}),
                    }));
                  }}
                >
                  <option value="STUDY_ROOM">{t.rooms.types.STUDY_ROOM}</option>
                  <option value="BOOK_STORAGE">
                    {t.rooms.types.BOOK_STORAGE}
                  </option>
                  <option value="CIRCULATION_HALL">
                    {t.rooms.types.CIRCULATION_HALL}
                  </option>
                </Select>
              </FormField>
            </div>

            <FormField label={t.rooms.form.capacity} htmlFor="room-capacity">
              <Input
                id="room-capacity"
                type="number"
                step={1}
                min={0}
                value={form.capacity}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, capacity: e.target.value }))
                }
                className="tabular-nums"
              />
            </FormField>

            <FormField
              label={t.rooms.form.targetScore}
              htmlFor="room-target-score"
              hint={t.rooms.form.targetScoreHint}
            >
              <Input
                id="room-target-score"
                type="number"
                step="any"
                min={0}
                max={100}
                value={form.targetComfortScore}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    targetComfortScore: e.target.value,
                  }))
                }
                className="tabular-nums"
              />
            </FormField>

            <div className="sm:col-span-2">
              <FormField
                label={t.rooms.form.description}
                htmlFor="room-description"
              >
                <Textarea
                  id="room-description"
                  rows={2}
                  value={form.description}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      description: e.target.value,
                    }))
                  }
                />
              </FormField>
            </div>

            {(() => {
              const thresholdsReadOnly =
                Boolean(editingRoom) && !capabilities.canManageAlertConfig;
              const thresholdFields = (
                <div className="space-y-4">
                  {thresholdsReadOnly && (
                    <p className="rounded-control border border-status-warn/30 bg-status-warn-bg px-3 py-2 text-caption text-status-warn">
                      {t.rooms.form.thresholdsReadOnlyNote}
                    </p>
                  )}
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <FormField
                      label={t.rooms.form.noiseAvgMax}
                      htmlFor="th-noise-avg"
                    >
                      <Input
                        id="th-noise-avg"
                        type="number"
                        step="any"
                        disabled={thresholdsReadOnly}
                        value={form.noiseAvgMax}
                        onChange={(e) => {
                          setThresholdsCustomized(true);
                          setForm((prev) => ({
                            ...prev,
                            noiseAvgMax: e.target.value,
                          }));
                        }}
                        className="tabular-nums"
                      />
                    </FormField>

                    <FormField
                      label={t.rooms.form.noisePeakMax}
                      htmlFor="th-noise-peak"
                    >
                      <Input
                        id="th-noise-peak"
                        type="number"
                        step="any"
                        disabled={thresholdsReadOnly}
                        value={form.noisePeakMax}
                        onChange={(e) => {
                          setThresholdsCustomized(true);
                          setForm((prev) => ({
                            ...prev,
                            noisePeakMax: e.target.value,
                          }));
                        }}
                        className="tabular-nums"
                      />
                    </FormField>

                    <FormField
                      label={t.rooms.form.noisePeakImmediate}
                      htmlFor="th-noise-peak-immediate"
                    >
                      <Input
                        id="th-noise-peak-immediate"
                        data-testid="th-noise-peak-immediate"
                        type="number"
                        step="any"
                        disabled={thresholdsReadOnly}
                        value={form.noisePeakImmediate}
                        onChange={(e) => {
                          setThresholdsCustomized(true);
                          setForm((prev) => ({
                            ...prev,
                            noisePeakImmediate: e.target.value,
                          }));
                        }}
                        className="tabular-nums"
                      />
                    </FormField>

                    <FormField
                      label={t.rooms.form.tempMin}
                      htmlFor="th-temp-min"
                    >
                      <Input
                        id="th-temp-min"
                        type="number"
                        step="any"
                        disabled={thresholdsReadOnly}
                        value={form.tempMin}
                        onChange={(e) => {
                          setThresholdsCustomized(true);
                          setForm((prev) => ({
                            ...prev,
                            tempMin: e.target.value,
                          }));
                        }}
                        className="tabular-nums"
                      />
                    </FormField>

                    <FormField
                      label={t.rooms.form.tempMax}
                      htmlFor="th-temp-max"
                    >
                      <Input
                        id="th-temp-max"
                        type="number"
                        step="any"
                        disabled={thresholdsReadOnly}
                        value={form.tempMax}
                        onChange={(e) => {
                          setThresholdsCustomized(true);
                          setForm((prev) => ({
                            ...prev,
                            tempMax: e.target.value,
                          }));
                        }}
                        className="tabular-nums"
                      />
                    </FormField>

                    <FormField
                      label={t.rooms.form.pm25Max}
                      htmlFor="th-pm25-max"
                    >
                      <Input
                        id="th-pm25-max"
                        type="number"
                        step="any"
                        disabled={thresholdsReadOnly}
                        value={form.pm25Max}
                        onChange={(e) => {
                          setThresholdsCustomized(true);
                          setForm((prev) => ({
                            ...prev,
                            pm25Max: e.target.value,
                          }));
                        }}
                        className="tabular-nums"
                      />
                    </FormField>
                  </div>

                  {form.type === 'BOOK_STORAGE' ? (
                    <div className="grid grid-cols-1 gap-4 border-t border-border-base pt-4 sm:grid-cols-2">
                      <FormField
                        label={t.rooms.form.humidityMin}
                        htmlFor="th-hum-min"
                      >
                        <Input
                          id="th-hum-min"
                          type="number"
                          step="any"
                          disabled={thresholdsReadOnly}
                          value={form.humidityMin}
                          onChange={(e) => {
                            setThresholdsCustomized(true);
                            setForm((prev) => ({
                              ...prev,
                              humidityMin: e.target.value,
                            }));
                          }}
                          className="tabular-nums"
                        />
                      </FormField>

                      <FormField
                        label={t.rooms.form.humidityMax}
                        htmlFor="th-hum-max"
                      >
                        <Input
                          id="th-hum-max"
                          type="number"
                          step="any"
                          disabled={thresholdsReadOnly}
                          value={form.humidityMax}
                          onChange={(e) => {
                            setThresholdsCustomized(true);
                            setForm((prev) => ({
                              ...prev,
                              humidityMax: e.target.value,
                            }));
                          }}
                          className="tabular-nums"
                        />
                      </FormField>
                    </div>
                  ) : (
                    <p
                      data-testid="th-humidity-study-room-note"
                      className="text-caption text-ink-muted"
                    >
                      {t.rooms.form.humidityStorageNote}
                    </p>
                  )}
                </div>
              );

              if (editingRoom) {
                return (
                  <div className="sm:col-span-2 space-y-4 rounded-surface border border-border-base bg-page p-4">
                    <p className="text-body font-medium text-ink">
                      {t.rooms.form.thresholdsTitle}
                    </p>
                    {thresholdFields}
                  </div>
                );
              }

              return (
                <CollapsibleSection
                  key={`create-thresholds-${String(formOpen)}`}
                  title={t.rooms.form.thresholdsTitle}
                  summary={
                    thresholdsCustomized
                      ? t.rooms.form.thresholdsCustomSummary
                      : t.rooms.form.thresholdsDefaultSummary
                  }
                  defaultOpen={false}
                  className="sm:col-span-2"
                >
                  {thresholdFields}
                </CollapsibleSection>
              );
            })()}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border-base pt-4">
            <Button
              type="button"
              variant="secondary"
              size="md"
              onClick={() => setFormOpen(false)}
            >
              {t.common.cancel}
            </Button>
            {!editingRoom && (
              <Button
                type="button"
                variant="secondary"
                size="md"
                disabled={createMutation.isPending}
                onClick={() => void submitRoomForm(true)}
              >
                {t.rooms.createAndDrawSubmit}
              </Button>
            )}
            <Button
              type="submit"
              variant="primary"
              size="md"
              disabled={
                createMutation.isPending ||
                updateMutation.isPending ||
                updateThresholdsMutation.isPending
              }
            >
              {createMutation.isPending ||
              updateMutation.isPending ||
              updateThresholdsMutation.isPending
                ? t.common.saving
                : editingRoom
                  ? t.common.save
                  : t.rooms.createSubmit}
            </Button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={Boolean(deletingRoom)}
        title={deletingRoom ? t.rooms.deleteTitle(deletingRoom.code) : ''}
        description={
          deletingRoom
            ? t.rooms.deleteConfirm(
                deletingRoom.code,
                parseRoomDisplay(deletingRoom).shortName
              )
            : undefined
        }
        onClose={() => {
          setDeletingRoom(null);
          setDeleteError(null);
        }}
      >
        <div className="space-y-4">
          <p className="text-body text-ink-muted">{t.rooms.deleteWarning}</p>

          {deleteError && (
            <div className="space-y-2">
              <ErrorBanner message={deleteError} />
              <Link
                href={`/admin/devices?roomId=${deletingRoom?.id ?? ''}`}
                className="inline-block text-caption font-medium text-primary hover:underline"
              >
                {t.rooms.viewDevicesLink}
              </Link>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-border-base pt-4">
            <Button
              variant="secondary"
              size="md"
              onClick={() => {
                setDeletingRoom(null);
                setDeleteError(null);
              }}
            >
              {t.common.cancel}
            </Button>
            <Button
              variant="dangerSolid"
              size="md"
              disabled={deleteMutation.isPending}
              onClick={() => void handleConfirmDelete()}
            >
              {deleteMutation.isPending
                ? t.common.deleting
                : t.common.confirmDelete}
            </Button>
          </div>
        </div>
      </ModalDialog>
    </div>
  );
}
