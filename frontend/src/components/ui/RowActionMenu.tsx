'use client';

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { MoreHorizontal } from 'lucide-react';
import { useI18n } from '@/i18n';

export interface RowActionItem {
  readonly key: string;
  readonly label: string;
  readonly href?: string;
  readonly onClick?: () => void;
  readonly danger?: boolean;
  readonly disabled?: boolean;
}

export interface RowActionMenuProps {
  items: readonly RowActionItem[];
  ariaLabel?: string;
  testId?: string;
}

export function RowActionMenu({
  items,
  ariaLabel,
  testId,
}: RowActionMenuProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const visibleItems = items.filter(Boolean);

  const updatePosition = () => {
    const btn = buttonRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const menuWidth = 176;
    const estimatedHeight = Math.max(1, visibleItems.length) * 36 + 8;
    const openUpward =
      window.innerHeight - rect.bottom < estimatedHeight &&
      rect.top > estimatedHeight;
    const top = openUpward
      ? Math.max(8, rect.top - estimatedHeight - 4)
      : rect.bottom + 4;
    const left = Math.max(
      8,
      Math.min(window.innerWidth - menuWidth - 8, rect.right - menuWidth)
    );
    setCoords({ top, left });
  };

  const toggleOpen = () => {
    if (!open) {
      updatePosition();
      setOpen(true);
    } else {
      setOpen(false);
    }
  };

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        buttonRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };

    const handleScrollOrResize = () => {
      setOpen(false);
    };

    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
    };
  }, [open]);

  if (visibleItems.length === 0) return null;

  const menuContent = open && coords ? (
    <div
      ref={menuRef}
      role="menu"
      style={{ top: coords.top, left: coords.left }}
      className="fixed z-50 w-44 rounded-surface border border-border-base bg-surface py-1 shadow-overlay"
    >
      {visibleItems.map((item) => {
        const cls = `flex h-8 w-full items-center px-3 text-left text-body transition-colors ${
          item.disabled
            ? 'pointer-events-none opacity-50'
            : item.danger
              ? 'text-status-danger hover:bg-status-danger-bg'
              : 'text-ink hover:bg-page'
        }`;

        if (item.href) {
          return (
            <Link
              key={item.key}
              href={item.href}
              role="menuitem"
              onClick={() => setOpen(false)}
              className={cls}
            >
              {item.label}
            </Link>
          );
        }

        return (
          <button
            key={item.key}
            type="button"
            role="menuitem"
            disabled={item.disabled}
            onClick={() => {
              setOpen(false);
              item.onClick?.();
            }}
            className={cls}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  ) : null;

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        data-testid={testId}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={ariaLabel ?? t.common.rowActions}
        onClick={toggleOpen}
        className="inline-flex h-8 w-8 items-center justify-center rounded-control border border-border-input bg-surface text-ink-muted transition-colors hover:bg-page hover:text-ink"
      >
        <MoreHorizontal size={16} strokeWidth={1.5} aria-hidden="true" />
      </button>
      {typeof document !== 'undefined' && menuContent
        ? createPortal(menuContent, document.body)
        : menuContent}
    </>
  );
}
