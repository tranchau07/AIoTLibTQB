import type { ParsedScope } from './scope-parser';

export interface CapabilityMatrix {
  isAuthenticated: boolean;
  isAdmin: boolean;
  isLibrarian: boolean;
  isZoneManager: boolean;
  isMaintenance: boolean;
  isViewer: boolean;
  isUser: boolean;
  hasAllZones: boolean;
  canViewDashboard: boolean;
  canViewFloorplan: boolean;
  canViewRoomDetail: boolean;
  canViewRawTelemetry: boolean;
  canManageRooms: boolean;
  canEditFurniture: boolean;
  canDeleteRoom: boolean;
  canViewDevices: boolean;
  canManageDevices: boolean;
  canDeleteDevice: boolean;
  canViewAlerts: boolean;
  canAcknowledgeAlert: boolean;
  canResolveAlert: boolean;
  canManageAlertConfig: boolean;
  canManageUsers: boolean;
  canManageRoles: boolean;
}

function hasAnyAuthority(scope: ParsedScope, ...names: string[]): boolean {
  return names.some((n) => scope.authorities.has(n));
}

export function buildCapabilities(scope: ParsedScope): CapabilityMatrix {
  const isAuthenticated = scope.authorities.size > 0 || scope.username !== null;
  const isAdmin = hasAnyAuthority(scope, 'ADMIN');
  const isLibrarian = hasAnyAuthority(scope, 'LIBRARIAN');
  const isZoneManager = hasAnyAuthority(scope, 'ZONE_MANAGER');
  const isMaintenance = hasAnyAuthority(scope, 'MAINTENANCE');
  const isViewer = hasAnyAuthority(scope, 'VIEWER');
  const isUser = hasAnyAuthority(scope, 'USER');

  const canViewTelemetry = hasAnyAuthority(
    scope,
    'VIEW_ZONE_SUMMARY',
    'READ_SENSOR_DATA'
  );

  return {
    isAuthenticated,
    isAdmin,
    isLibrarian,
    isZoneManager,
    isMaintenance,
    isViewer,
    isUser,
    hasAllZones: hasAnyAuthority(scope, 'VIEW_ALL_ZONES'),
    canViewDashboard: canViewTelemetry,
    canViewFloorplan: canViewTelemetry,
    canViewRoomDetail: canViewTelemetry,
    canViewRawTelemetry: hasAnyAuthority(scope, 'READ_SENSOR_DETAIL'),
    canManageRooms: hasAnyAuthority(scope, 'MANAGE_ZONES'),
    canEditFurniture: hasAnyAuthority(scope, 'EDIT_FURNITURE', 'MANAGE_ZONES'),
    canDeleteRoom: isAdmin,
    canViewDevices: hasAnyAuthority(scope, 'VIEW_DEVICE_STATUS'),
    canManageDevices: hasAnyAuthority(scope, 'MANAGE_DEVICES'),
    canDeleteDevice: isAdmin,
    canViewAlerts: hasAnyAuthority(scope, 'VIEW_ALERTS'),
    canAcknowledgeAlert: hasAnyAuthority(scope, 'ACKNOWLEDGE_ALERT'),
    canResolveAlert: hasAnyAuthority(
      scope,
      'ACKNOWLEDGE_ALERT',
      'MANAGE_ALERT_CONFIG'
    ),
    canManageAlertConfig: hasAnyAuthority(scope, 'MANAGE_ALERT_CONFIG'),
    canManageUsers: hasAnyAuthority(scope, 'MANAGE_USERS'),
    canManageRoles: hasAnyAuthority(scope, 'MANAGE_ROLES'),
  };
}
