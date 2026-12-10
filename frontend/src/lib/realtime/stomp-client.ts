import { Client, IMessage, StompSubscription } from '@stomp/stompjs';
import { ENV } from '@/config/env';
import { decodeJwtScope } from '@/lib/rbac/scope-parser';
import type { AlertResponse, TelemetryResponse } from '@/types/api';

const BASE_RECONNECT_DELAY_MS = 5000;
const MAX_RECONNECT_DELAY_MS = 30000;
const MAX_AUTH_REFRESH_ATTEMPTS = 2;
const AUTH_ERROR_PATTERN =
  /401|unauthoriz|unauthenticat|expired|invalid.*token|jwt|token/i;

function extractTokenIdentityKey(token: string | null): string | null {
  if (!token) return null;
  const parsed = decodeJwtScope(token);
  if (!parsed.username && parsed.authorities.size === 0) {
    return null;
  }
  const sortedAuths = Array.from(parsed.authorities).sort().join(',');
  return `${parsed.username ?? ''}|${sortedAuths}`;
}

export function mergeRealtimeTelemetry(
  current: TelemetryResponse | null | undefined,
  incoming: TelemetryResponse
): TelemetryResponse {
  if (!current || !current.timestamp) {
    return incoming;
  }
  const currentMs = new Date(current.timestamp).getTime();
  const incomingMs = new Date(incoming.timestamp).getTime();
  if (Number.isNaN(incomingMs) && !Number.isNaN(currentMs)) {
    return current;
  }
  if (!Number.isNaN(currentMs) && !Number.isNaN(incomingMs) && incomingMs < currentMs) {
    return current;
  }
  return incoming;
}

export interface UpsertRealtimeAlertOptions {
  sortBy?: 'startedAt' | 'severity';
  direction?: 'ASC' | 'DESC';
  maxSize?: number;
}

const SEVERITY_WEIGHT: Record<string, number> = {
  CRITICAL: 4,
  HIGH: 3,
  MEDIUM: 2,
  LOW: 1,
};

function resolveAlertSeverityWeight(alert: AlertResponse): number {
  if (
    typeof alert.severityRank === 'number' &&
    !Number.isNaN(alert.severityRank)
  ) {
    return alert.severityRank;
  }
  return alert.severity ? (SEVERITY_WEIGHT[alert.severity] ?? 0) : 0;
}

function getStartedAtMs(alert: AlertResponse): number {
  const ms = new Date(alert.startedAt).getTime();
  return Number.isNaN(ms) ? 0 : ms;
}

export function upsertRealtimeAlertList(
  currentList: readonly AlertResponse[],
  incoming: AlertResponse,
  options?: UpsertRealtimeAlertOptions
): AlertResponse[] {
  const index = currentList.findIndex((a) => a.id === incoming.id);
  const updated =
    index === -1
      ? [incoming, ...currentList]
      : currentList.map((item, idx) => (idx === index ? incoming : item));

  if (options?.sortBy === 'severity') {
    const dir = options.direction === 'ASC' ? 1 : -1;
    updated.sort((a, b) => {
      const rankDiff =
        resolveAlertSeverityWeight(a) - resolveAlertSeverityWeight(b);
      if (rankDiff !== 0) {
        return dir * rankDiff;
      }
      return getStartedAtMs(b) - getStartedAtMs(a);
    });
  } else if (options?.sortBy === 'startedAt') {
    const dir = options.direction === 'ASC' ? 1 : -1;
    updated.sort((a, b) => dir * (getStartedAtMs(a) - getStartedAtMs(b)));
  }

  if (
    typeof options?.maxSize === 'number' &&
    options.maxSize > 0 &&
    updated.length > options.maxSize
  ) {
    return updated.slice(0, options.maxSize);
  }
  return updated;
}

export interface AlertSubscriptionTarget {
  hasAllZones: boolean;
  assignedZones: readonly string[];
}

export type ConnectionListener = (connected: boolean) => void;
export type ReconnectListener = () => void;
export type AlertListener = (alert: AlertResponse) => void;
export type RoomTelemetryListener = (data: TelemetryResponse) => void;
export type AuthRefreshHandler = () => Promise<boolean>;

export class AiotStompManager {
  private client: Client | null = null;
  private connected = false;
  private allowPublicKiosk = false;
  private connectedWithToken = false;
  private connectedIdentityKey: string | null = null;
  private isDeactivating = false;
  private hasConnectedOnce = false;
  private consecutiveErrors = 0;
  private authRefreshAttempts = 0;
  private isRefreshingAuth = false;
  private tokenGetter: () => string | null = () => null;
  private canSubscribeAlertsGetter: () => boolean = () => false;
  private alertTargetGetter: () => AlertSubscriptionTarget = () => ({
    hasAllZones: false,
    assignedZones: [],
  });
  private authRefreshHandler: AuthRefreshHandler | null = null;

  private connectionListeners = new Set<ConnectionListener>();
  private reconnectListeners = new Set<ReconnectListener>();
  private alertListeners = new Set<AlertListener>();
  private roomListeners = new Map<string, Set<RoomTelemetryListener>>();
  private activeRoomSubs = new Map<string, StompSubscription>();
  private alertSubs: StompSubscription[] = [];
  private subscribedAlertSignature = '';

  public configure(
    getAccessToken: () => string | null,
    canSubscribeAlerts: () => boolean,
    getAlertTarget: () => AlertSubscriptionTarget = () => ({
      hasAllZones: false,
      assignedZones: [],
    }),
    onAuthError?: AuthRefreshHandler
  ): void {
    this.tokenGetter = getAccessToken;
    this.canSubscribeAlertsGetter = canSubscribeAlerts;
    this.alertTargetGetter = getAlertTarget;
    this.authRefreshHandler = onAuthError ?? null;
  }

  public activate(allowPublicKiosk = false): void {
    if (typeof window === 'undefined') return;
    const token = this.tokenGetter();
    if (!token && !allowPublicKiosk) return;

    this.allowPublicKiosk = allowPublicKiosk;
    const hasToken = Boolean(token);
    const nextIdentityKey = extractTokenIdentityKey(token);

    if (this.client?.active) {
      const identityChanged =
        nextIdentityKey !== null &&
        this.connectedIdentityKey !== null &&
        nextIdentityKey !== this.connectedIdentityKey;
      if (this.connectedWithToken !== hasToken || identityChanged) {
        this.deactivate();
      } else {
        this.connectedIdentityKey = nextIdentityKey ?? this.connectedIdentityKey;
        this.client.connectHeaders = hasToken
          ? { Authorization: `Bearer ${token}` }
          : { 'X-Public-Kiosk': 'true' };
        if (this.connected) {
          this.refreshAlertSubscriptions();
        }
        return;
      }
    }

    this.connectedWithToken = hasToken;
    this.connectedIdentityKey = nextIdentityKey;

    const clientRef: Client = new Client({
      brokerURL: ENV.WS_URL,
      reconnectDelay: BASE_RECONNECT_DELAY_MS,
      heartbeatIncoming: 10000,
      heartbeatOutgoing: 10000,
      beforeConnect: () => {
        if (this.isDeactivating || this.client !== clientRef) return;
        const latestToken = this.tokenGetter();
        if (latestToken) {
          this.connectedWithToken = true;
          this.connectedIdentityKey =
            extractTokenIdentityKey(latestToken) ?? this.connectedIdentityKey;
          clientRef.connectHeaders = {
            Authorization: `Bearer ${latestToken}`,
          };
        } else if (this.allowPublicKiosk) {
          this.connectedWithToken = false;
          this.connectedIdentityKey = null;
          clientRef.connectHeaders = {
            'X-Public-Kiosk': 'true',
          };
        } else {
          this.connectedWithToken = false;
          this.connectedIdentityKey = null;
          clientRef.connectHeaders = {};
        }
      },
      onConnect: () => {
        if (this.isDeactivating || this.client !== clientRef) return;
        this.consecutiveErrors = 0;
        this.authRefreshAttempts = 0;
        clientRef.reconnectDelay = BASE_RECONNECT_DELAY_MS;
        const wasReconnect = this.hasConnectedOnce;
        this.hasConnectedOnce = true;
        this.setConnected(true);
        this.resubscribeAll();
        if (wasReconnect) {
          this.reconnectListeners.forEach((cb) => cb());
        }
      },
      onWebSocketClose: () => {
        if (this.isDeactivating || this.client !== clientRef) return;
        this.setConnected(false);
        this.applyReconnectBackoff();
      },
      onStompError: (frame) => {
        if (this.isDeactivating || this.client !== clientRef) return;
        const headerMsg = frame.headers['message'] || '';
        const bodyMsg = typeof frame.body === 'string' ? frame.body : '';
        console.warn('[STOMP] Broker error:', headerMsg || 'Unknown error');
        this.setConnected(false);
        this.applyReconnectBackoff();
        if (
          AUTH_ERROR_PATTERN.test(`${headerMsg} ${bodyMsg}`) &&
          this.authRefreshAttempts < MAX_AUTH_REFRESH_ATTEMPTS
        ) {
          this.handleStompAuthError();
        }
      },
    });

    this.client = clientRef;
    clientRef.activate();
  }

  public deactivate(): void {
    this.isDeactivating = true;
    const prevClient = this.client;
    this.client = null;
    this.clearAlertSubscriptions();
    this.clearRoomSubscriptions();
    this.allowPublicKiosk = false;
    this.connectedWithToken = false;
    this.connectedIdentityKey = null;
    this.hasConnectedOnce = false;
    this.consecutiveErrors = 0;
    this.authRefreshAttempts = 0;
    this.isRefreshingAuth = false;
    if (prevClient) {
      void prevClient.deactivate();
    }
    this.setConnected(false);
    this.isDeactivating = false;
  }

  public isConnected(): boolean {
    return this.connected;
  }

  public getListenerDiagnostics(): {
    connectionListenersCount: number;
    alertListenersCount: number;
    roomChannelCount: number;
    roomListenersCount: number;
    activeRoomSubsCount: number;
    hasAlertSub: boolean;
  } {
    let totalRoomListeners = 0;
    for (const set of this.roomListeners.values()) {
      totalRoomListeners += set.size;
    }
    return {
      connectionListenersCount: this.connectionListeners.size,
      alertListenersCount: this.alertListeners.size,
      roomChannelCount: this.roomListeners.size,
      roomListenersCount: totalRoomListeners,
      activeRoomSubsCount: this.activeRoomSubs.size,
      hasAlertSub: this.alertSubs.length > 0,
    };
  }

  public onConnectionChange(listener: ConnectionListener): () => void {
    this.connectionListeners.add(listener);
    listener(this.connected);
    return () => {
      this.connectionListeners.delete(listener);
    };
  }

  public onReconnect(listener: ReconnectListener): () => void {
    this.reconnectListeners.add(listener);
    return () => {
      this.reconnectListeners.delete(listener);
    };
  }

  public onAlert(listener: AlertListener): () => void {
    this.alertListeners.add(listener);
    this.ensureAlertSubscription();
    return () => {
      this.alertListeners.delete(listener);
      if (this.alertListeners.size === 0) {
        this.clearAlertSubscriptions();
      }
    };
  }

  public subscribeRoom(
    roomId: string,
    listener: RoomTelemetryListener
  ): () => void {
    if (!roomId) return () => {};
    let set = this.roomListeners.get(roomId);
    if (!set) {
      set = new Set();
      this.roomListeners.set(roomId, set);
    }
    set.add(listener);
    this.ensureRoomSubscription(roomId);

    return () => {
      const currentSet = this.roomListeners.get(roomId);
      if (!currentSet) return;
      currentSet.delete(listener);
      if (currentSet.size === 0) {
        this.roomListeners.delete(roomId);
        const sub = this.activeRoomSubs.get(roomId);
        if (sub) {
          try {
            sub.unsubscribe();
          } catch {

          }
          this.activeRoomSubs.delete(roomId);
        }
      }
    };
  }

  public refreshAlertSubscriptions(): void {
    if (!this.connected || !this.client) return;
    if (this.alertListeners.size === 0) {
      this.clearAlertSubscriptions();
      return;
    }
    const { signature } = this.resolveAlertTopics();
    if (signature === this.subscribedAlertSignature && this.alertSubs.length > 0) {
      return;
    }
    this.clearAlertSubscriptions();
    this.ensureAlertSubscription();
  }

  private applyReconnectBackoff(): void {
    this.consecutiveErrors += 1;
    if (!this.client) return;
    const exponent = Math.min(this.consecutiveErrors - 1, 3);
    const delay = Math.min(
      MAX_RECONNECT_DELAY_MS,
      BASE_RECONNECT_DELAY_MS * Math.pow(2, exponent)
    );
    this.client.reconnectDelay = delay;
  }

  private handleStompAuthError(): void {
    if (
      !this.connectedWithToken ||
      !this.authRefreshHandler ||
      this.isRefreshingAuth ||
      this.authRefreshAttempts >= MAX_AUTH_REFRESH_ATTEMPTS
    ) {
      return;
    }
    this.authRefreshAttempts += 1;
    this.isRefreshingAuth = true;
    const handler = this.authRefreshHandler;
    void handler()
      .then((refreshed) => {
        if (refreshed) {
          this.consecutiveErrors = 0;
          const nextToken = this.tokenGetter();
          if (this.client && nextToken) {
            this.client.reconnectDelay = BASE_RECONNECT_DELAY_MS;
            this.client.connectHeaders = {
              Authorization: `Bearer ${nextToken}`,
            };
          }
        } else {
          this.deactivate();
        }
      })
      .catch(() => {
        this.deactivate();
      })
      .finally(() => {
        this.isRefreshingAuth = false;
      });
  }

  private setConnected(state: boolean): void {
    this.connected = state;
    this.connectionListeners.forEach((cb) => cb(state));
  }

  private resubscribeAll(): void {
    this.clearAlertSubscriptions();
    this.clearRoomSubscriptions();
    if (this.alertListeners.size > 0) {
      this.ensureAlertSubscription();
    }
    for (const roomId of this.roomListeners.keys()) {
      this.ensureRoomSubscription(roomId);
    }
  }

  private clearRoomSubscriptions(): void {
    this.activeRoomSubs.forEach((sub) => {
      try {
        sub.unsubscribe();
      } catch {

      }
    });
    this.activeRoomSubs.clear();
  }

  private clearAlertSubscriptions(): void {
    for (const sub of this.alertSubs) {
      try {
        sub.unsubscribe();
      } catch {

      }
    }
    this.alertSubs = [];
    this.subscribedAlertSignature = '';
  }

  private resolveAlertTopics(): { signature: string; topics: string[] } {
    const target = this.alertTargetGetter();
    if (target.hasAllZones) {
      return { signature: 'ALL', topics: ['/topic/alerts'] };
    }
    const uniqueZones = Array.from(
      new Set(
        (target.assignedZones ?? [])
          .map((z) => z.trim())
          .filter(Boolean)
      )
    ).sort();
    return {
      signature: uniqueZones.join(','),
      topics: uniqueZones.map(
        (zoneId) => `/topic/zones/${encodeURIComponent(zoneId)}/alerts`
      ),
    };
  }

  private ensureAlertSubscription(): void {
    if (
      !this.connected ||
      !this.client ||
      this.alertSubs.length > 0 ||
      !this.tokenGetter() ||
      !this.canSubscribeAlertsGetter()
    ) {
      return;
    }
    const { signature, topics } = this.resolveAlertTopics();
    if (topics.length === 0) {
      this.subscribedAlertSignature = signature;
      return;
    }
    this.subscribedAlertSignature = signature;
    for (const topic of topics) {
      const sub = this.client.subscribe(topic, (msg: IMessage) => {
        try {
          const parsed = JSON.parse(msg.body) as AlertResponse;
          this.alertListeners.forEach((cb) => cb(parsed));
        } catch {

        }
      });
      this.alertSubs.push(sub);
    }
  }

  private ensureRoomSubscription(roomId: string): void {
    if (!this.connected || !this.client || this.activeRoomSubs.has(roomId)) {
      return;
    }
    const topic = this.connectedWithToken
      ? `/topic/rooms/${roomId}/telemetry`
      : `/topic/public/rooms/${roomId}/telemetry`;

    const sub = this.client.subscribe(topic, (msg: IMessage) => {
      try {
        const parsed = JSON.parse(msg.body) as TelemetryResponse;
        const listeners = this.roomListeners.get(roomId);
        listeners?.forEach((cb) => cb(parsed));
      } catch {

      }
    });
    this.activeRoomSubs.set(roomId, sub);
  }
}

export const stompManager = new AiotStompManager();
