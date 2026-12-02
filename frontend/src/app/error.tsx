'use client';

import React, { useEffect } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Button, ButtonLink } from '@/components/ui/primitives';
import { useI18n } from '@/i18n';

export default function GlobalErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const { t } = useI18n();

  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-page p-6 text-ink">
      <div className="w-full max-w-md rounded-surface border border-border-base bg-surface p-6 text-center">
        <AlertTriangle
          size={24}
          strokeWidth={1.5}
          className="mx-auto text-status-danger"
          aria-hidden="true"
        />
        <h1 className="mt-3 text-page-title font-semibold text-ink">
          {t.system.errorTitle}
        </h1>
        <p className="mt-2 text-body text-ink-muted">{t.system.errorDesc}</p>
        <div className="mt-6 flex items-center justify-center gap-2">
          <Button variant="primary" size="md" onClick={reset}>
            {t.common.retry}
          </Button>
          <ButtonLink href="/dashboard" variant="secondary" size="md">
            {t.system.backDashboard}
          </ButtonLink>
        </div>
      </div>
    </div>
  );
}
