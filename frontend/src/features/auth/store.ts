import { create } from 'zustand';
import { authApi } from '@/features/auth/api';
import { registerAuthTokenAccessor } from '@/lib/http/client';
import { defaultRefreshCoordinator } from '@/lib/http/refresh-queue';
import {
  buildCapabilities,
  type CapabilityMatrix,
} from '@/lib/rbac/capabilities';
import { decodeJwtScope, parseScopeString } from '@/lib/rbac/scope-parser';
import { stompManager } from '@/lib/realtime/stomp-client';
import type { UserResponse } from '@/types/api';

const SESSION_REFRESH_KEY = 'aiot_refresh_token';
const KIOSK_REFRESH_KEY = 'aiot_kiosk_refresh_token';
const AUTH_CHANNEL_NAME = 'aiot_auth_channel';
const AUTH_SENDER_ID = `tab-${Math.random().toString(36).slice(2)}-${Date.now()}`;

export function hasStoredKioskRefreshToken(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return Boolean(window.localStorage.getItem(KIOSK_REFRESH_KEY));
  } catch {
    return false;
  }
}

export interface AuthState {
  accessToken: string | null;
  refreshToken: string | null;
  user: UserResponse | null;
  capabilities: CapabilityMatrix;
  hydrated: boolean;
  isKioskSession: boolean;
  lastClearReason: 'logout' | 'expired' | null;
  setTokens: (
    accessToken: string,
    refreshToken: string,
    kioskMode?: boolean
  ) => void;
  setUser: (user: UserResponse | null) => void;
  clearSession: (reason?: 'logout' | 'expired') => void;
  hydrateFromStorage: (kioskMode?: boolean) => string | null;
}

const emptyCapabilities = buildCapabilities(parseScopeString(''));
let broadcastChannelAttached = false;

export const useAuthStore = create<AuthState>((set, get) => ({
  accessToken: null,
  refreshToken: null,
  user: null,
  capabilities: emptyCapabilities,
  hydrated: false,
  isKioskSession: false,
  lastClearReason: null,

  setTokens: (accessToken, refreshToken, kioskMode) => {
    const parsed = decodeJwtScope(accessToken);
    const capabilities = buildCapabilities(parsed);
    const effectiveKiosk = kioskMode ?? get().isKioskSession;

    if (typeof window !== 'undefined') {
      try {
        if (effectiveKiosk) {
          window.localStorage.setItem(KIOSK_REFRESH_KEY, refreshToken);
        } else {
          window.sessionStorage.setItem(SESSION_REFRESH_KEY, refreshToken);
        }
        if ('BroadcastChannel' in window) {
          const bc = new BroadcastChannel(AUTH_CHANNEL_NAME);
          bc.postMessage({
            type: 'TOKENS_UPDATED',
            senderId: AUTH_SENDER_ID,
            accessToken,
            refreshToken,
            isKioskSession: effectiveKiosk,
          });
          bc.close();
        }
      } catch {

      }
    }

    set({
      accessToken,
      refreshToken,
      capabilities,
      hydrated: true,
      isKioskSession: effectiveKiosk,
      lastClearReason: null,
    });
    stompManager.activate();
  },

  setUser: (user) => {
    set({ user });
    stompManager.refreshAlertSubscriptions();
  },

  clearSession: (reason = 'logout') => {
    const wasKiosk = get().isKioskSession;
    if (typeof window !== 'undefined') {
      try {
        if (wasKiosk) {
          window.localStorage.removeItem(KIOSK_REFRESH_KEY);
        } else {
          window.sessionStorage.removeItem(SESSION_REFRESH_KEY);
        }
        if ('BroadcastChannel' in window) {
          const bc = new BroadcastChannel(AUTH_CHANNEL_NAME);
          bc.postMessage({
            type: 'SESSION_CLEARED',
            senderId: AUTH_SENDER_ID,
            isKioskSession: wasKiosk,
          });
          bc.close();
        }
      } catch {

      }
    }
    stompManager.deactivate();
    set({
      accessToken: null,
      refreshToken: null,
      user: null,
      capabilities: emptyCapabilities,
      hydrated: true,
      isKioskSession: false,
      lastClearReason: reason,
    });
  },

  hydrateFromStorage: (kioskMode = false) => {
    if (typeof window === 'undefined') {
      set({ hydrated: true });
      return null;
    }

    if (!broadcastChannelAttached && 'BroadcastChannel' in window) {
      try {
        const bc = new BroadcastChannel(AUTH_CHANNEL_NAME);
        bc.onmessage = (event) => {
          const data = event.data;
          if (!data || typeof data !== 'object') return;
          if (data.senderId === AUTH_SENDER_ID) return;
          if (Boolean(data.isKioskSession) !== get().isKioskSession) return;
          if (
            data.type === 'TOKENS_UPDATED' &&
            typeof data.accessToken === 'string' &&
            typeof data.refreshToken === 'string'
          ) {
            const parsed = decodeJwtScope(data.accessToken);
            const capabilities = buildCapabilities(parsed);
            set({
              accessToken: data.accessToken,
              refreshToken: data.refreshToken,
              capabilities,
              hydrated: true,
              isKioskSession: Boolean(data.isKioskSession),
              lastClearReason: null,
            });
            stompManager.activate();
          } else if (data.type === 'SESSION_CLEARED') {
            stompManager.deactivate();
            set({
              accessToken: null,
              refreshToken: null,
              user: null,
              capabilities: emptyCapabilities,
              hydrated: true,
              isKioskSession: false,
              lastClearReason: 'logout',
            });
          }
        };
        broadcastChannelAttached = true;
      } catch {

      }
    }

    const storedRefresh = kioskMode
      ? window.localStorage.getItem(KIOSK_REFRESH_KEY)
      : window.sessionStorage.getItem(SESSION_REFRESH_KEY);

    if (storedRefresh && !get().refreshToken) {
      set({
        refreshToken: storedRefresh,
        hydrated: true,
        isKioskSession: kioskMode,
      });
      return storedRefresh;
    }
    set({ hydrated: true, isKioskSession: kioskMode || get().isKioskSession });
    return get().refreshToken;
  },
}));

registerAuthTokenAccessor({
  getAccessToken: () => useAuthStore.getState().accessToken,
  getRefreshToken: () => useAuthStore.getState().refreshToken,
  setTokens: (access, refresh) =>
    useAuthStore.getState().setTokens(access, refresh),
  clearSession: (reason) => useAuthStore.getState().clearSession(reason),
});

stompManager.configure(
  () => useAuthStore.getState().accessToken,
  () => useAuthStore.getState().capabilities.canViewAlerts,
  () => ({
    hasAllZones: useAuthStore.getState().capabilities.hasAllZones,
    assignedZones: useAuthStore.getState().user?.assignedZones ?? [],
  }),
  async () => {
    const currentRefresh = useAuthStore.getState().refreshToken;
    if (!currentRefresh) {
      useAuthStore.getState().clearSession('expired');
      return false;
    }
    try {
      const refreshed = await defaultRefreshCoordinator.executeRefresh(() =>
        authApi.refresh({ token: currentRefresh })
      );
      useAuthStore
        .getState()
        .setTokens(
          refreshed.token,
          refreshed.refreshToken,
          useAuthStore.getState().isKioskSession
        );
      return true;
    } catch {
      useAuthStore.getState().clearSession('expired');
      return false;
    }
  }
);
