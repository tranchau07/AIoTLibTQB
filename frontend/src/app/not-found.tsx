'use client';

import React from 'react';
import { ButtonLink } from '@/components/ui/primitives';
import { useI18n } from '@/i18n';

export default function NotFoundPage() {
  const { t } = useI18n();

  return (
    <div className="flex min-h-screen items-center justify-center bg-page p-6 text-ink">
      <div className="w-full max-w-md rounded-surface border border-border-base bg-surface p-6 text-center">
        <span className="inline-flex rounded-badge bg-primary-soft px-2 py-0.5 text-caption font-medium text-primary tabular-nums">
          404
        </span>
        <h1 className="mt-3 text-page-title font-semibold text-ink">
          {t.system.notFoundTitle}
        </h1>
        <p className="mt-2 text-body text-ink-muted">{t.system.notFoundDesc}</p>
        <div className="mt-6 flex items-center justify-center gap-2">
          <ButtonLink href="/dashboard" variant="primary" size="md">
            {t.system.backDashboard}
          </ButtonLink>
          <ButtonLink href="/kiosk" variant="secondary" size="md">
            {t.system.openKiosk}
          </ButtonLink>
        </div>
      </div>
    </div>
  );
}
