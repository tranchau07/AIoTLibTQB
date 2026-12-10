'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Button,
  EmptyState,
  ErrorBanner,
  ForbiddenState,
  FormField,
  Input,
  PageHeader,
  PaginationBar,
  Select,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
  TableScroll,
  TableSurface,
  useToast,
} from '@/components/ui/primitives';
import { useAuthStore } from '@/features/auth/store';
import { useAllDevicesQuery } from '@/features/devices/queries';
import { useAllRoomsQuery } from '@/features/rooms/queries';
import { getRawHistoryTruncationMeta } from '@/features/telemetry/api';
import { useRawTelemetryQuery } from '@/features/telemetry/queries';
import { useI18n } from '@/i18n';
import { formatDateTimeWithSeconds } from '@/lib/format/datetime';
import { escapeCsvCell, formatNumber } from '@/lib/format/metrics';
import { parseRoomDisplay } from '@/lib/format/roomDisplay';

function toLocalDateTimeInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate()
  )}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const MAX_RAW_HISTORY_WINDOW_MS = 24 * 60 * 60 * 1000;
const RAW_TABLE_PAGE_SIZE = 50;
const BACKEND_RAW_ROW_CAP = 2000;

export default function TelemetryExplorerPage() {
  const { t, locale } = useI18n();
  const { pushToast } = useToast();
  const capabilities = useAuthStore((s) => s.capabilities);
  const canReadRaw = capabilities.canViewRawTelemetry;

  const [mode, setMode] = useState<'room' | 'device'>('room');
  const [targetId, setTargetId] = useState('');
  const [startInput, setStartInput] = useState('');
  const [endInput, setEndInput] = useState('');
  const [tablePage, setTablePage] = useState(0);
  const [submitted, setSubmitted] = useState<{
    mode: 'room' | 'device';
    targetId: string;
    startIso: string;
    endIso: string;
  } | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    const end = new Date();
    const start = new Date(end.getTime() - 24 * 60 * 60 * 1000);
    setEndInput(toLocalDateTimeInputValue(end));
    setStartInput(toLocalDateTimeInputValue(start));
  }, []);

  const roomsQuery = useAllRoomsQuery({}, canReadRaw);
  const devicesQuery = useAllDevicesQuery(
    {},
    canReadRaw && capabilities.canViewDevices
  );

  const rooms = roomsQuery.data?.content ?? [];
  const devices = devicesQuery.data?.content ?? [];

  const applyQuickRange = (hours: number) => {
    const end = new Date();
    const start = new Date(end.getTime() - hours * 60 * 60 * 1000);
    setEndInput(toLocalDateTimeInputValue(end));
    setStartInput(toLocalDateTimeInputValue(start));
    setValidationError(null);
  };

  const handleModeChange = (nextMode: 'room' | 'device') => {
    if (nextMode === 'device' && !capabilities.canViewDevices) {
      return;
    }
    setMode(nextMode);
    setTargetId('');
    setSubmitted(null);
    setValidationError(null);
  };

  const handleQuerySubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setValidationError(null);

    if (!targetId) {
      setSubmitted(null);
      return;
    }

    const startDate = new Date(startInput);
    const endDate = new Date(endInput);
    if (
      Number.isNaN(startDate.getTime()) ||
      Number.isNaN(endDate.getTime()) ||
      startDate.getTime() >= endDate.getTime()
    ) {
      setValidationError(t.telemetryExplorer.invalidRange);
      return;
    }

    if (endDate.getTime() - startDate.getTime() > MAX_RAW_HISTORY_WINDOW_MS) {
      setValidationError(t.telemetryExplorer.maxWindowExceeded);
      return;
    }

    setTablePage(0);
    setSubmitted({
      mode,
      targetId,
      startIso: startDate.toISOString(),
      endIso: endDate.toISOString(),
    });
  };

  const rawQuery = useRawTelemetryQuery({
    mode: submitted?.mode ?? mode,
    targetId: submitted?.targetId ?? '',
    start: submitted?.startIso ?? '',
    end: submitted?.endIso ?? '',
    enabled: canReadRaw && Boolean(submitted?.targetId && submitted.startIso && submitted.endIso),
  });

  const rows = useMemo(() => rawQuery.data ?? [], [rawQuery.data]);
  const truncationMeta = useMemo(
    () => getRawHistoryTruncationMeta(rawQuery.data),
    [rawQuery.data]
  );
  const totalTablePages = Math.max(
    1,
    Math.ceil(rows.length / RAW_TABLE_PAGE_SIZE)
  );
  const safeTablePage = Math.min(tablePage, totalTablePages - 1);
  const pagedRows = useMemo(() => {
    const startIdx = safeTablePage * RAW_TABLE_PAGE_SIZE;
    return rows.slice(startIdx, startIdx + RAW_TABLE_PAGE_SIZE);
  }, [rows, safeTablePage]);
  const effectiveCapLimit = truncationMeta?.limit ?? BACKEND_RAW_ROW_CAP;
  const isRowCapReached =
    truncationMeta !== undefined
      ? truncationMeta.truncated
      : rows.length >= BACKEND_RAW_ROW_CAP;

  const isFiltersDirty = useMemo(() => {
    if (!submitted) return false;
    if (submitted.mode !== mode || submitted.targetId !== targetId) return true;
    const sDate = new Date(startInput);
    const eDate = new Date(endInput);
    if (Number.isNaN(sDate.getTime()) || Number.isNaN(eDate.getTime())) {
      return true;
    }
    return (
      sDate.toISOString() !== submitted.startIso ||
      eDate.toISOString() !== submitted.endIso
    );
  }, [submitted, mode, targetId, startInput, endInput]);

  const handleExportCsv = () => {
    if (rows.length === 0) return;

    const headers = [
      t.telemetryExplorer.columns.time,
      t.telemetryExplorer.columns.device,
      t.telemetryExplorer.columns.temp,
      t.telemetryExplorer.columns.humidity,
      t.telemetryExplorer.columns.lux,
      t.telemetryExplorer.columns.co2,
      t.telemetryExplorer.columns.noiseAvg,
      t.telemetryExplorer.columns.noisePeak,
      t.telemetryExplorer.columns.pm25,
      t.telemetryExplorer.columns.rssi,
    ];

    const csvLines = [
      headers.map(escapeCsvCell).join(','),
      ...rows.map((row) =>
        [
          formatDateTimeWithSeconds(row.timestamp, locale),
          row.metadata?.hardwareId ?? row.metadata?.deviceId ?? '',
          row.environment?.temperature ?? '',
          row.environment?.humidity ?? '',
          row.environment?.lux ?? '',
          row.environment?.co2 ?? '',
          row.acoustics?.noiseAvg ?? '',
          row.acoustics?.noisePeak ?? '',
          row.airQuality?.pm2_5 ?? '',
          row.wifiRssi ?? '',
        ]
          .map(escapeCsvCell)
          .join(',')
      ),
    ];

    const blob = new Blob([`\uFEFF${csvLines.join('\n')}`], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `telemetry-${submitted?.mode ?? mode}-${new Date()
      .toISOString()
      .slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);

    pushToast({
      title: t.telemetryExplorer.exportedToast(rows.length),
      message: '',
      variant: 'success',
    });
  };

  if (!canReadRaw) {
    return (
      <div className="space-y-6">
        <PageHeader title={t.telemetry.title} />
        <ForbiddenState />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t.telemetry.title}
        actions={
          <Button
            variant="secondary"
            size="md"
            onClick={handleExportCsv}
            disabled={rows.length === 0}
          >
            {t.telemetry.exportCsv}
          </Button>
        }
      />

      <form
        onSubmit={handleQuerySubmit}
        className="rounded-surface border border-border-base bg-surface p-4"
      >
        <div className="flex flex-wrap items-end gap-3">
          <FormField
            label={t.telemetryExplorer.modeLabel}
            htmlFor="telemetry-mode"
            className="w-full sm:w-36"
          >
            <Select
              id="telemetry-mode"
              value={mode}
              onChange={(e) =>
                handleModeChange(e.target.value as 'room' | 'device')
              }
            >
              <option value="room">{t.telemetry.modeRoom}</option>
              <option value="device" disabled={!capabilities.canViewDevices}>
                {t.telemetry.modeDevice}
              </option>
            </Select>
          </FormField>

          <FormField
            label={t.telemetryExplorer.targetLabel}
            htmlFor="telemetry-target"
            className="w-full sm:min-w-[240px] sm:flex-1"
          >
            <Select
              id="telemetry-target"
              value={targetId}
              onChange={(e) => setTargetId(e.target.value)}
            >
              <option value="">{t.telemetryExplorer.selectPlaceholder}</option>
              {mode === 'room'
                ? rooms.map((r) => {
                    const parsed = parseRoomDisplay(r);
                    return (
                      <option key={r.id} value={r.id}>
                        {parsed.code ? `${parsed.code} — ${parsed.shortName}` : parsed.shortName}
                      </option>
                    );
                  })
                : devices.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.hardwareId})
                    </option>
                  ))}
            </Select>
          </FormField>

          <FormField
            label={t.telemetry.startTime}
            htmlFor="telemetry-start"
            className="w-full sm:w-[216px]"
          >
            <Input
              id="telemetry-start"
              type="datetime-local"
              value={startInput}
              onChange={(e) => setStartInput(e.target.value)}
            />
          </FormField>

          <FormField
            label={t.telemetry.endTime}
            htmlFor="telemetry-end"
            className="w-full sm:w-[216px]"
          >
            <Input
              id="telemetry-end"
              type="datetime-local"
              value={endInput}
              onChange={(e) => setEndInput(e.target.value)}
            />
          </FormField>

          <div className="flex w-full justify-end sm:w-auto">
            <Button
              type="submit"
              variant="primary"
              size="md"
              className="w-full sm:w-auto"
              disabled={!targetId || rawQuery.isFetching}
            >
              {rawQuery.isFetching
                ? t.telemetryExplorer.queryingButton
                : t.telemetryExplorer.queryButton}
            </Button>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border-base pt-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => applyQuickRange(1)}
            >
              {t.telemetryExplorer.quickRanges.h1}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => applyQuickRange(6)}
            >
              {t.telemetryExplorer.quickRanges.h6}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => applyQuickRange(24)}
            >
              {t.telemetryExplorer.quickRanges.h24}
            </Button>
          </div>

          {submitted && !rawQuery.isLoading && !rawQuery.isError && (
            <span className="text-caption text-ink-muted tabular-nums">
              {t.telemetryExplorer.totalRecords(rows.length)}
            </span>
          )}
        </div>

        {!capabilities.canViewDevices && (
          <p className="mt-2 text-caption text-ink-muted">
            {t.telemetryExplorer.deviceModeNoPermission}
          </p>
        )}

        {validationError && (
          <p role="alert" className="mt-2 text-caption text-status-danger">
            {validationError}
          </p>
        )}

        {isFiltersDirty && !validationError && (
          <p role="status" className="mt-2 text-caption text-status-warn">
            {t.telemetryExplorer.filtersChangedNotice}
          </p>
        )}
      </form>

      {!submitted ? (
        <EmptyState title={t.telemetryExplorer.emptyPrompt} />
      ) : rawQuery.isLoading ? (
        <Skeleton className="h-64 w-full rounded-surface" />
      ) : rawQuery.isError ? (
        <ErrorBanner
          message={t.telemetryExplorer.loadError}
          onRetry={() => void rawQuery.refetch()}
        />
      ) : rows.length === 0 ? (
        <EmptyState title={t.telemetryExplorer.noResults} />
      ) : (
        <div className="space-y-4">
          {isRowCapReached && (
            <div
              role="status"
              data-testid="telemetry-row-cap-banner"
              className="rounded-surface border border-status-warn-border bg-status-warn-bg px-3 py-2 text-caption text-status-warn"
            >
              {t.telemetryExplorer.truncatedNotice(effectiveCapLimit)}
            </div>
          )}
          <TableSurface>
            <TableScroll>
              <Table>
                <TableHead>
                  <tr>
                    <TableHeaderCell>{t.telemetryExplorer.columns.time}</TableHeaderCell>
                    <TableHeaderCell>{t.telemetryExplorer.columns.device}</TableHeaderCell>
                    <TableHeaderCell align="right">
                      {t.telemetryExplorer.columns.temp}
                    </TableHeaderCell>
                    <TableHeaderCell align="right">
                      {t.telemetryExplorer.columns.humidity}
                    </TableHeaderCell>
                    <TableHeaderCell align="right">
                      {t.telemetryExplorer.columns.lux}
                    </TableHeaderCell>
                    <TableHeaderCell align="right">
                      {t.telemetryExplorer.columns.co2}
                    </TableHeaderCell>
                    <TableHeaderCell align="right">
                      {t.telemetryExplorer.columns.noiseAvg}
                    </TableHeaderCell>
                    <TableHeaderCell align="right">
                      {t.telemetryExplorer.columns.noisePeak}
                    </TableHeaderCell>
                    <TableHeaderCell align="right">
                      {t.telemetryExplorer.columns.pm25}
                    </TableHeaderCell>
                    <TableHeaderCell align="right">
                      {t.telemetryExplorer.columns.rssi}
                    </TableHeaderCell>
                  </tr>
                </TableHead>
                <TableBody>
                  {pagedRows.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell className="whitespace-nowrap text-ink tabular-nums">
                        {formatDateTimeWithSeconds(row.timestamp, locale)}
                      </TableCell>
                      <TableCell className="font-mono text-caption text-ink-muted">
                        {row.metadata?.hardwareId ?? row.metadata?.deviceId ?? '--'}
                      </TableCell>
                      <TableCell align="right" className="tabular-nums text-ink">
                        {formatNumber(row.environment?.temperature, 1, undefined, locale)}
                      </TableCell>
                      <TableCell align="right" className="tabular-nums text-ink">
                        {formatNumber(row.environment?.humidity, 0, undefined, locale)}
                      </TableCell>
                      <TableCell align="right" className="tabular-nums text-ink">
                        {formatNumber(row.environment?.lux, 0, undefined, locale)}
                      </TableCell>
                      <TableCell align="right" className="tabular-nums text-ink">
                        {formatNumber(row.environment?.co2, 0, undefined, locale)}
                      </TableCell>
                      <TableCell align="right" className="tabular-nums text-ink">
                        {formatNumber(row.acoustics?.noiseAvg, 1, undefined, locale)}
                      </TableCell>
                      <TableCell align="right" className="tabular-nums text-ink">
                        {formatNumber(row.acoustics?.noisePeak, 1, undefined, locale)}
                      </TableCell>
                      <TableCell align="right" className="tabular-nums text-ink">
                        {formatNumber(row.airQuality?.pm2_5, 1, undefined, locale)}
                      </TableCell>
                      <TableCell align="right" className="tabular-nums text-ink-muted">
                        {formatNumber(row.wifiRssi, 0, undefined, locale)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableScroll>
          </TableSurface>

          {totalTablePages > 1 && (
            <PaginationBar
              page={safeTablePage}
              totalPages={totalTablePages}
              totalElements={rows.length}
              onPageChange={setTablePage}
            />
          )}
        </div>
      )}
    </div>
  );
}
