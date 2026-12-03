import { describe, expect, it } from 'vitest';
import { buildCapabilities } from '../capabilities';
import { parseScopeString } from '../scope-parser';

describe('buildCapabilities (permission-based RBAC without role fallbacks)', () => {
  it('grants zero operational capabilities to bare role names without permissions', () => {
    const bareAdmin = buildCapabilities(parseScopeString('ADMIN', 'bare_admin'));

    expect(bareAdmin.isAuthenticated).toBe(true);
    expect(bareAdmin.isAdmin).toBe(true);
    expect(bareAdmin.hasAllZones).toBe(false);
    expect(bareAdmin.canViewDashboard).toBe(false);
    expect(bareAdmin.canViewRawTelemetry).toBe(false);
    expect(bareAdmin.canManageRooms).toBe(false);
    expect(bareAdmin.canEditFurniture).toBe(false);
    expect(bareAdmin.canViewDevices).toBe(false);
    expect(bareAdmin.canManageDevices).toBe(false);
    expect(bareAdmin.canViewAlerts).toBe(false);
    expect(bareAdmin.canAcknowledgeAlert).toBe(false);
    expect(bareAdmin.canResolveAlert).toBe(false);
    expect(bareAdmin.canManageUsers).toBe(false);
    expect(bareAdmin.canManageRoles).toBe(false);
  });

  it('derives capabilities cleanly for LIBRARIAN with MANAGE_ZONES, VIEW_ALL_ZONES, EDIT_FURNITURE', () => {
    const librarian = buildCapabilities(
      parseScopeString(
        'LIBRARIAN READ_SENSOR_DATA READ_SENSOR_DETAIL VIEW_ALERTS ACKNOWLEDGE_ALERT MANAGE_ALERT_CONFIG VIEW_DEVICE_STATUS MANAGE_ZONES VIEW_ZONE_SUMMARY VIEW_ALL_ZONES EDIT_FURNITURE',
        'thuthu'
      )
    );

    expect(librarian.hasAllZones).toBe(true);
    expect(librarian.canViewDashboard).toBe(true);
    expect(librarian.canViewRawTelemetry).toBe(true);
    expect(librarian.canManageRooms).toBe(true);
    expect(librarian.canEditFurniture).toBe(true);
    expect(librarian.canDeleteRoom).toBe(false);
    expect(librarian.canViewDevices).toBe(true);
    expect(librarian.canManageDevices).toBe(false);
    expect(librarian.canManageUsers).toBe(false);
    expect(librarian.canManageRoles).toBe(false);
  });

  it('allows MAINTENANCE to edit furniture and view device status without raw telemetry or full-zone access', () => {
    const maint = buildCapabilities(
      parseScopeString(
        'MAINTENANCE READ_SENSOR_DATA VIEW_ALERTS ACKNOWLEDGE_ALERT VIEW_DEVICE_STATUS VIEW_ZONE_SUMMARY EDIT_FURNITURE',
        'ktv'
      )
    );

    expect(maint.hasAllZones).toBe(false);
    expect(maint.canEditFurniture).toBe(true);
    expect(maint.canManageRooms).toBe(false);
    expect(maint.canViewDevices).toBe(true);
    expect(maint.canManageDevices).toBe(false);
    expect(maint.canViewRawTelemetry).toBe(false);
    expect(maint.canAcknowledgeAlert).toBe(true);
  });

  it('allows USER with READ_SENSOR_DATA + VIEW_ZONE_SUMMARY onto floorplan/rooms while blocking raw telemetry', () => {
    const userCaps = buildCapabilities(
      parseScopeString('USER READ_SENSOR_DATA VIEW_ZONE_SUMMARY', 'student01')
    );

    expect(userCaps.canViewDashboard).toBe(true);
    expect(userCaps.canViewFloorplan).toBe(true);
    expect(userCaps.canViewRoomDetail).toBe(true);
    expect(userCaps.canViewRawTelemetry).toBe(false);
    expect(userCaps.canViewAlerts).toBe(false);
    expect(userCaps.canViewDevices).toBe(false);
    expect(userCaps.canManageRooms).toBe(false);
    expect(userCaps.canEditFurniture).toBe(false);
  });
});
