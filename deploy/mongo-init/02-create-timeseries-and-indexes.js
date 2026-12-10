const dbName = process.env.M_DB || process.env.MONGO_INITDB_DATABASE || 'aiot_identity_db';
const targetDb = db.getSiblingDB(dbName);
const telemetryRetentionSeconds = 7776000;
const hourlyRetentionSeconds = 31536000;
const dailyRetentionSeconds = 157680000;
const alertResolvedRetentionSeconds = 31536000;

const existingTelemetry = targetDb.getCollectionInfos({ name: 'telemetry_records' });
if (existingTelemetry.length === 0) {
  targetDb.createCollection('telemetry_records', {
    timeseries: {
      timeField: 'timestamp',
      metaField: 'metadata',
      granularity: 'seconds'
    },
    expireAfterSeconds: telemetryRetentionSeconds
  });
} else if (existingTelemetry[0].type === 'timeseries') {
  targetDb.runCommand({
    collMod: 'telemetry_records',
    expireAfterSeconds: telemetryRetentionSeconds
  });
} else if (process.env.ALLOW_LEGACY_TELEMETRY_COLLECTION !== 'true') {
  throw new Error(
    'telemetry_records exists as a standard collection (not TimeSeries). Migrate it to a TimeSeries collection before deploying or set ALLOW_LEGACY_TELEMETRY_COLLECTION=true.'
  );
}

targetDb.telemetry_records.createIndex(
  { 'metadata.deviceId': 1, timestamp: -1 },
  { name: 'telemetry_device_time_idx' }
);
targetDb.telemetry_records.createIndex(
  { 'metadata.roomId': 1, timestamp: -1 },
  { name: 'telemetry_room_time_idx' }
);

targetDb.telemetry_hourly.createIndex(
  { roomId: 1, bucketTime: 1 },
  { name: 'idx_hourly_room_bucket_unique', unique: true }
);
targetDb.telemetry_hourly.createIndex(
  { bucketTime: 1 },
  { name: 'idx_hourly_bucket_ttl', expireAfterSeconds: hourlyRetentionSeconds }
);

targetDb.telemetry_daily.createIndex(
  { roomId: 1, bucketTime: 1 },
  { name: 'idx_daily_room_bucket_unique', unique: true }
);
targetDb.telemetry_daily.createIndex(
  { bucketTime: 1 },
  { name: 'idx_daily_bucket_ttl', expireAfterSeconds: dailyRetentionSeconds }
);

function dropIndexIfExists(collection, indexName) {
  try {
    const indexes = collection.getIndexes();
    if (indexes.some((idx) => idx.name === indexName)) {
      collection.dropIndex(indexName);
    }
  } catch (err) {
  }
}

dropIndexIfExists(targetDb.alerts, 'deviceId');
dropIndexIfExists(targetDb.alerts, 'zoneId');

targetDb.alerts.createIndex(
  { deviceId: 1, type: 1, status: 1, startedAt: -1 },
  { name: 'idx_alert_device_type_status' }
);
targetDb.alerts.createIndex(
  { hardwareId: 1, type: 1, status: 1 },
  { name: 'idx_alert_hardware_type_status' }
);
targetDb.alerts.createIndex(
  { status: 1, startedAt: -1 },
  { name: 'idx_alert_status_started' }
);
targetDb.alerts.createIndex(
  { zoneId: 1, status: 1, startedAt: -1 },
  { name: 'idx_alert_zone_status_started' }
);
targetDb.alerts.createIndex(
  { startedAt: -1 },
  { name: 'idx_alert_started_desc' }
);
targetDb.alerts.createIndex(
  { status: 1, snoozeUntil: 1 },
  { name: 'idx_alert_status_snooze' }
);
targetDb.alerts.createIndex(
  { roomId: 1, status: 1, startedAt: -1 },
  { name: 'idx_alert_room_status_started' }
);
targetDb.alerts.createIndex(
  { deviceId: 1, status: 1, startedAt: -1 },
  { name: 'idx_alert_device_status_started' }
);
targetDb.alerts.createIndex({ roomId: 1 }, { name: 'roomId' });
targetDb.alerts.createIndex({ severityRank: 1 }, { name: 'severityRank' });
targetDb.alerts.createIndex(
  { resolvedAt: 1 },
  { name: 'idx_alert_resolved_ttl', expireAfterSeconds: alertResolvedRetentionSeconds }
);

targetDb.devices.createIndex({ isActive: 1, lastSeenAt: 1 }, { name: 'idx_active_lastseen' });
targetDb.devices.createIndex({ hardwareId: 1 }, { name: 'hardwareId', unique: true });
targetDb.devices.createIndex({ zoneId: 1 }, { name: 'zoneId' });
targetDb.devices.createIndex({ roomId: 1 }, { name: 'roomId' });

targetDb.rooms.createIndex({ code: 1 }, { name: 'code', unique: true });
targetDb.rooms.createIndex({ zoneId: 1 }, { name: 'zoneId' });
targetDb.rooms.createIndex({ floor: 1 }, { name: 'floor' });

targetDb.room_furniture_layouts.createIndex({ roomId: 1 }, { name: 'roomId', unique: true });

targetDb.users.createIndex({ username: 1 }, { name: 'username', unique: true });
const existingUserRoleIdx = targetDb.users.getIndexes().find((idx) => idx.name === 'idx_user_roles_name');
if (existingUserRoleIdx && existingUserRoleIdx.key && existingUserRoleIdx.key['roles.name']) {
  targetDb.users.dropIndex('idx_user_roles_name');
}
targetDb.users.createIndex({ 'roles._id': 1 }, { name: 'idx_user_roles_name' });
targetDb.users.createIndex({ isActive: 1, assignedZones: 1 }, { name: 'idx_user_active_zones' });
targetDb.users.createIndex({ email: 1 }, { name: 'email' });
targetDb.users.createIndex({ createdAt: -1 }, { name: 'idx_user_created_desc' });

targetDb.invalidated_tokens.createIndex(
  { expiryTime: 1 },
  { name: 'expiryTime', expireAfterSeconds: 0 }
);
