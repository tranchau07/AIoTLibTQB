'use client';

import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { useI18n } from '@/i18n';

export interface DrawerProps {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

export function Drawer({
  open,
  title,
  subtitle,
  onClose,
  children,
  footer,
}: DrawerProps) {
  const { t } = useI18n();
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const panelEl = panelRef.current;
    if (panelEl && !panelEl.contains(document.activeElement)) {
      panelEl.focus();
    }
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-ink/25"
      role="dialog"
      aria-modal="true"
      aria-labelledby="drawer-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        className="flex h-full w-full max-w-[460px] flex-col border-l border-border-base bg-surface shadow-overlay outline-none"
      >
        <div className="flex min-h-[56px] shrink-0 items-center justify-between gap-4 border-b border-border-base px-6 py-3">
          <div className="min-w-0">
            <h2
              id="drawer-title"
              className="truncate text-section font-semibold text-ink"
            >
              {title}
            </h2>
            {subtitle && (
              <p className="mt-0.5 truncate text-caption text-ink-muted">
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.common.closeDialog}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-control text-ink-muted transition-colors hover:bg-page hover:text-ink"
          >
            <X size={16} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-6">{children}</div>

        {footer && (
          <div className="flex shrink-0 items-center justify-end gap-2 border-t border-border-base bg-surface px-6 py-3">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
