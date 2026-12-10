'use client';

import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, Copy } from 'lucide-react';
import { Button, ModalDialog, useToast } from '@/components/ui/primitives';
import { useI18n } from '@/i18n';

export interface OneTimeKeyDialogProps {
  open: boolean;
  deviceName: string;
  hardwareId: string;
  rawApiKey: string | null;
  alreadyExisted?: boolean;
  onClose: () => void;
}

const CLIPBOARD_CLEAR_MS = 60_000;

export function OneTimeKeyDialog({
  open,
  deviceName,
  hardwareId,
  rawApiKey,
  alreadyExisted = false,
  onClose,
}: OneTimeKeyDialogProps) {
  const { t } = useI18n();
  const { pushToast } = useToast();
  const [copied, setCopied] = useState(false);
  const [confirmedSaved, setConfirmedSaved] = useState(false);
  const clipboardTimerRef = useRef<number | null>(null);
  const keyPreRef = useRef<HTMLPreElement | null>(null);

  const selectKeyTextFallback = () => {
    if (typeof window === 'undefined' || !keyPreRef.current) return;
    try {
      const range = document.createRange();
      range.selectNodeContents(keyPreRef.current);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    } catch {

    }
  };

  useEffect(() => {
    return () => {
      if (clipboardTimerRef.current !== null) {
        window.clearTimeout(clipboardTimerRef.current);
        clipboardTimerRef.current = null;
        if (typeof navigator !== 'undefined' && navigator.clipboard) {
          void navigator.clipboard.writeText('').catch(() => {});
        }
      }
    };
  }, []);

  useEffect(() => {
    if (!open) {
      if (clipboardTimerRef.current !== null) {
        window.clearTimeout(clipboardTimerRef.current);
        clipboardTimerRef.current = null;
      }
      setCopied(false);
      setConfirmedSaved(false);
    }
  }, [open]);

  const handleCopy = async () => {
    if (!rawApiKey) {
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.clipboard) {
      selectKeyTextFallback();
      pushToast({
        title: t.devices.copyKey,
        message: t.devices.apiKeyOneTimeWarning,
        variant: 'warning',
      });
      return;
    }
    try {
      await navigator.clipboard.writeText(rawApiKey);
      setCopied(true);
      pushToast({
        title: t.devices.copiedKey,
        message: '',
        variant: 'info',
      });
      if (clipboardTimerRef.current !== null) {
        window.clearTimeout(clipboardTimerRef.current);
      }
      clipboardTimerRef.current = window.setTimeout(() => {
        clipboardTimerRef.current = null;
        if (typeof navigator !== 'undefined' && navigator.clipboard) {
          void navigator.clipboard.writeText('').catch(() => {});
        }
        setCopied(false);
      }, CLIPBOARD_CLEAR_MS);
    } catch {
      selectKeyTextFallback();
      pushToast({
        title: t.devices.copyKey,
        message: t.devices.apiKeyOneTimeWarning,
        variant: 'warning',
      });
    }
  };

  const canClose = alreadyExisted || !rawApiKey || confirmedSaved;

  return (
    <ModalDialog
      open={open}
      closable={canClose}
      onClose={() => {
        if (canClose) onClose();
      }}
      title={
        alreadyExisted
          ? t.devices.apiKeyExistedTitle
          : t.devices.apiKeyModalTitle
      }
    >
      <div className="space-y-4">
        <div className="rounded-control border border-border-base bg-page px-3 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-body">
            <span className="text-ink-muted">{t.deviceAdmin.deviceLabel}</span>
            <span className="font-medium text-ink">{deviceName}</span>
          </div>
          <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-body">
            <span className="text-ink-muted">
              {t.deviceAdmin.hardwareIdLabel}
            </span>
            <span className="font-mono text-caption text-ink">{hardwareId}</span>
          </div>
        </div>

        {!alreadyExisted && rawApiKey && (
          <>
            <div className="flex items-start gap-2.5 rounded-control border border-status-warn/30 bg-status-warn-bg px-3 py-2.5 text-body text-status-warn">
              <AlertTriangle
                size={16}
                strokeWidth={1.5}
                className="mt-0.5 shrink-0"
                aria-hidden="true"
              />
              <span>{t.devices.apiKeyOneTimeWarning}</span>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-caption font-medium text-ink-muted">
                  {t.deviceAdmin.apiKeyLabel}
                </span>
                <Button variant="secondary" size="sm" onClick={handleCopy}>
                  {copied ? (
                    <Check size={16} strokeWidth={1.5} aria-hidden="true" />
                  ) : (
                    <Copy size={16} strokeWidth={1.5} aria-hidden="true" />
                  )}
                  {copied ? t.devices.copiedKey : t.devices.copyKey}
                </Button>
              </div>
              <pre
                ref={keyPreRef}
                data-testid="one-time-api-key-value"
                className="select-all overflow-x-auto rounded-control border border-border-base bg-page px-3 py-2.5 font-mono text-body text-ink"
              >
                {rawApiKey}
              </pre>
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-body text-ink">
              <input
                type="checkbox"
                checked={confirmedSaved}
                onChange={(e) => setConfirmedSaved(e.target.checked)}
                className="h-4 w-4 rounded-badge border-border-input accent-primary"
              />
              <span>{t.devices.apiKeySavedConfirm}</span>
            </label>
          </>
        )}

        <div className="flex justify-end border-t border-border-base pt-3">
          <Button
            variant="primary"
            size="md"
            disabled={!canClose}
            onClick={onClose}
          >
            {t.common.close}
          </Button>
        </div>
      </div>
    </ModalDialog>
  );
}
