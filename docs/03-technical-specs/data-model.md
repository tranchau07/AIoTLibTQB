# Mô Hình Dữ Liệu & Kiến Trúc MongoDB 8.0 / Data Model & MongoDB Schema

> **Cơ sở kiểm chứng / Verified From:** `21` lớp trong [`document/`](../../src/main/java/com/example/AIoTLibTQB/document) (`11` `@Document` collections + `10` embedded sub-documents), `9` `MongoRepository` interfaces, `8` enums trong [`enums/`](../../src/main/java/com/example/AIoTLibTQB/enums), và `31` indexes khởi tạo idempotent tại [`02-create-timeseries-and-indexes.js`](../../deploy/mongo-init/02-create-timeseries-and-indexes.js) *(Dev tự tạo qua [`MongoTimeSeriesInitConfig`](../../src/main/java/com/example/AIoTLibTQB/configuration/MongoTimeSeriesInitConfig.java); Prod đặt `auto-index-creation: false` và chạy [`ensure-mongo-schema.sh`](../../deploy/ensure-mongo-schema.sh))*.

---

## 1. Sơ Đồ Thực Thể Quan Hệ / Entity-Relationship Diagram (ERD)

```mermaid
erDiagram
    users ||--o{ roles : "has roles"
    roles ||--o{ permissions : "grants"
    users {
        string id PK
        string username UK
        string password
        string phone
        string email
        boolean isActive
        instant credentialsUpdatedAt
        string_set assignedZones
    }
    roles {
        string name PK
        string description
    }
    permissions {
        string name PK
        string description
    }
    invalidated_tokens {
        string id PK
        date expiryTime "TTL expireAfter=0s"
    }

    rooms ||--o{ devices : "contains"
    rooms ||--|| room_furniture_layouts : "has 1:1 layout"
    rooms ||--o{ alerts : "generates"
    rooms ||--o{ telemetry_hourly : "rolls up hourly (1y TTL)"
    rooms ||--o{ telemetry_daily : "rolls up daily (5y TTL)"
    devices ||--o{ alerts : "triggers"
    devices ||--o{ telemetry_records : "emits TimeSeries"

    rooms {
        string id PK
        string code UK
        string name
        int floor
        string zoneId
        int capacity
        double targetComfortScore
        RoomType type
        boolean publicVisible
    }
    room_furniture_layouts {
        string id PK
        string roomId UK
        long version "Optimistic Lock"
        string updatedBy
        instant updatedAt
    }
    devices {
        string id PK
        string hardwareId UK
        string apiKeyHash
        string zoneId
        string roomId
        double posX
        double posY
        int lastWifiRssi
        string connectionState
        instant lastSeenAt
        instant credentialsUpdatedAt
    }
    alerts {
        string id PK
        long version "Optimistic Lock"
        string deviceId
        string hardwareId
        string roomId
        string zoneId
        AlertType type
        AlertSeverity severity
        AlertStatus status
        AlertWorkflowStatus workflowStatus
        string assignedTo
        string resolutionTag
        instant resolvedAt "TTL 365d"
    }
    telemetry_records {
        string id PK
        instant timestamp "TimeSeries 90d TTL"
        int wifiRssi
    }
    telemetry_hourly {
        string id PK
        string roomId
        instant bucketTime "Unique + TTL 365d"
        long sampleCount
    }
    telemetry_daily {
        string id PK
        string roomId
        instant bucketTime "Unique + TTL 5y"
        long sampleCount
    }
```

---

## 2. Từ Điển Dữ Liệu 11 Collections / Data Dictionary (11 Collections)

### 2.1. TimeSeries Collection & 2 Bảng Rollup Lịch Sử (`telemetry_records`, `telemetry_hourly`, `telemetry_daily`)

**[VI]** [`TelemetryRecord.java`](../../src/main/java/com/example/AIoTLibTQB/document/TelemetryRecord.java) dùng `@TimeSeries(collection = "telemetry_records", timeField = "timestamp", metaField = "metadata", granularity = Granularity.SECONDS, expireAfter = "7776000s")` — tự động xóa dữ liệu thô sau **90 ngày** (`7,776,000s`). Để lưu trữ phân tích dài hạn hơn 90 ngày, [`TelemetryRollupService`](../../src/main/java/com/example/AIoTLibTQB/service/TelemetryRollupService.java) tổng hợp định kỳ sang `telemetry_hourly` (**TTL `365 ngày`** = `31,536,000s`, unique `{roomId: 1, bucketTime: 1}`) và `telemetry_daily` (**TTL `5 năm`** = `157,680,000s`, unique `{roomId: 1, bucketTime: 1}`) bằng `MongoTemplate` (`$dateTrunc` + `$merge`), chứa `sampleCount` và 7 bộ `(Avg, Min, Max)` cho `comfortScore`, `temp`, `humidity`, `noise`, `pm25`, `lux`, `co2`.  
**[EN]** Native MongoDB TimeSeries `telemetry_records` (`SECONDS` granularity, **90-day TTL**) paired with pre-aggregated rollup collections `telemetry_hourly` (**1-year TTL**) and `telemetry_daily` (**5-year TTL**) populated via `$dateTrunc` + `$merge` by `TelemetryRollupService`.

- **Indexes trên `telemetry_records`**:
  - `telemetry_device_time_idx`: `{'metadata.deviceId': 1, 'timestamp': -1}`
  - `telemetry_room_time_idx`: `{'metadata.roomId': 1, 'timestamp': -1}`
- **Embedded Sub-documents**:
  - `metadata` (`TelemetryMetadata`): `deviceId`, `hardwareId`, `roomId`
  - `acoustics` (`AcousticMetrics`): `noiseAvg` (`dBA`), `noisePeak` (`dBA`)
  - `airQuality` (`AirQualityMetrics`): `pm1_0`, `pm2_5`, `pm4_0`, `pm10` (`µg/m³`)
  - `environment` (`EnvironmentMetrics`): `temperature` (`°C`), `humidity` (`%RH`), `lux` (`Lux`), `co2` (`ppm`)
  - `comfortScore` (`ComfortScoreRecord`): `overall`, `grade`, `acousticScore`, `airScore`, `thermalScore`, `lightScore`, `metricCoverageCount`, `metricCoverageRatio`
  - `wifiRssi` (`Integer`, `dBm`)

### 2.2. 8 Operational Document Collections / Operational Collections

| Collection | Class | Unique / Compound / TTL Indexes | Trường khóa & chú thích / Key Fields & Notes |
| :--- | :--- | :--- | :--- |
| **`users`** | [`User`](../../src/main/java/com/example/AIoTLibTQB/document/User.java) | `username` (unique), `email`, `createdAt`, `idx_user_active_zones` (`isActive`, `assignedZones`), `idx_user_roles_name` (`roles._id` trong script prod) | `password` (BCrypt 10), `phone`, `email`, `isActive`, `credentialsUpdatedAt` (thu hồi JWT theo giây), `roles` (embedded `Set<Role>`), `assignedZones` (ABAC). |
| **`roles`** | [`Role`](../../src/main/java/com/example/AIoTLibTQB/document/Role.java) | `_id = name` | `name` (`ADMIN`, `LIBRARIAN`, `ZONE_MANAGER`, `MAINTENANCE`, `VIEWER`, `USER`, `DEVICE`), `description`, `permissions` (embedded). |
| **`permissions`** | [`Permission`](../../src/main/java/com/example/AIoTLibTQB/document/Permission.java) | `_id = name` | `16` quyền chuẩn được seed bởi `ApplicationInitConfig`. |
| **`invalidated_tokens`** | [`InvalidatedToken`](../../src/main/java/com/example/AIoTLibTQB/document/InvalidatedToken.java) | `expiryTime` (`expireAfter="0s"`) | `id` = JWT ID (`jti`); tự xóa tại thời điểm token hết hạn kết hợp job `02:00` hàng ngày. |
| **`rooms`** | [`Room`](../../src/main/java/com/example/AIoTLibTQB/document/Room.java) | `code` (unique), `floor`, `zoneId` | `floor`, `zoneId`, `capacity`, `targetComfortScore`, `boundaryPolygon` (`List<Point2D>`), `structuralColumns` (`List<Point2D>`), `type` (`RoomType`), `publicVisible`, `thresholds` (`RoomThresholdConfig`), `createdAt`, `updatedAt`. |
| **`room_furniture_layouts`** | [`RoomFurnitureLayout`](../../src/main/java/com/example/AIoTLibTQB/document/RoomFurnitureLayout.java) | `roomId` (unique) | **`@Version Long version`** (Optimistic Locking), `items` (`List<FurnitureItemDoc>`), `updatedBy`, `updatedAt`, `auditHistory` (`List<FurnitureAuditEntry>`, tối đa 50 mục). |
| **`devices`** | [`Device`](../../src/main/java/com/example/AIoTLibTQB/document/Device.java) | `hardwareId` (unique), `idx_active_lastseen` (`isActive`, `lastSeenAt`), `zoneId`, `roomId` | `apiKeyHash` (BCrypt 10), `posX`/`posY` `[0.0, 1.0]`, `deviceType`, `location`, `firmwareVersion`, `lastWifiRssi` (`Integer`, dBm), `isActive`, `connectionState` (`ONLINE`/`OFFLINE`), `lastSeenAt`, `lastOfflineAt`, `credentialsUpdatedAt`. |
| **`alerts`** | [`Alert`](../../src/main/java/com/example/AIoTLibTQB/document/Alert.java) | `roomId`, `severityRank`, `idx_alert_resolved_ttl` (**TTL `365 ngày`** trên `resolvedAt`) + **8 compound indexes** (`device_type_status`, `hardware_type_status`, `status_started`, `zone_status_started`, `started_desc`, `status_snooze`, `room_status_started`, `device_status_started`) | **`@Version Long version`**, `metricType`, `severity`, `severityRank` (`1..4`), `status`, `workflowStatus`, `assignedTo`, `acknowledgedBy`, `resolvedBy`, `handlingNote`, `resolutionTag`, `sensorRecovered`, `sensorRecoveredAt`, `snoozeUntil`, `openingEmailSentAt`, `resolvedEmailSentAt`, `affectedNodes` (`List<AffectedNodeSnapshot>`). |

### 2.3. Ràng Buộc Nội Thất 1:100 (`FurnitureItemDoc` & `FurnitureAuditEntry`)

- `FurnitureItemDoc`: `id` (`max 80`), `typeId` (`max 60` — `8` loại trong catalog: `DESK`, `CHAIR`, `BENCH`, `BOOKSHELF`, `COUNTER`, `PC_TERMINAL`, `IOT_NODE`, `DOOR`), `label` (`max 120`), `x`, `y` ∈ `[0.0, 1.0]`, `widthM`, `depthM` ∈ `[0.1, 25.0]` *(mét thực)*, `rotationDeg` (default `0.0`), `locked` (`Boolean`, default `false`).
- `FurnitureAuditEntry`: `timestamp`, `username`, `actionSummary`, `version`.

---

## 3. Enums & Vòng Đời Trạng Thái / Enums & State Machines

### 3.1. Danh mục Enums chính / Core Enums
- **`RoomType`**: `STUDY_ROOM`, `BOOK_STORAGE`, `CIRCULATION_HALL`
- **`AlertType`**: `NOISE_EXCEEDED`, `AIR_UNHEALTHY`, `DEVICE_OFFLINE`, `SENSOR_MALFUNCTION`
- **`AlertSeverity`**: `LOW(1)`, `MEDIUM(2)`, `HIGH(3)`, `CRITICAL(4)`
- **`AlertStatus`** *(Engine FSM)*: `PENDING`, `FIRING`, `ACKNOWLEDGED`, `RESOLVED`
- **`AlertWorkflowStatus`** *(Manager UI Workflow)*: `NEW`, `ACKNOWLEDGED`, `IN_PROGRESS`, `RESOLVED`

### 3.2. Sơ Đồ Chuyển Trạng Thái Cảnh Báo Kép / Dual Alert State Machine

```mermaid
stateDiagram-v2
    [*] --> PENDING: "Vượt ngưỡng / Breach detected"
    PENDING --> FIRING: "Duy trì >= 30s (60s với ồn phòng đọc/sảnh kèm LED WARN_PULSE; hoặc noisePeak >= 85 dBA tức thời)"
    PENDING --> [*]: "Hết vượt ngưỡng trước 30s"
    FIRING --> ACKNOWLEDGED: "Thao tác /acknowledge hoặc /workflow -> ACKNOWLEDGED / IN_PROGRESS"
    FIRING --> RESOLVED: "Hồi phục trong deadband >= 60s hoặc đóng thủ công (Snooze)"
    ACKNOWLEDGED --> RESOLVED: "Hồi phục >= 60s hoặc /resolve"
```

> **[VI] Quy tắc tiến tới trên `AlertWorkflowStatus`:** API `PATCH /api/v1/alerts/{id}/workflow` chỉ cho phép chuyển tiến đơn điệu (`NEW → ACKNOWLEDGED → IN_PROGRESS → RESOLVED`), không cho phép lùi trạng thái ngược lại và bỏ qua nếu cảnh báo đã `RESOLVED`.  
> **[EN] Monotonic `AlertWorkflowStatus` Progression:** `PATCH /api/v1/alerts/{id}/workflow` strictly enforces forward-only workflow progression (`NEW → ACKNOWLEDGED → IN_PROGRESS → RESOLVED`) and idempotently returns once `RESOLVED`.

---

## 4. Hệ Quy Chiếu Không Gian 2D / 2D Spatial Coordinate Normalization

- Mọi tọa độ phòng `Room.boundaryPolygon` (`List<Point2D>`) và tọa độ thiết bị `Device.(posX, posY)` cùng nội thất `FurnitureItemDoc.(x, y)` lưu dưới dạng **tọa độ chuẩn hóa `[0.0, 1.0]`** với gốc `(0.0, 0.0)` ở góc trên-trái trên khung tòa nhà tỷ lệ thực **`76.0m × 57.2m`**.
- Phía Backend ([`FurnitureGeometryValidator`](../../src/main/java/com/example/AIoTLibTQB/service/FurnitureGeometryValidator.java)) và Frontend ([`furnitureGeometry.ts`](../../frontend/src/lib/floorplan/furnitureGeometry.ts)) đều quy đổi `[0, 1]` sang mét thực (`x * 76.0`, `y * 57.2`) trước khi kiểm tra đa giác bao và thuật toán tách trục (SAT) chống chồng lấn giữa các vật thể không phải `DOOR` / `IOT_NODE`.
