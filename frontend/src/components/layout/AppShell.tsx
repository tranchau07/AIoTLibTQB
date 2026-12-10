'use client';

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import {
  Building2,
  Cpu,
  KeyRound,
  LayoutDashboard,
  Map as MapIcon,
  Menu,
  MonitorPlay,
  PanelLeftClose,
  PanelLeftOpen,
  Radar,
  Settings,
  ShieldAlert,
  Table2,
  UserCircle2,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react';
import { authApi } from '@/features/auth/api';
import { useAuthStore } from '@/features/auth/store';
import { authKeys, useMyInfoQuery } from '@/features/auth/queries';
import { defaultRefreshCoordinator } from '@/lib/http/refresh-queue';
import { AlertBellPopover } from '@/features/alerts/components/AlertBellPopover';
import { useUnreadAlertsCountQuery } from '@/features/alerts/queries';
import { useAllDevicesQuery } from '@/features/devices/queries';
import { useI18n } from '@/i18n';
import { decodeJwtScope } from '@/lib/rbac/scope-parser';
import { upsertRealtimeAlertList } from '@/lib/realtime/stomp-client';
import {
  type AlertZoneScope,
  useGlobalAlertStream,
  useStompConnectionState,
} from '@/lib/realtime/use-room-stream';
import { Skeleton, StatusIndicator, useToast } from '@/components/ui/primitives';
import type { AlertResponse, UserResponse } from '@/types/api';

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  visible: boolean;
  exact?: boolean;
}

interface NavGroup {
  label: string;
  items: NavItem[];
}

const SIDEBAR_COLLAPSED_STORAGE_KEY = 'tqb_desktop_sidebar_collapsed';

function buildLoginRedirectUrl(
  pathname: string | null,
  reason?: 'session_expired'
): string {
  const params = new URLSearchParams();
  const search = typeof window !== 'undefined' ? window.location.search : '';
  const currentPath = `${pathname ?? ''}${search}`;
  if (
    currentPath &&
    currentPath !== '/' &&
    !currentPath.startsWith('/login')
  ) {
    params.set('next', currentPath);
  }
  if (reason === 'session_expired') {
    params.set('reason', 'session_expired');
  }
  const qs = params.toString();
  return qs ? `/login?${qs}` : '/login';
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const { t } = useI18n();
  const { playAlertChime } = useToast();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [desktopCollapsed, setDesktopCollapsed] = useState(false);
  const [realtimeAlerts, setRealtimeAlerts] = useState<AlertResponse[]>([]);
  const chimedAlertIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    try {
      if (window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === 'true') {
        setDesktopCollapsed(true);
      }
    } catch {

    }
  }, []);

  useEffect(() => {
    const onRequestCollapse = (ev: Event) => {
      const custom = ev as CustomEvent<{ collapsed?: boolean }>;
      if (typeof custom.detail?.collapsed === 'boolean') {
        setDesktopCollapsed(custom.detail.collapsed);
      }
    };
    window.addEventListener('tqb:sidebar-collapse', onRequestCollapse);
    return () =>
      window.removeEventListener('tqb:sidebar-collapse', onRequestCollapse);
  }, []);

  const toggleDesktopSidebar = useCallback(() => {
    setDesktopCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, String(next));
      } catch {

      }
      return next;
    });
  }, []);

  const hydrated = useAuthStore((s) => s.hydrated);
  const accessToken = useAuthStore((s) => s.accessToken);
  const refreshToken = useAuthStore((s) => s.refreshToken);
  const user = useAuthStore((s) => s.user);
  const capabilities = useAuthStore((s) => s.capabilities);
  const hydrateFromStorage = useAuthStore((s) => s.hydrateFromStorage);
  const setUser = useAuthStore((s) => s.setUser);

  const stompConnected = useStompConnectionState();

  useEffect(() => {
    let cancelled = false;
    const storedRefresh = hydrateFromStorage(false);
    const state = useAuthStore.getState();
    if (!state.accessToken && !storedRefresh) {
      router.replace(buildLoginRedirectUrl(pathname));
      return;
    }
    if (!state.accessToken && storedRefresh) {
      void defaultRefreshCoordinator
        .executeRefresh(() => authApi.refresh({ token: storedRefresh }))
        .then((res) => {
          if (!cancelled) {
            useAuthStore.getState().setTokens(res.token, res.refreshToken, false);
          }
        })
        .catch(() => {
          if (!cancelled) {
            useAuthStore.getState().clearSession('expired');
            router.replace(buildLoginRedirectUrl(pathname, 'session_expired'));
          }
        });
    }
    return () => {
      cancelled = true;
    };
  }, [hydrateFromStorage, pathname, router]);

  const jwtSubject = useMemo(() => {
    const sub = accessToken ? decodeJwtScope(accessToken).username : null;
    return sub && sub.trim().length > 0 ? sub : null;
  }, [accessToken]);

  const isMatchingSessionUser = useCallback(
    (candidate: UserResponse | null | undefined): candidate is UserResponse =>
      Boolean(
        accessToken &&
          candidate &&
          (!jwtSubject || candidate.username === jwtSubject)
      ),
    [accessToken, jwtSubject]
  );

  const hasSessionToken = Boolean(accessToken);
  const myInfoQuery = useMyInfoQuery(hasSessionToken);

  const lastNonNullSessionRef = useRef<{
    token: string | null;
    subject: string | null;
  }>({
    token: accessToken,
    subject: jwtSubject,
  });
  const evictedStaleForTokenRef = useRef<string | null>(null);
  const evictedScopeCacheForTokenRef = useRef<string | null>(null);

  useEffect(() => {
    if (!accessToken) {
      evictedStaleForTokenRef.current = null;
      evictedScopeCacheForTokenRef.current = null;
      chimedAlertIdsRef.current.clear();
      setRealtimeAlerts([]);
      if (lastNonNullSessionRef.current.token !== null) {
        lastNonNullSessionRef.current = { token: null, subject: null };
        queryClient.clear();
      } else {
        queryClient.removeQueries({ queryKey: ['alerts'] });
        queryClient.removeQueries({ queryKey: ['devices'] });
      }
      return;
    }

    const prevSession = lastNonNullSessionRef.current;
    const tokenChanged = prevSession.token !== accessToken;
    const sessionSwitchedInPlace =
      tokenChanged &&
      prevSession.token !== null &&
      (prevSession.subject !== jwtSubject || !jwtSubject);
    const hasMismatchedMyInfo = Boolean(
      myInfoQuery.data && !isMatchingSessionUser(myInfoQuery.data)
    );

    lastNonNullSessionRef.current = { token: accessToken, subject: jwtSubject };

    if (user && (!isMatchingSessionUser(user) || sessionSwitchedInPlace)) {
      setUser(null);
    }

    if (
      sessionSwitchedInPlace ||
      (hasMismatchedMyInfo && evictedStaleForTokenRef.current !== accessToken)
    ) {
      chimedAlertIdsRef.current.clear();
      setRealtimeAlerts([]);
      const shouldResetMyInfo =
        sessionSwitchedInPlace || !myInfoQuery.isFetching;
      if (shouldResetMyInfo) {
        evictedStaleForTokenRef.current = accessToken;
        void queryClient.resetQueries({ queryKey: authKeys.myInfo });
      }
      if (
        sessionSwitchedInPlace ||
        evictedScopeCacheForTokenRef.current !== accessToken
      ) {
        evictedScopeCacheForTokenRef.current = accessToken;
        if (sessionSwitchedInPlace) {
          queryClient.removeQueries({ type: 'inactive' });
          void queryClient.resetQueries({
            type: 'active',
            predicate: (q) => q.queryKey[0] !== 'auth',
          });
        } else {
          queryClient.removeQueries({ queryKey: ['alerts'], type: 'inactive' });
          void queryClient.resetQueries({
            queryKey: ['alerts'],
            type: 'active',
            predicate: (q) => q.state.fetchStatus !== 'fetching',
          });
          queryClient.removeQueries({ queryKey: ['devices'], type: 'inactive' });
          void queryClient.resetQueries({
            queryKey: ['devices'],
            type: 'active',
            predicate: (q) => q.state.fetchStatus !== 'fetching',
          });
        }
      }
    }
  }, [
    accessToken,
    jwtSubject,
    isMatchingSessionUser,
    myInfoQuery.data,
    myInfoQuery.isFetching,
    user,
    setUser,
    queryClient,
  ]);

  useEffect(() => {
    if (isMatchingSessionUser(myInfoQuery.data)) {
      setUser(myInfoQuery.data);
    }
  }, [isMatchingSessionUser, myInfoQuery.data, setUser]);

  useEffect(() => {
    return () => {
      if (!useAuthStore.getState().accessToken) {
        queryClient.removeQueries({ queryKey: authKeys.myInfo });
        queryClient.removeQueries({ queryKey: ['alerts'] });
        queryClient.removeQueries({ queryKey: ['devices'] });
      }
    };
  }, [queryClient]);

  useEffect(() => {
    if (hydrated && !accessToken && !refreshToken) {
      const clearReason = useAuthStore.getState().lastClearReason;
      router.replace(
        buildLoginRedirectUrl(
          pathname,
          clearReason === 'expired' ? 'session_expired' : undefined
        )
      );
    }
  }, [hydrated, accessToken, refreshToken, pathname, router]);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  const unreadAlertsQuery = useUnreadAlertsCountQuery(
    Boolean(accessToken && capabilities.canViewAlerts),
    stompConnected ? false : 15000
  );

  const handleIncomingAlert = useCallback(
    (alert: AlertResponse) => {
      if (
        alert.id &&
        alert.status === 'FIRING' &&
        !alert.sensorRecovered &&
        !alert.assignedTo &&
        !chimedAlertIdsRef.current.has(alert.id)
      ) {
        if (chimedAlertIdsRef.current.size >= 500) {
          const oldest = chimedAlertIdsRef.current.values().next().value;
          if (oldest !== undefined) {
            chimedAlertIdsRef.current.delete(oldest);
          }
        }
        chimedAlertIdsRef.current.add(alert.id);
        playAlertChime();
      } else if (alert.id && alert.status === 'RESOLVED') {
        chimedAlertIdsRef.current.delete(alert.id);
      }

      setRealtimeAlerts((prev) =>
        upsertRealtimeAlertList(prev, alert, {
          sortBy: 'severity',
          direction: 'DESC',
          maxSize: 50,
        })
      );
    },
    [playAlertChime]
  );

  const hasMismatchedMyInfo = Boolean(
    myInfoQuery.data && !isMatchingSessionUser(myInfoQuery.data)
  );
  const validatedMyInfo = isMatchingSessionUser(myInfoQuery.data)
    ? myInfoQuery.data
    : null;
  const validatedStoreUser = isMatchingSessionUser(user) ? user : null;
  const effectiveUser = validatedMyInfo ?? validatedStoreUser;
  const hasAllZones = capabilities.hasAllZones;
  const assignedZones = effectiveUser?.assignedZones;

  const shouldLoadScopeDevices = Boolean(
    accessToken &&
      capabilities.canViewAlerts &&
      !hasAllZones &&
      assignedZones &&
      assignedZones.length > 0 &&
      capabilities.canViewDevices
  );
  const scopeDevicesQuery = useAllDevicesQuery({}, shouldLoadScopeDevices);

  const { allowedRoomIds, allowedDeviceIds } = useMemo(() => {
    const rooms = new Set<string>();
    const devices = new Set<string>();
    if (!assignedZones || assignedZones.length === 0) {
      return { allowedRoomIds: rooms, allowedDeviceIds: devices };
    }
    const assignedZoneSet = new Set(assignedZones);
    for (const device of scopeDevicesQuery.data?.content ?? []) {
      if (device.zoneId && assignedZoneSet.has(device.zoneId)) {
        devices.add(device.id);
        if (device.roomId) {
          rooms.add(device.roomId);
        }
      }
    }
    return { allowedRoomIds: rooms, allowedDeviceIds: devices };
  }, [assignedZones, scopeDevicesQuery.data]);

  const alertZoneScope = useMemo<AlertZoneScope>(
    () => ({
      hasAllZones,
      assignedZones,
      allowedRoomIds,
      allowedDeviceIds,
    }),
    [hasAllZones, assignedZones, allowedRoomIds, allowedDeviceIds]
  );

  useGlobalAlertStream(
    Boolean(accessToken && capabilities.canViewAlerts),
    handleIncomingAlert,
    alertZoneScope
  );

  const navGroups: NavGroup[] = useMemo(
    () => [
      {
        label: t.nav.groups.monitoring,
        items: [
          {
            href: '/dashboard',
            label: t.nav.items.dashboard,
            icon: LayoutDashboard,
            visible: true,
          },
          {
            href: '/floorplan',
            label: t.nav.items.floorplan,
            icon: MapIcon,
            visible: true,
          },
          {
            href: '/alerts',
            label: t.nav.items.alerts,
            icon: ShieldAlert,
            visible: capabilities.canViewAlerts,
          },
          {
            href: '/telemetry-explorer',
            label: t.nav.items.telemetry,
            icon: Table2,
            visible: capabilities.canViewRawTelemetry,
          },
        ],
      },
      {
        label: t.nav.groups.operations,
        items: [
          {
            href: '/admin/rooms',
            label: t.nav.items.rooms,
            icon: Building2,
            visible: capabilities.canManageRooms,
          },
          {
            href: '/admin/devices',
            label: t.nav.items.devices,
            icon: Cpu,
            visible: capabilities.canViewDevices,
            exact: true,
          },
          {
            href: '/admin/devices/discovery',
            label: t.nav.items.discovery,
            icon: Radar,
            visible: capabilities.canManageDevices,
          },
        ],
      },
      {
        label: t.nav.groups.admin,
        items: [
          {
            href: '/admin/users',
            label: t.nav.items.users,
            icon: Users,
            visible: capabilities.canManageUsers,
          },
          {
            href: '/admin/roles',
            label: t.nav.items.roles,
            icon: KeyRound,
            visible: capabilities.canManageRoles,
          },
        ],
      },
      {
        label: t.nav.groups.other,
        items: [
          {
            href: '/kiosk',
            label: t.nav.items.kiosk,
            icon: MonitorPlay,
            visible: true,
          },
          {
            href: '/settings',
            label: t.nav.items.settings,
            icon: Settings,
            visible: true,
          },
        ],
      },
    ],
    [capabilities, t]
  );

  const isActive = useCallback(
    (item: NavItem) => {
      if (!pathname) return false;
      if (pathname === item.href) return true;
      if (item.exact) {
        return (
          pathname.startsWith(`${item.href}/`) &&
          !pathname.startsWith(`${item.href}/discovery`)
        );
      }
      return pathname.startsWith(`${item.href}/`);
    },
    [pathname]
  );

  if (!hydrated || !accessToken) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-page p-8">
        <div className="w-full max-w-md space-y-3">
          <Skeleton className="h-6 w-40" />
          <Skeleton className="h-28 w-full" />
        </div>
      </div>
    );
  }

  const unreadCount = hasMismatchedMyInfo ? 0 : unreadAlertsQuery.data ?? 0;
  const initials = (effectiveUser?.username?.[0] ?? '?').toUpperCase();

  const sidebar = (
    <div className="flex h-full flex-col bg-page">
      <div className="flex h-14 items-center px-4">
        <Link href="/dashboard" className="flex items-center gap-2.5">
          <span className="flex h-7 w-7 items-center justify-center rounded-control bg-primary text-caption font-semibold text-white">
            TQB
          </span>
          <span className="leading-tight">
            <span className="block text-body font-semibold text-ink">
              {t.common.appName}
            </span>
            <span className="block text-caption text-ink-muted">
              {t.common.libraryName}
            </span>
          </span>
        </Link>
      </div>

      <nav
        aria-label={t.nav.ariaLabel}
        className="flex-1 overflow-y-auto px-3 pb-4 pt-2"
      >
        {navGroups.map((group) => {
          const items = group.items.filter((i) => i.visible);
          if (items.length === 0) return null;
          return (
            <div key={group.label} className="mb-4">
              <p className="mb-1 px-3 text-caption font-medium text-ink-muted">
                {group.label}
              </p>
              <ul className="space-y-1">
                {items.map((item) => {
                  const active = isActive(item);
                  const Icon = item.icon;
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        aria-current={active ? 'page' : undefined}
                        className={`flex h-9 items-center gap-2 rounded-control px-3 text-body font-medium transition-colors ${
                          active
                            ? 'bg-primary-soft text-primary'
                            : 'text-ink-muted hover:bg-surface hover:text-ink'
                        }`}
                      >
                        <Icon
                          size={16}
                          strokeWidth={1.5}
                          className={`shrink-0 ${
                            active ? 'text-primary' : 'text-ink-muted'
                          }`}
                          aria-hidden="true"
                        />
                        <span className="flex-1 truncate">{item.label}</span>
                        {item.href === '/alerts' && unreadCount > 0 && (
                          <span className="rounded-badge bg-status-danger-bg px-1.5 py-0.5 text-caption font-medium tabular-nums text-status-danger">
                            {unreadCount}
                          </span>
                        )}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>

      <div className="border-t border-border-base p-3">
        <Link
          href="/profile"
          className={`flex items-center gap-2.5 rounded-control p-2 transition-colors ${
            pathname === '/profile'
              ? 'bg-primary-soft text-primary'
              : 'hover:bg-surface'
          }`}
        >
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-border-base text-caption font-semibold text-ink">
            {initials}
          </span>
          <span className="min-w-0 flex-1 leading-tight">
            <span className="block truncate text-body font-medium text-ink">
              {effectiveUser?.username ?? t.common.loading}
            </span>
            <span className="block truncate text-caption text-ink-muted">
              {effectiveUser?.assignedZones &&
              effectiveUser.assignedZones.length > 0
                ? t.nav.zonesSummary(effectiveUser.assignedZones.join(', '))
                : t.nav.accountSubtitle}
            </span>
          </span>
          <UserCircle2
            size={16}
            strokeWidth={1.5}
            className="shrink-0 text-ink-muted"
            aria-hidden="true"
          />
        </Link>
      </div>
    </div>
  );

  return (
    <div
      data-sidebar-collapsed={desktopCollapsed ? 'true' : 'false'}
      className="flex min-h-screen bg-page text-ink"
    >

      <aside
        aria-label={t.nav.ariaLabel}
        aria-hidden={desktopCollapsed}
        data-testid="desktop-sidebar"
        data-collapsed={desktopCollapsed ? 'true' : 'false'}
        className={`sticky top-0 hidden h-screen shrink-0 overflow-hidden bg-page transition-[width,opacity] duration-200 ease-in-out lg:block ${
          desktopCollapsed
            ? 'invisible pointer-events-none w-0 border-r-0 opacity-0'
            : 'visible w-[232px] border-r border-border-base opacity-100'
        }`}
      >
        <div className="h-full w-[232px]">{sidebar}</div>
      </aside>

      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 lg:hidden"
          role="dialog"
          aria-modal="true"
        >
          <div
            className="absolute inset-0 bg-ink/30"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="absolute inset-y-0 left-0 w-[232px] border-r border-border-base bg-page shadow-overlay">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="btn-icon absolute right-2 top-3"
              aria-label={t.common.closeMenu}
            >
              <X size={16} strokeWidth={1.5} aria-hidden="true" />
            </button>
            {sidebar}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">

        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-border-base bg-surface px-6">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="btn-icon lg:hidden"
              aria-label={t.common.openMenu}
            >
              <Menu size={16} strokeWidth={1.5} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={toggleDesktopSidebar}
              data-testid="desktop-sidebar-toggle"
              aria-expanded={!desktopCollapsed}
              aria-label={
                desktopCollapsed
                  ? t.nav.expandSidebar
                  : t.nav.collapseSidebar
              }
              title={
                desktopCollapsed
                  ? t.nav.expandSidebar
                  : t.nav.collapseSidebar
              }
              className="btn-icon hidden lg:inline-flex"
            >
              {desktopCollapsed ? (
                <PanelLeftOpen size={16} strokeWidth={1.5} aria-hidden="true" />
              ) : (
                <PanelLeftClose size={16} strokeWidth={1.5} aria-hidden="true" />
              )}
            </button>
          </div>

          <div className="flex items-center gap-4">
            <span role="status" aria-live="polite" data-testid="topbar-connection-status">
              <StatusIndicator
                tone={stompConnected ? 'ok' : 'warn'}
                label={stompConnected ? t.common.realtime : t.common.reconnecting}
              />
            </span>

            {capabilities.canViewAlerts && (
              <AlertBellPopover
                unreadCount={unreadCount}
                realtimeAlerts={hasMismatchedMyInfo ? [] : realtimeAlerts}
                onAlertUpdated={handleIncomingAlert}
                canViewAlerts={capabilities.canViewAlerts}
                canAcknowledgeAlert={capabilities.canAcknowledgeAlert}
                canResolveAlert={capabilities.canResolveAlert}
                canViewDevices={capabilities.canViewDevices}
              />
            )}
          </div>
        </header>

        <main
          className={
            pathname?.startsWith('/floorplan')
              ? 'flex-1 p-4'
              : 'flex-1 p-6'
          }
        >
          {children}
        </main>
      </div>
    </div>
  );
}
