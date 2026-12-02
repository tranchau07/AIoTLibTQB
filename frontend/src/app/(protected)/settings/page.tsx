'use client';

import React from 'react';
import {
  Button,
  PageHeader,
  useToast,
} from '@/components/ui/primitives';
import { useI18n, type Locale } from '@/i18n';

export default function SettingsPage() {
  const { locale, setLocale, t } = useI18n();
  const { audioMuted, setAudioMuted, pushToast } = useToast();

  const handleSelectLocale = (next: Locale) => {
    if (next === locale) return;
    setLocale(next);
    pushToast({
      title: next === 'en' ? 'Settings updated.' : 'Đã cập nhật cài đặt.',
      message: '',
      variant: 'success',
    });
  };

  const handleToggleSound = (muted: boolean) => {
    if (muted === audioMuted) return;
    setAudioMuted(muted);
    pushToast({
      title: t.settings.savedToast,
      message: '',
      variant: 'success',
    });
  };

  return (
    <div className="page page-profile">
      <PageHeader title={t.settings.title} />

      <section className="card p-6 space-y-4">
        <h2 className="section-title">{t.settings.languageSection}</h2>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <span className="text-body text-ink">{t.settings.languageLabel}</span>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              aria-pressed={locale === 'vi'}
              className={
                locale === 'vi'
                  ? 'border-primary bg-primary-soft text-primary'
                  : undefined
              }
              data-testid="settings-locale-vi"
              onClick={() => handleSelectLocale('vi')}
            >
              {t.settings.languageVi}
            </Button>
            <Button
              variant="secondary"
              aria-pressed={locale === 'en'}
              className={
                locale === 'en'
                  ? 'border-primary bg-primary-soft text-primary'
                  : undefined
              }
              data-testid="settings-locale-en"
              onClick={() => handleSelectLocale('en')}
            >
              {t.settings.languageEn}
            </Button>
          </div>
        </div>
      </section>

      <section className="card p-6 space-y-4">
        <h2 className="section-title">{t.settings.soundSection}</h2>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <span className="text-body text-ink">{t.settings.soundLabel}</span>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              aria-pressed={!audioMuted}
              className={
                !audioMuted
                  ? 'border-primary bg-primary-soft text-primary'
                  : undefined
              }
              data-testid="settings-sound-on"
              onClick={() => handleToggleSound(false)}
            >
              {t.settings.soundEnabled}
            </Button>
            <Button
              variant="secondary"
              aria-pressed={audioMuted}
              className={
                audioMuted
                  ? 'border-primary bg-primary-soft text-primary'
                  : undefined
              }
              data-testid="settings-sound-off"
              onClick={() => handleToggleSound(true)}
            >
              {t.settings.soundMuted}
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}
