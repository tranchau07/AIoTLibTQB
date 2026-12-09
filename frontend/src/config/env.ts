const isBrowser = typeof window !== 'undefined';
const serverInternalOrigin =
  process.env.INTERNAL_BACKEND_URL || 'http://127.0.0.1:8080';

export const ENV = {
  API_BASE_URL:
    process.env.NEXT_PUBLIC_API_BASE_URL ||
    (isBrowser
      ? `${window.location.origin}/api/v1`
      : `${serverInternalOrigin}/api/v1`),
  WS_URL:
    process.env.NEXT_PUBLIC_WS_URL ||
    (isBrowser
      ? `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}/ws-aiot`
      : 'ws://127.0.0.1:8080/ws-aiot'),
} as const;
