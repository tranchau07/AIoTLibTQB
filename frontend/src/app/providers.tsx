'use client';

import React, { useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/components/ui/primitives';
import {
  LOCALE_CHANNEL_NAME,
  type Locale,
  useLocaleStore,
} from '@/i18n';

function LocaleSync({ children }: { children: React.ReactNode }) {
  const hydrateLocale = useLocaleStore((s) => s.hydrateLocale);
  const setLocale = useLocaleStore((s) => s.setLocale);

  useEffect(() => {
    hydrateLocale();
    if (typeof BroadcastChannel === 'undefined') return;
    let channel: BroadcastChannel | null = null;
    try {
      channel = new BroadcastChannel(LOCALE_CHANNEL_NAME);
      channel.onmessage = (event: MessageEvent<{ type?: string; locale?: Locale }>) => {
        if (
          event.data?.type === 'LOCALE_CHANGE' &&
          (event.data.locale === 'vi' || event.data.locale === 'en')
        ) {
          setLocale(event.data.locale, false);
        }
      };
    } catch {

    }
    return () => {
      channel?.close();
    };
  }, [hydrateLocale, setLocale]);

  return <>{children}</>;
}

export function AppProviders({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 10000,
            retry: 1,
            refetchOnWindowFocus: false,
          },
        },
      })
  );

  return (
    <QueryClientProvider client={queryClient}>
      <LocaleSync>
        <ToastProvider>{children}</ToastProvider>
      </LocaleSync>
    </QueryClientProvider>
  );
}
