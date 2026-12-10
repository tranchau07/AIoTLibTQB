'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Info,
  Inbox,
  RotateCw,
  X,
  XCircle,
} from 'lucide-react';
import { getGradeLabel, getGradeStyle } from '@/config/thresholds';
import { useI18n } from '@/i18n';
import type { ComfortGrade } from '@/types/api';
import { Button, ButtonLink } from './Button';
import { StatusIndicator, type StatusTone } from './Status';

export { Button, ButtonLink, getButtonClasses } from './Button';
export type { ButtonProps, ButtonLinkProps, ButtonSize, ButtonVariant } from './Button';
export { FormField, Input, Textarea } from './Input';
export type { FormFieldProps, InputProps, TextareaProps } from './Input';
export { Select } from './Select';
export type { SelectProps } from './Select';
export {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
  TableScroll,
  TableSurface,
} from './Table';
export { RowActionMenu } from './RowActionMenu';
export type { RowActionItem, RowActionMenuProps } from './RowActionMenu';
export { SeverityBadge, StatusIndicator, SummaryStrip } from './Status';
export type {
  SeverityBadgeProps,
  StatusIndicatorProps,
  StatusTone,
  SummaryStripItem,
} from './Status';
export { PageHeader } from './PageHeader';
export type { BreadcrumbItem, PageHeaderProps } from './PageHeader';
export { Drawer } from './Drawer';
export type { DrawerProps } from './Drawer';

export function Skeleton({ className = '' }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`animate-pulse rounded-control bg-status-empty-bg ${className}`.trim()}
    />
  );
}

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
  icon,
}: {
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  icon?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-surface border border-border-base bg-surface px-6 py-12 text-center">
      <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-control bg-page text-ink-muted">
        {icon ?? <Inbox size={16} strokeWidth={1.5} aria-hidden="true" />}
      </div>
      <p className="text-body font-medium text-ink">{title}</p>
      {description && (
        <p className="mt-1 max-w-sm text-caption text-ink-muted">{description}</p>
      )}
      {actionLabel && onAction && (
        <Button variant="secondary" onClick={onAction} className="mt-4">
          {actionLabel}
        </Button>
      )}
    </div>
  );
}

export function ErrorBanner({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  const { t } = useI18n();
  return (
    <div
      role="alert"
      className="flex items-center gap-3 rounded-surface border border-border-base bg-status-danger-bg px-4 py-3 text-body text-status-danger"
    >
      <XCircle size={16} strokeWidth={1.5} className="shrink-0" aria-hidden="true" />
      <span className="flex-1">{message}</span>
      {onRetry && (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          <RotateCw size={16} strokeWidth={1.5} aria-hidden="true" />
          <span>{t.common.retry}</span>
        </Button>
      )}
    </div>
  );
}

export function GradeBadge({
  grade,
  score,
}: {
  grade?: ComfortGrade | 'N/A' | string | null;
  score?: number | null;
}) {
  const { locale } = useI18n();
  const style = getGradeStyle(grade, score);
  const label = getGradeLabel(grade, score, locale);

  const tone: StatusTone =
    style.grade === 'Platinum' || style.grade === 'Gold'
      ? 'ok'
      : style.grade === 'Silver'
        ? 'warn'
        : style.grade === 'Bronze' || style.grade === 'Poor'
          ? 'danger'
          : 'empty';

  return <StatusIndicator tone={tone} label={label} />;
}

export function ConnectionBadge({
  online,
  connectionState,
}: {
  online?: boolean;
  connectionState?: string | null;
}) {
  const { t } = useI18n();
  const isOnline =
    online === true ||
    (online === undefined && connectionState?.toUpperCase() === 'ONLINE');

  return isOnline ? (
    <StatusIndicator tone="ok" label={t.status.connection.online} />
  ) : (
    <StatusIndicator tone="empty" label={t.status.connection.offline} />
  );
}

export function CollapsibleSection({
  title,
  summary,
  badge,
  actions,
  defaultOpen = false,
  compact = false,
  className = '',
  children,
}: {
  title: string;
  summary?: string;
  badge?: React.ReactNode;
  actions?: React.ReactNode;
  defaultOpen?: boolean;
  compact?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div
      className={`rounded-surface border border-border-base bg-surface ${className}`.trim()}
    >
      <div
        className={`flex items-center justify-between gap-3 ${
          compact ? 'px-3 py-2' : 'px-4 py-3'
        }`}
      >
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          <ChevronDown
            size={16}
            strokeWidth={1.5}
            className={`shrink-0 text-ink-muted transition-transform duration-150 ${
              open ? 'rotate-180 text-ink' : ''
            }`}
            aria-hidden="true"
          />
          <span className="truncate text-section font-semibold text-ink">
            {title}
          </span>
          {badge && <span className="shrink-0">{badge}</span>}
          {summary && (
            <span className="hidden truncate text-caption text-ink-muted sm:inline">
              · {summary}
            </span>
          )}
        </button>
        {actions && (
          <div className="flex shrink-0 items-center gap-2">{actions}</div>
        )}
      </div>
      {open && (
        <div
          className={`border-t border-border-base ${
            compact ? 'p-3' : 'p-4'
          }`}
        >
          {children}
        </div>
      )}
    </div>
  );
}

export function ModalDialog({
  open,
  title,
  description,
  size = 'md',
  closable = true,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  description?: string;
  size?: 'md' | 'lg';
  closable?: boolean;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const { t } = useI18n();
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  const closableRef = useRef(closable);

  useEffect(() => {
    onCloseRef.current = onClose;
    closableRef.current = closable;
  }, [onClose, closable]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && closableRef.current) {
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const dialogEl = dialogRef.current;
    if (dialogEl && !dialogEl.contains(document.activeElement)) {
      dialogEl.focus();
    }
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-ink/30 p-4 pt-[8vh]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && closable) onClose();
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className={`w-full ${
          size === 'lg' ? 'max-w-2xl' : 'max-w-lg'
        } rounded-surface border border-border-base bg-surface shadow-overlay outline-none`}
      >
        <div className="flex items-start justify-between gap-4 border-b border-border-base px-6 py-4">
          <div>
            <h2 id="modal-title" className="text-section font-semibold text-ink">
              {title}
            </h2>
            {description && (
              <p className="mt-1 text-caption text-ink-muted">{description}</p>
            )}
          </div>
          <button
            type="button"
            disabled={!closable}
            onClick={() => {
              if (closable) onClose();
            }}
            aria-label={t.common.closeDialog}
            className="inline-flex h-8 w-8 items-center justify-center rounded-control text-ink-muted transition-colors hover:bg-page hover:text-ink disabled:pointer-events-none disabled:opacity-40"
          >
            <X size={16} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>
        <div className="px-6 py-4">{children}</div>
      </div>
    </div>
  );
}

export function ForbiddenState({
  title,
  message,
  showDashboardLink = true,
}: {
  title?: string;
  message?: string;
  showDashboardLink?: boolean;
}) {
  const { t } = useI18n();
  return (
    <div
      role="alert"
      className="flex flex-col items-center justify-center rounded-surface border border-border-base bg-surface px-6 py-12 text-center"
    >
      <AlertTriangle
        size={28}
        strokeWidth={1.5}
        className="text-status-warn"
        aria-hidden="true"
      />
      {title && (
        <h2 className="mt-3 text-section font-semibold text-ink">{title}</h2>
      )}
      <p className="mt-2 max-w-md text-body text-ink-muted">
        {message ?? t.errors[1007]}
      </p>
      {showDashboardLink && (
        <div className="mt-4">
          <ButtonLink href="/dashboard" variant="secondary" size="sm">
            {t.system.backDashboard}
          </ButtonLink>
        </div>
      )}
    </div>
  );
}

export function PaginationBar({
  page,
  totalPages,
  totalElements,
  onPageChange,
}: {
  page: number;
  totalPages: number;
  totalElements: number;
  onPageChange: (nextPage: number) => void;
}) {
  const { t } = useI18n();
  const safeTotalPages = Math.max(1, totalPages);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-base bg-surface px-4 py-2.5 text-caption text-ink-muted">
      <span className="tabular-nums">
        {t.common.recordsCount(totalElements)} ·{' '}
        {t.common.pageOf(page + 1, safeTotalPages)}
      </span>
      <div className="flex items-center gap-2">
        <Button
          variant="secondary"
          size="sm"
          disabled={page <= 0}
          onClick={() => onPageChange(page - 1)}
          aria-label={t.common.prevPage}
        >
          <ChevronLeft size={16} strokeWidth={1.5} aria-hidden="true" />
          <span>{t.common.prevPage}</span>
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={page + 1 >= totalPages}
          onClick={() => onPageChange(page + 1)}
          aria-label={t.common.nextPage}
        >
          <span>{t.common.nextPage}</span>
          <ChevronRight size={16} strokeWidth={1.5} aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}

export interface ToastItem {
  id: string;
  title: string;
  message: string;
  variant: 'info' | 'success' | 'warning' | 'danger';
  sticky?: boolean;
  playSound?: boolean;
}

export const ALERT_AUDIO_MUTED_STORAGE_KEY = 'aiot_alert_audio_muted';

export function shouldAutoDismissToast(item: Pick<ToastItem, 'sticky'>): boolean {
  return !item.sticky;
}

export function appendToastWithStickyProtection(
  prev: readonly ToastItem[],
  next: ToastItem,
  maxToasts = 5
): ToastItem[] {
  if (maxToasts <= 0) {
    return [];
  }
  if (prev.length < maxToasts) {
    return [...prev, next];
  }
  const updated = [...prev];
  while (updated.length >= maxToasts) {
    const removableIdx = updated.findIndex((t) => !t.sticky);
    if (removableIdx !== -1) {
      updated.splice(removableIdx, 1);
    } else {
      updated.shift();
    }
  }
  return [...updated, next];
}

interface ToastContextValue {
  pushToast: (item: Omit<ToastItem, 'id'>) => void;
  playAlertChime: () => void;
  audioMuted: boolean;
  setAudioMuted: (muted: boolean) => void;
}

const ToastContext = createContext<ToastContextValue>({
  pushToast: () => {},
  playAlertChime: () => {},
  audioMuted: false,
  setAudioMuted: () => {},
});

export function useToast() {
  return useContext(ToastContext);
}

const TOAST_ICON: Record<ToastItem['variant'], React.ReactNode> = {
  info: (
    <Info size={16} strokeWidth={1.5} className="text-primary" aria-hidden="true" />
  ),
  success: (
    <CheckCircle2
      size={16}
      strokeWidth={1.5}
      className="text-status-ok"
      aria-hidden="true"
    />
  ),
  warning: (
    <AlertTriangle
      size={16}
      strokeWidth={1.5}
      className="text-status-warn"
      aria-hidden="true"
    />
  ),
  danger: (
    <XCircle
      size={16}
      strokeWidth={1.5}
      className="text-status-danger"
      aria-hidden="true"
    />
  ),
};

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const { t } = useI18n();
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [audioMuted, setAudioMutedState] = useState<boolean>(false);
  const [audioUnlocked, setAudioUnlocked] = useState<boolean>(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const dismissTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(
    new Map()
  );

  useEffect(() => {
    try {
      if (
        typeof window !== 'undefined' &&
        window.localStorage.getItem(ALERT_AUDIO_MUTED_STORAGE_KEY) === 'true'
      ) {
        setAudioMutedState(true);
      }
    } catch {

    }
  }, []);

  const setAudioMuted = useCallback((muted: boolean) => {
    setAudioMutedState(muted);
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(
          ALERT_AUDIO_MUTED_STORAGE_KEY,
          String(muted)
        );
      }
    } catch {

    }
  }, []);

  useEffect(() => {
    const dismissTimers = dismissTimersRef.current;
    const unlock = () => setAudioUnlocked(true);
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
      const existingCtx = audioCtxRef.current;
      audioCtxRef.current = null;
      if (existingCtx && typeof existingCtx.close === 'function') {
        void existingCtx.close().catch(() => {});
      }
      for (const timer of dismissTimers.values()) {
        clearTimeout(timer);
      }
      dismissTimers.clear();
    };
  }, []);

  const playAlertChime = useCallback(() => {
    if (audioMuted || !audioUnlocked || typeof window === 'undefined') return;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
        audioCtxRef.current = new AudioCtx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
        void ctx.resume();
      }
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      osc.frequency.setValueAtTime(660, ctx.currentTime + 0.14);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.32);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.32);
    } catch {

    }
  }, [audioMuted, audioUnlocked]);

  const dismiss = useCallback((id: string) => {
    const existingTimer = dismissTimersRef.current.get(id);
    if (existingTimer !== undefined) {
      clearTimeout(existingTimer);
      dismissTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const pushToast = useCallback(
    (item: Omit<ToastItem, 'id'>) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => appendToastWithStickyProtection(prev, { ...item, id }));
      if (item.playSound) {
        playAlertChime();
      }
      if (shouldAutoDismissToast(item)) {
        const timer = setTimeout(() => {
          dismissTimersRef.current.delete(id);
          dismiss(id);
        }, 5000);
        dismissTimersRef.current.set(id, timer);
      }
    },
    [dismiss, playAlertChime]
  );

  const contextValue = useMemo(
    () => ({ pushToast, playAlertChime, audioMuted, setAudioMuted }),
    [pushToast, playAlertChime, audioMuted, setAudioMuted]
  );

  return (
    <ToastContext.Provider value={contextValue}>
      {children}
      <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-full max-w-sm flex-col gap-2">
        {toasts.map((item) => (
          <div
            key={item.id}
            role={item.variant === 'danger' ? 'alert' : 'status'}
            aria-live={item.variant === 'danger' ? 'assertive' : 'polite'}
            className="pointer-events-auto flex items-start gap-3 rounded-surface border border-border-base bg-surface p-4 shadow-overlay"
          >
            <span className="mt-0.5 shrink-0">{TOAST_ICON[item.variant]}</span>
            <div className="min-w-0 flex-1">
              <p className="text-body font-medium text-ink">{item.title}</p>
              {item.message && (
                <p className="mt-0.5 text-caption text-ink-muted">
                  {item.message}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismiss(item.id)}
              aria-label={t.common.closeNotification}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-control text-ink-muted hover:bg-page hover:text-ink"
            >
              <X size={16} strokeWidth={1.5} aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
