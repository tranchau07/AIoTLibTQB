'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Button, FormField, Input } from '@/components/ui/primitives';
import { useLoginMutation, useRegisterMutation } from '@/features/auth/queries';
import { useAuthStore } from '@/features/auth/store';
import { useI18n, useLocaleStore } from '@/i18n';
import { ApiError, getFriendlyErrorMessage } from '@/lib/http/error-mapper';

type AuthMode = 'login' | 'register';

function sanitizeRedirectTarget(rawNext: string | null): string {
  if (!rawNext || !rawNext.startsWith('/') || rawNext.startsWith('//')) {
    return '/dashboard';
  }
  return rawNext;
}

function LoginFormContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { locale, setLocale, t } = useI18n();
  const hydrateLocale = useLocaleStore((s) => s.hydrateLocale);
  const setTokens = useAuthStore((s) => s.setTokens);

  const loginMutation = useLoginMutation();
  const registerMutation = useRegisterMutation();

  const [mode, setMode] = useState<AuthMode>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);

  useEffect(() => {
    hydrateLocale();
  }, [hydrateLocale]);

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setCooldownSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownSeconds]);

  const handleModeSwitch = (nextMode: AuthMode) => {
    setMode(nextMode);
    setErrorMessage(null);
    setSuccessMessage(null);
  };

  const resolveErrorText = (err: unknown): string => {
    if (err instanceof ApiError) {
      if (err.httpStatus === 429 || err.code === 4029) {
        const waitSec = err.retryAfterSeconds && err.retryAfterSeconds > 0
          ? err.retryAfterSeconds
          : 15;
        setCooldownSeconds(waitSec);
      }
      return getFriendlyErrorMessage(err.code, err.httpStatus, locale);
    }
    return t.errors[9999];
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (cooldownSeconds > 0) return;
    setErrorMessage(null);
    setSuccessMessage(null);

    const trimmedUsername = username.trim();
    const targetHref = sanitizeRedirectTarget(searchParams.get('next'));

    try {
      if (mode === 'login') {
        const auth = await loginMutation.mutateAsync({
          username: trimmedUsername,
          password,
        });
        setTokens(auth.token, auth.refreshToken, false);
        router.replace(targetHref);
        return;
      }

      await registerMutation.mutateAsync({
        username: trimmedUsername,
        password,
        email: email.trim() || undefined,
        phone: phone.trim() || undefined,
      });
      setSuccessMessage(t.login.registerSuccess);

      const auth = await loginMutation.mutateAsync({
        username: trimmedUsername,
        password,
      });
      setTokens(auth.token, auth.refreshToken, false);
      router.replace(targetHref);
    } catch (err) {
      setErrorMessage(resolveErrorText(err));
    }
  };

  const isPending = loginMutation.isPending || registerMutation.isPending;
  const submitDisabled = isPending || cooldownSeconds > 0;

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-page px-4 py-8 text-ink">
      <div className="absolute right-4 top-4">
        <div
          className="inline-flex h-8 items-center rounded-control border border-border-input bg-surface p-0.5"
          role="group"
          aria-label={t.settings.languageLabel}
        >
          <button
            type="button"
            data-testid="login-locale-vi"
            onClick={() => setLocale('vi', false)}
            aria-pressed={locale === 'vi'}
            className={`h-7 rounded-badge px-2.5 text-caption transition-colors ${
              locale === 'vi'
                ? 'bg-primary-soft font-semibold text-primary'
                : 'font-medium text-ink-muted hover:text-ink'
            }`}
          >
            VN
          </button>
          <button
            type="button"
            data-testid="login-locale-en"
            onClick={() => setLocale('en', false)}
            aria-pressed={locale === 'en'}
            className={`h-7 rounded-badge px-2.5 text-caption transition-colors ${
              locale === 'en'
                ? 'bg-primary-soft font-semibold text-primary'
                : 'font-medium text-ink-muted hover:text-ink'
            }`}
          >
            EN
          </button>
        </div>
      </div>

      <div className="w-full max-w-[400px]">
        <div className="flex flex-col items-center text-center">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-surface bg-primary text-caption font-semibold text-white">
              TQB
            </span>
            <span className="text-section font-semibold text-ink">
              {t.common.appName}
            </span>
          </div>
          <p className="mt-1.5 text-body text-ink-muted">{t.login.subtitle}</p>
        </div>

        <div className="mt-6 rounded-surface border border-border-base bg-surface p-6">
          <h1 className="text-section font-semibold text-ink">
            {mode === 'login' ? t.login.loginHeading : t.login.registerHeading}
          </h1>

          {errorMessage && (
            <div
              role="alert"
              className="mt-4 rounded-control border border-status-danger/30 bg-status-danger-bg px-3 py-2 text-body text-status-danger"
            >
              {errorMessage}
            </div>
          )}

          {successMessage && (
            <div
              role="status"
              className="mt-4 rounded-control border border-status-ok/30 bg-status-ok-bg px-3 py-2 text-body text-status-ok"
            >
              {successMessage}
            </div>
          )}

          {cooldownSeconds > 0 && (
            <p className="mt-3 text-caption text-status-warn">
              {t.login.cooldownNotice(cooldownSeconds)}
            </p>
          )}

          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            <FormField label={t.login.username} htmlFor="login-username" required>
              <Input
                id="login-username"
                name="username"
                type="text"
                autoComplete="username"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
            </FormField>

            <FormField label={t.login.password} htmlFor="login-password" required>
              <Input
                id="login-password"
                name="password"
                type="password"
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </FormField>

            {mode === 'register' && (
              <>
                <FormField label={t.login.emailOptional} htmlFor="register-email">
                  <Input
                    id="register-email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </FormField>

                <FormField label={t.login.phoneOptional} htmlFor="register-phone">
                  <Input
                    id="register-phone"
                    name="phone"
                    type="tel"
                    autoComplete="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                  />
                </FormField>
              </>
            )}

            <Button
              type="submit"
              variant="primary"
              size="md"
              className="w-full"
              disabled={submitDisabled}
            >
              {cooldownSeconds > 0
                ? t.login.retryAfter(cooldownSeconds)
                : isPending
                  ? mode === 'login'
                    ? t.login.signingIn
                    : t.login.creatingAccount
                  : mode === 'login'
                    ? t.login.signIn
                    : t.login.createAccount}
            </Button>
          </form>

          <div className="mt-5 flex items-center justify-center gap-1.5 border-t border-border-base pt-4 text-caption text-ink-muted">
            {mode === 'login' ? (
              <>
                <span>{t.login.noAccount}</span>
                <button
                  type="button"
                  onClick={() => handleModeSwitch('register')}
                  className="font-medium text-primary hover:underline"
                >
                  {t.login.registerLink}
                </button>
              </>
            ) : (
              <>
                <span>{t.login.hasAccount}</span>
                <button
                  type="button"
                  onClick={() => handleModeSwitch('login')}
                  className="font-medium text-primary hover:underline"
                >
                  {t.login.loginLink}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-page" />}>
      <LoginFormContent />
    </Suspense>
  );
}
