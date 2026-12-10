from __future__ import annotations

import base64
import copy
import datetime as dt
import json
import urllib.parse
from typing import Any

def make_jwt(username: str, scope: str) -> str:
    def b64(payload: dict[str, Any]) -> str:
        raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")

    header = b64({"alg": "HS256", "typ": "JWT"})
    body = b64({"sub": username, "scope": scope, "exp": 2099999999})
    return f"{header}.{body}.mock-signature"

CANONICAL_ZONES: list[dict[str, str]] = [
    {"id": "ZONE_A", "name": "Khu Vực Học Tập Yên Tĩnh & Phòng Đọc Chính"},
    {"id": "ZONE_B", "name": "Khu Vực Thảo Luận Nhóm & Phòng Đọc Cánh Đông"},
    {"id": "ZONE_C", "name": "Khu Lưu Trữ Đặc Biệt & Phòng Truyền Thống"},
    {"id": "ZONE_HALL", "name": "Khu Vực Sảnh Lưu Thông & Dịch Vụ Bạn Đọc"},
]

ALL_PERMISSIONS_DEF: list[dict[str, str]] = [
    {"name": "READ_SENSOR_DATA", "description": "Đọc dữ liệu cảm biến"},
    {"name": "READ_SENSOR_DETAIL", "description": "Xem dữ liệu raw chi tiết"},
    {"name": "WRITE_SENSOR_DATA", "description": "Ghi dữ liệu telemetry thiết bị IoT"},
    {"name": "VIEW_ALERTS", "description": "Xem danh sách cảnh báo"},
    {"name": "ACKNOWLEDGE_ALERT", "description": "Tiếp nhận & xử lý cảnh báo"},
    {"name": "MANAGE_ALERT_CONFIG", "description": "Cấu hình ngưỡng cảnh báo"},
    {"name": "MANAGE_DEVICES", "description": "Đăng ký, cấp phát & cấu hình thiết bị"},
    {"name": "VIEW_DEVICE_STATUS", "description": "Xem danh sách & trạng thái thiết bị"},
    {"name": "MANAGE_ZONES", "description": "Quản lý phòng đọc & mặt bằng"},
    {"name": "VIEW_ZONE_SUMMARY", "description": "Xem tổng quan khu vực"},
    {"name": "GENERATE_REPORT", "description": "Xuất báo cáo định kỳ"},
    {"name": "VIEW_ANALYTICS", "description": "Xem thống kê lịch sử"},
    {"name": "MANAGE_USERS", "description": "Quản lý tài khoản người dùng"},
    {"name": "MANAGE_ROLES", "description": "Phân quyền vai trò & quyền hạn"},
    {"name": "VIEW_ALL_ZONES", "description": "Xem dữ liệu và cảnh báo toàn thư viện"},
    {"name": "EDIT_FURNITURE", "description": "Chỉnh sửa bố trí nội thất 1:100"},
]

_PERM_BY_NAME: dict[str, dict[str, str]] = {p["name"]: p for p in ALL_PERMISSIONS_DEF}


def _perms(*names: str) -> list[dict[str, str]]:
    return [copy.deepcopy(_PERM_BY_NAME[n]) for n in names if n in _PERM_BY_NAME]


ROLE_CATALOG: list[dict[str, Any]] = [
    {
        "name": "ADMIN",
        "description": "Quản trị toàn bộ hệ thống",
        "permissions": _perms(*[p["name"] for p in ALL_PERMISSIONS_DEF]),
    },
    {
        "name": "LIBRARIAN",
        "description": "Thủ thư chính vận hành toàn thư viện",
        "permissions": _perms(
            "READ_SENSOR_DATA",
            "READ_SENSOR_DETAIL",
            "VIEW_ZONE_SUMMARY",
            "VIEW_ANALYTICS",
            "VIEW_ALERTS",
            "MANAGE_ALERT_CONFIG",
            "MANAGE_ZONES",
            "VIEW_DEVICE_STATUS",
            "MANAGE_DEVICES",
            "GENERATE_REPORT",
            "VIEW_ALL_ZONES",
            "EDIT_FURNITURE",
        ),
    },
    {
        "name": "ZONE_MANAGER",
        "description": "Quản lý khu vực & tầng đọc",
        "permissions": _perms(
            "READ_SENSOR_DATA",
            "READ_SENSOR_DETAIL",
            "VIEW_ZONE_SUMMARY",
            "VIEW_ANALYTICS",
            "VIEW_ALERTS",
            "ACKNOWLEDGE_ALERT",
            "MANAGE_ZONES",
            "VIEW_DEVICE_STATUS",
        ),
    },
    {
        "name": "MAINTENANCE",
        "description": "Kỹ thuật bảo trì thiết bị & bố cục phòng",
        "permissions": _perms(
            "READ_SENSOR_DATA",
            "VIEW_ZONE_SUMMARY",
            "VIEW_ALERTS",
            "ACKNOWLEDGE_ALERT",
            "VIEW_DEVICE_STATUS",
            "MANAGE_DEVICES",
            "EDIT_FURNITURE",
        ),
    },
    {
        "name": "VIEWER",
        "description": "Sinh viên / người xem công khai",
        "permissions": _perms("READ_SENSOR_DATA", "VIEW_ZONE_SUMMARY"),
    },
    {
        "name": "USER",
        "description": "Người dùng chuẩn nội bộ",
        "permissions": _perms("READ_SENSOR_DATA", "VIEW_ZONE_SUMMARY"),
    },
    {
        "name": "DEVICE",
        "description": "Tài khoản thiết bị cảm biến IoT",
        "permissions": _perms("WRITE_SENSOR_DATA"),
    },
]

def _build_all_permissions() -> list[dict[str, str]]:
    return copy.deepcopy(ALL_PERMISSIONS_DEF)

INITIAL_USERS: list[dict[str, Any]] = [
    {
        "id": "u-admin-001",
        "username": "admin",
        "email": "admin@tqb.hust.edu.vn",
        "phone": "02438692243",
        "active": True,
        "roles": [copy.deepcopy(ROLE_CATALOG[0])],
        "assignedZones": [],
    },
    {
        "id": "u-zm-301",
        "username": "zm_tang3",
        "email": "tang3@tqb.hust.edu.vn",
        "phone": "0912345678",
        "active": True,
        "roles": [copy.deepcopy(ROLE_CATALOG[2])],
        "assignedZones": ["ZONE_A", "ZONE_B"],
    },
    {
        "id": "u-lib-001",
        "username": "thuthu_t1",
        "email": "thuthu@tqb.hust.edu.vn",
        "phone": "0987654321",
        "active": False,
        "roles": [copy.deepcopy(ROLE_CATALOG[1])],
        "assignedZones": ["ZONE_HALL"],
    },
]

INITIAL_ROOMS: list[dict[str, Any]] = [
    {
        "id": "room-001",
        "code": "TQB_001",
        "name": "Sảnh tầng trệt 001 (TQB_001) (140 m²)",
        "floor": 0,
        "zoneId": "ZONE_HALL",
        "publicVisible": True,
        "type": "CIRCULATION_HALL",
        "capacity": 60,
        "targetComfortScore": 75,
        "description": "Sảnh đón tiếp và tra cứu nhanh tầng trệt",
        "thresholds": {"noiseAvgMax": 70, "noisePeakMax": 80, "noisePeakImmediate": 88, "tempMax": 32, "pm25Max": 50},
        "boundaryPolygon": [
            {"x": 0.301, "y": 0.360},
            {"x": 0.699, "y": 0.360},
            {"x": 0.699, "y": 0.768},
            {"x": 0.301, "y": 0.768},
        ],
    },
    {
        "id": "room-101",
        "code": "TQB_101",
        "name": "Sảnh Trung Tâm & Cửa Từ Kiểm Soát 101 (TQB_101) (1448 m²)",
        "floor": 1,
        "zoneId": "ZONE_HALL",
        "publicVisible": True,
        "type": "CIRCULATION_HALL",
        "capacity": 220,
        "targetComfortScore": 78,
        "description": "Sảnh trung tâm kiểm soát ra vào và quầy mượn trả tầng 1",
        "thresholds": {"noiseAvgMax": 68, "noisePeakMax": 78, "noisePeakImmediate": 85, "tempMax": 31, "pm25Max": 50},
        "boundaryPolygon": [
            {"x": 0.301, "y": 0.360},
            {"x": 0.699, "y": 0.360},
            {"x": 0.699, "y": 0.768},
            {"x": 0.600, "y": 0.768},
            {"x": 0.600, "y": 0.875},
            {"x": 0.400, "y": 0.875},
            {"x": 0.400, "y": 0.768},
            {"x": 0.301, "y": 0.768},
        ],
    },
    {
        "id": "room-201",
        "code": "TQB_201",
        "name": "Phòng Multimedia & Mượn Giáo Trình 201 (TQB_201) (571 m²)",
        "floor": 2,
        "zoneId": "ZONE_A",
        "publicVisible": True,
        "type": "STUDY_ROOM",
        "capacity": 180,
        "targetComfortScore": 80,
        "description": "Phòng Multimedia và mượn giáo trình cánh Bắc tầng 2",
        "thresholds": {"noiseAvgMax": 60, "noisePeakMax": 72, "noisePeakImmediate": 82, "tempMax": 30, "pm25Max": 45},
        "boundaryPolygon": [
            {"x": 0.301, "y": 0.008},
            {"x": 0.699, "y": 0.008},
            {"x": 0.699, "y": 0.194},
            {"x": 0.654, "y": 0.194},
            {"x": 0.654, "y": 0.320},
            {"x": 0.346, "y": 0.320},
            {"x": 0.346, "y": 0.194},
            {"x": 0.301, "y": 0.194},
        ],
    },
    {
        "id": "room-301",
        "code": "TQB_301",
        "name": "Phòng Đọc Đa Phương Tiện 301 (TQB_301) (571 m²)",
        "floor": 3,
        "zoneId": "ZONE_A",
        "publicVisible": True,
        "type": "STUDY_ROOM",
        "capacity": 200,
        "targetComfortScore": 85,
        "description": "Phòng đọc yên tĩnh kết hợp tra cứu máy tính cánh Bắc tầng 3",
        "thresholds": {"noiseAvgMax": 65, "noisePeakMax": 75, "noisePeakImmediate": 85, "tempMax": 32, "pm25Max": 50},
        "boundaryPolygon": [
            {"x": 0.301, "y": 0.008},
            {"x": 0.699, "y": 0.008},
            {"x": 0.699, "y": 0.194},
            {"x": 0.654, "y": 0.194},
            {"x": 0.654, "y": 0.320},
            {"x": 0.346, "y": 0.320},
            {"x": 0.346, "y": 0.194},
            {"x": 0.301, "y": 0.194},
        ],
    },
    {
        "id": "room-302",
        "code": "TQB_302",
        "name": "Phòng Đọc Lớn Cánh Tây 302 (TQB_302) (301 m²)",
        "floor": 3,
        "zoneId": "ZONE_A",
        "publicVisible": True,
        "type": "STUDY_ROOM",
        "capacity": 120,
        "targetComfortScore": 82,
        "description": "Không gian tự học yên tĩnh cánh Tây tầng 3",
        "thresholds": {"noiseAvgMax": 65, "noisePeakMax": 75, "noisePeakImmediate": 85, "tempMax": 31, "pm25Max": 50},
        "boundaryPolygon": [
            {"x": 0.008, "y": 0.401},
            {"x": 0.235, "y": 0.401},
            {"x": 0.235, "y": 0.506},
            {"x": 0.200, "y": 0.506},
            {"x": 0.200, "y": 0.566},
            {"x": 0.235, "y": 0.566},
            {"x": 0.235, "y": 0.692},
            {"x": 0.008, "y": 0.692},
        ],
    },
    {
        "id": "room-402",
        "code": "TQB_402",
        "name": "Phòng Đọc Chuyên Ngành Nam 402 (TQB_402) (333 m²)",
        "floor": 4,
        "zoneId": "ZONE_B",
        "publicVisible": True,
        "type": "STUDY_ROOM",
        "capacity": 130,
        "targetComfortScore": 85,
        "description": "Phòng đọc chuyên ngành cánh Nam tầng 4",
        "thresholds": {"noiseAvgMax": 65, "noisePeakMax": 75, "noisePeakImmediate": 85, "tempMin": 18, "tempMax": 31, "pm25Max": 45},
        "boundaryPolygon": [
            {"x": 0.301, "y": 0.756},
            {"x": 0.699, "y": 0.756},
            {"x": 0.699, "y": 0.937},
            {"x": 0.301, "y": 0.937},
        ],
    },
    {
        "id": "room-501",
        "code": "TQB_501",
        "name": "Phòng Đọc Chuyên Ngành Lớn 501 (TQB_501) (571 m²)",
        "floor": 5,
        "zoneId": "ZONE_A",
        "publicVisible": True,
        "type": "STUDY_ROOM",
        "capacity": 200,
        "targetComfortScore": 80,
        "description": "Phòng nghiên cứu chuyên ngành cánh Bắc tầng 5",
        "thresholds": {"noiseAvgMax": 65, "noisePeakMax": 75, "noisePeakImmediate": 85, "tempMax": 32, "pm25Max": 50},
        "boundaryPolygon": [
            {"x": 0.301, "y": 0.008},
            {"x": 0.699, "y": 0.008},
            {"x": 0.699, "y": 0.320},
            {"x": 0.301, "y": 0.320},
        ],
    },
]

def _iso_minutes_ago(minutes: int) -> str:
    ts = dt.datetime.now(dt.timezone.utc) - dt.timedelta(minutes=minutes)
    return ts.isoformat().replace("+00:00", "Z")

def build_initial_devices() -> list[dict[str, Any]]:
    now_2m = _iso_minutes_ago(2)
    now_45m = _iso_minutes_ago(45)
    return [
        {
            "id": "dev-301",
            "name": "Cảm biến T3 - P.301 Cửa Bắc",
            "hardwareId": "ESP32-LIB-T3-01",
            "zoneId": "ZONE_A",
            "roomId": "room-301",
            "posX": 0.48,
            "posY": 0.14,
            "deviceType": "ESP32_MULTI_SENSOR",
            "location": "Gần khu máy tra cứu P.301",
            "firmwareVersion": "v2.4.1",
            "active": True,
            "online": True,
            "connectionState": "ONLINE",
            "lastWifiRssi": -52,
            "lastSeenAt": now_2m,
            "lastOfflineAt": None,
        },
        {
            "id": "dev-302",
            "name": "Cảm biến T3 - P.302 Cánh Tây",
            "hardwareId": "ESP32-LIB-T3-02",
            "zoneId": "ZONE_A",
            "roomId": "room-302",
            "posX": 0.11,
            "posY": 0.56,
            "deviceType": "ESP32_MULTI_SENSOR",
            "location": "Giữa dãy bàn tự học P.302",
            "firmwareVersion": "v2.4.1",
            "active": True,
            "online": True,
            "connectionState": "ONLINE",
            "lastWifiRssi": -58,
            "lastSeenAt": now_2m,
            "lastOfflineAt": None,
        },
        {
            "id": "dev-402",
            "name": "Cảm biến Kho Sách 402",
            "hardwareId": "ESP32-LIB-T4-02",
            "zoneId": "ZONE_B",
            "roomId": "room-402",
            "posX": 0.50,
            "posY": 0.85,
            "deviceType": "ESP32_MULTI_SENSOR",
            "location": "Giá sách quý hiếm dãy A",
            "firmwareVersion": "v2.4.0",
            "active": True,
            "online": True,
            "connectionState": "ONLINE",
            "lastWifiRssi": -49,
            "lastSeenAt": now_2m,
            "lastOfflineAt": None,
        },
        {
            "id": "dev-501",
            "name": "Cảm biến Hội Thảo 501",
            "hardwareId": "ESP32-LIB-T5-01",
            "zoneId": "ZONE_A",
            "roomId": "room-501",
            "posX": 0.50,
            "posY": 0.16,
            "deviceType": "ESP32_MULTI_SENSOR",
            "location": "Khu vực bàn nghiên cứu 501",
            "firmwareVersion": "v2.3.9",
            "active": True,
            "online": False,
            "connectionState": "OFFLINE",
            "lastWifiRssi": -79,
            "lastSeenAt": now_45m,
            "lastOfflineAt": now_45m,
        },
    ]

def build_initial_discovered() -> list[dict[str, Any]]:
    return [
        {
            "hardwareId": "ESP32-NEW-T4-09",
            "firstSeenAt": _iso_minutes_ago(18),
            "lastSeenAt": _iso_minutes_ago(1),
            "messageCount": 14,
            "lastWifiRssi": -54,
        },
        {
            "hardwareId": "ESP32-NEW-T2-11",
            "firstSeenAt": _iso_minutes_ago(7),
            "lastSeenAt": _iso_minutes_ago(2),
            "messageCount": 5,
            "lastWifiRssi": -71,
        },
    ]

def build_initial_telemetry() -> dict[str, dict[str, Any]]:
    now = _iso_minutes_ago(1)
    return {
        "room-301": {
            "id": "tel-room-301",
            "timestamp": now,
            "metadata": {"deviceId": "dev-301", "hardwareId": "ESP32-LIB-T3-01", "roomId": "room-301"},
            "environment": {"temperature": 27.2, "humidity": 56.0, "lux": 430, "co2": 845},
            "acoustics": {"noiseAvg": 71.8, "noisePeak": 84.6},
            "airQuality": {"pm1_0": 11.0, "pm2_5": 19.4, "pm4_0": 21.0, "pm10": 25.0},
            "comfortScore": {"overall": 52, "grade": "Poor", "acousticScore": 42, "airScore": 81, "thermalScore": 76, "lightScore": 85},
            "wifiRssi": -52,
        },
        "room-302": {
            "id": "tel-room-302",
            "timestamp": now,
            "metadata": {"deviceId": "dev-302", "hardwareId": "ESP32-LIB-T3-02", "roomId": "room-302"},
            "environment": {"temperature": 33.4, "humidity": 61.0, "lux": 405, "co2": 920},
            "acoustics": {"noiseAvg": 54.2, "noisePeak": 61.5},
            "airQuality": {"pm1_0": 14.0, "pm2_5": 24.5, "pm4_0": 27.0, "pm10": 31.0},
            "comfortScore": {"overall": 67, "grade": "Silver", "acousticScore": 80, "airScore": 78, "thermalScore": 51, "lightScore": 82},
            "wifiRssi": -58,
        },
        "room-402": {
            "id": "tel-room-402",
            "timestamp": now,
            "metadata": {"deviceId": "dev-402", "hardwareId": "ESP32-LIB-T4-02", "roomId": "room-402"},
            "environment": {"temperature": 22.6, "humidity": 52.0, "lux": 310, "co2": 465},
            "acoustics": {"noiseAvg": 40.5, "noisePeak": 46.2},
            "airQuality": {"pm1_0": 7.5, "pm2_5": 11.8, "pm4_0": 13.5, "pm10": 16.0},
            "comfortScore": {"overall": 91, "grade": "Platinum", "acousticScore": 94, "airScore": 92, "thermalScore": 90, "lightScore": 86},
            "wifiRssi": -49,
        },
        "room-201": {
            "id": "tel-room-201",
            "timestamp": now,
            "metadata": {"deviceId": "dev-201", "hardwareId": "ESP32-LIB-T2-01", "roomId": "room-201"},
            "environment": {"temperature": 25.1, "humidity": 55.0, "lux": 420, "co2": 610},
            "acoustics": {"noiseAvg": 48.0, "noisePeak": 55.0},
            "airQuality": {"pm1_0": 10.0, "pm2_5": 15.2, "pm4_0": 18.0, "pm10": 21.0},
            "comfortScore": {"overall": 82, "grade": "Gold", "acousticScore": 84, "airScore": 84, "thermalScore": 80, "lightScore": 81},
            "wifiRssi": -56,
        },
        "room-101": {
            "id": "tel-room-101",
            "timestamp": now,
            "metadata": {"deviceId": "dev-101", "hardwareId": "ESP32-LIB-T1-01", "roomId": "room-101"},
            "environment": {"temperature": 25.8, "humidity": 57.0, "lux": 450, "co2": 670},
            "acoustics": {"noiseAvg": 52.4, "noisePeak": 60.2},
            "airQuality": {"pm1_0": 11.5, "pm2_5": 17.5, "pm4_0": 20.0, "pm10": 24.0},
            "comfortScore": {"overall": 78, "grade": "Gold", "acousticScore": 76, "airScore": 82, "thermalScore": 77, "lightScore": 84},
            "wifiRssi": -53,
        },
        "room-001": {
            "id": "tel-room-001",
            "timestamp": now,
            "metadata": {"deviceId": "dev-001", "hardwareId": "ESP32-LIB-T0-01", "roomId": "room-001"},
            "environment": {"temperature": 26.2, "humidity": 58.0, "lux": 460, "co2": 640},
            "acoustics": {"noiseAvg": 55.0, "noisePeak": 64.0},
            "airQuality": {"pm1_0": 12.0, "pm2_5": 20.1, "pm4_0": 23.0, "pm10": 27.0},
            "comfortScore": {"overall": 76, "grade": "Gold", "acousticScore": 74, "airScore": 79, "thermalScore": 75, "lightScore": 82},
            "wifiRssi": -55,
        },
        "room-501": {
            "id": "tel-room-501",
            "timestamp": _iso_minutes_ago(45),
            "metadata": {"deviceId": "dev-501", "hardwareId": "ESP32-LIB-T5-01", "roomId": "room-501"},
            "environment": {"temperature": 24.9, "humidity": 54.0, "lux": 395, "co2": 580},
            "acoustics": {"noiseAvg": 44.5, "noisePeak": 51.0},
            "airQuality": {"pm1_0": 9.0, "pm2_5": 58.4, "pm4_0": 62.0, "pm10": 66.0},
            "comfortScore": {"overall": 64, "grade": "Silver", "acousticScore": 88, "airScore": 45, "thermalScore": 80, "lightScore": 79},
            "wifiRssi": -79,
        },
    }

def build_initial_alerts() -> list[dict[str, Any]]:
    return [
        {
            "id": "alert-301",
            "roomId": "room-301",
            "zoneId": "ZONE_A",
            "deviceId": "dev-301",
            "hardwareId": "ESP32-LIB-T3-01",
            "type": "NOISE_EXCEEDED",
            "metricType": "NOISE_AVG",
            "severity": "CRITICAL",
            "severityRank": 4,
            "status": "FIRING",
            "workflowStatus": "NEW",
            "assignedTo": None,
            "handlingNote": None,
            "resolutionTag": None,
            "sensorRecovered": False,
            "currentValue": 71.8,
            "threshold": 65.0,
            "unit": "dBA",
            "message": "Average noise level (71.8 dBA) exceeded threshold (65.0 dBA)",
            "startedAt": _iso_minutes_ago(8),
            "acknowledgedAt": None,
            "resolvedAt": None,
            "acknowledgedBy": None,
            "affectedNodes": [
                {
                    "deviceId": "dev-301",
                    "hardwareId": "ESP32-LIB-T3-01",
                    "metricType": "NOISE_AVG",
                    "currentValue": 71.8,
                    "threshold": 65.0,
                    "updatedAt": _iso_minutes_ago(1),
                }
            ],
        },
        {
            "id": "alert-302",
            "roomId": "room-302",
            "zoneId": "ZONE_A",
            "deviceId": "dev-302",
            "hardwareId": "ESP32-LIB-T3-02",
            "type": "AIR_UNHEALTHY",
            "metricType": "TEMPERATURE",
            "severity": "HIGH",
            "severityRank": 3,
            "status": "ACKNOWLEDGED",
            "workflowStatus": "IN_PROGRESS",
            "assignedTo": "zm_tang3",
            "handlingNote": "Đang bật thêm điều hòa khu Tây",
            "resolutionTag": None,
            "sensorRecovered": False,
            "currentValue": 33.4,
            "threshold": 31.0,
            "unit": "°C",
            "message": "Temperature (33.4 °C) exceeded threshold (31.0 °C)",
            "startedAt": _iso_minutes_ago(22),
            "acknowledgedAt": _iso_minutes_ago(15),
            "resolvedAt": None,
            "acknowledgedBy": "zm_tang3",
            "affectedNodes": [],
        },
        {
            "id": "alert-501",
            "roomId": "room-501",
            "zoneId": "ZONE_A",
            "deviceId": "dev-501",
            "hardwareId": "ESP32-LIB-T5-01",
            "type": "DEVICE_OFFLINE",
            "metricType": "OFFLINE",
            "severity": "HIGH",
            "severityRank": 3,
            "status": "FIRING",
            "workflowStatus": "NEW",
            "assignedTo": None,
            "handlingNote": None,
            "resolutionTag": None,
            "sensorRecovered": False,
            "currentValue": None,
            "threshold": None,
            "unit": None,
            "message": "Sensor node ESP32-LIB-T5-01 disconnected for > 120s",
            "startedAt": _iso_minutes_ago(45),
            "acknowledgedAt": None,
            "resolvedAt": None,
            "acknowledgedBy": None,
            "affectedNodes": [],
        },
    ]

def build_initial_furniture() -> dict[str, dict[str, Any]]:
    return {
        "room-301": {
            "roomId": "room-301",
            "version": 1,
            "updatedBy": "admin",
            "updatedAt": _iso_minutes_ago(120),
            "items": [
                {
                    "id": "furn-301-desk-1",
                    "typeId": "DESK",
                    "label": "Bàn đọc 01",
                    "x": 0.45,
                    "y": 0.11,
                    "widthM": 2.4,
                    "depthM": 1.2,
                    "rotationDeg": 0,
                    "locked": False,
                },
                {
                    "id": "furn-301-node-1",
                    "typeId": "IOT_NODE",
                    "label": "ESP32-T3-01",
                    "x": 0.55,
                    "y": 0.25,
                    "widthM": 0.5,
                    "depthM": 0.5,
                    "rotationDeg": 0,
                    "locked": True,
                },
            ],
            "auditHistory": [
                {
                    "timestamp": _iso_minutes_ago(120),
                    "username": "admin",
                    "actionSummary": "Khởi tạo bố cục nội thất mẫu P.301",
                    "version": 1,
                }
            ],
        }
    }

def _build_buckets(room_id: str) -> dict[str, Any]:
    now = dt.datetime.now(dt.timezone.utc).replace(minute=0, second=0, microsecond=0)
    points = []
    for idx in range(24):
        ts = (now - dt.timedelta(hours=23 - idx)).isoformat().replace("+00:00", "Z")
        wave = (idx % 6) - 2
        points.append(
            {
                "bucketTime": ts,
                "sampleCount": 20,
                "comfortScoreAvg": max(48, min(95, 76 + wave * 3)),
                "comfortScoreMin": max(42, min(90, 70 + wave * 3)),
                "comfortScoreMax": max(55, min(98, 82 + wave * 2)),
                "tempAvg": round(25.2 + wave * 0.4, 1),
                "tempMin": round(24.5 + wave * 0.3, 1),
                "tempMax": round(26.1 + wave * 0.5, 1),
                "humidityAvg": round(55.0 + wave * 1.2, 1),
                "humidityMin": round(52.0 + wave, 1),
                "humidityMax": round(58.0 + wave, 1),
                "noiseAvg": round(54.0 + wave * 2.5, 1),
                "noiseMin": round(46.0 + wave * 1.5, 1),
                "noiseMax": round(64.0 + wave * 3.0, 1),
                "pm25Avg": round(18.0 + abs(wave) * 1.6, 1),
                "pm25Min": round(14.0 + abs(wave), 1),
                "pm25Max": round(22.0 + abs(wave) * 2.0, 1),
                "luxAvg": 410 + wave * 12,
                "luxMin": 360 + wave * 10,
                "luxMax": 460 + wave * 10,
                "co2Avg": 580 + wave * 35,
                "co2Min": 500 + wave * 25,
                "co2Max": 660 + wave * 45,
            }
        )
    return {"roomId": room_id, "interval": "15m", "dataPoints": points}

def _build_raw_history(room_id: str, device_id: str = "dev-301") -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for idx in range(8):
        rows.append(
            {
                "id": f"raw-{room_id}-{idx}",
                "timestamp": _iso_minutes_ago(idx * 5 + 1),
                "metadata": {
                    "deviceId": device_id,
                    "hardwareId": "ESP32-LIB-T3-01",
                    "roomId": room_id,
                },
                "environment": {
                    "temperature": round(26.8 + (idx % 4) * 0.3, 1),
                    "humidity": round(55.0 + (idx % 3) * 1.0, 1),
                    "lux": 420 - idx * 6,
                    "co2": 540 + (idx % 4) * 55,
                },
                "acoustics": {
                    "noiseAvg": round(67.5 + (idx % 5) * 1.1, 1),
                    "noisePeak": round(76.2 + (idx % 4) * 1.8, 1),
                },
                "airQuality": {
                    "pm1_0": 10.2,
                    "pm2_5": round(18.4 + idx * 0.4, 1),
                    "pm4_0": 20.5,
                    "pm10": 24.0,
                },
                "comfortScore": {
                    "overall": 56 + idx,
                    "grade": "Poor" if idx < 3 else "Silver",
                    "acousticScore": 45 + idx * 2,
                    "airScore": 80,
                    "thermalScore": 75,
                    "lightScore": 84,
                },
                "wifiRssi": -52 - (idx % 5),
            }
        )
    return rows

class StatefulMockApi:

    def __init__(self, active_role: str = "ADMIN") -> None:
        self.roles = copy.deepcopy(ROLE_CATALOG)
        self.permissions = _build_all_permissions()
        self.users = copy.deepcopy(INITIAL_USERS)
        self.rooms = copy.deepcopy(INITIAL_ROOMS)
        self.devices = build_initial_devices()
        self.discovered = build_initial_discovered()
        self.telemetry_by_room = build_initial_telemetry()
        self.alerts = build_initial_alerts()
        self.furniture_by_room = build_initial_furniture()
        self.active_role_name = active_role
        self.active_username = self._resolve_username_for_role(active_role)
        self.seq = 500
        self.valid_demo_passwords = {"admin": "Admin@Demo123"}

    def _resolve_username_for_role(self, role_name: str) -> str:
        if role_name == "VIEWER":
            return "viewer_sv"
        if role_name == "LIBRARIAN":
            return "thuthu_t1"
        return "admin"

    def set_role(self, role_name: str) -> None:
        self.active_role_name = role_name
        self.active_username = self._resolve_username_for_role(role_name)

    def current_scope(self) -> str:
        role_obj = next((r for r in self.roles if r["name"] == self.active_role_name), self.roles[0])
        perm_names = [p["name"] for p in role_obj.get("permissions", [])]
        return " ".join([role_obj["name"], *perm_names])

    def current_jwt(self) -> str:
        return make_jwt(self.active_username, self.current_scope())

    def current_user_obj(self) -> dict[str, Any]:
        role_obj = next((r for r in self.roles if r["name"] == self.active_role_name), self.roles[0])
        existing = next((u for u in self.users if u["username"] == self.active_username), None)
        if existing:
            clone = copy.deepcopy(existing)
            clone["roles"] = [copy.deepcopy(role_obj)]
            return clone
        return {
            "id": f"u-{self.active_role_name.lower()}",
            "username": self.active_username,
            "email": f"{self.active_username}@tqb.hust.edu.vn",
            "phone": "0901234567",
            "active": True,
            "roles": [copy.deepcopy(role_obj)],
            "assignedZones": [] if self.active_role_name == "ADMIN" else ["ZONE_A"],
        }

    def _next_id(self, prefix: str) -> str:
        self.seq += 1
        return f"{prefix}-{self.seq}"

    def _public_rooms_payload(self, floor: int | None = None) -> list[dict[str, Any]]:
        result = []
        for room in self.rooms:
            if floor is not None and room.get("floor") != floor:
                continue
            tel = self.telemetry_by_room.get(room["id"])
            result.append(
                {
                    "id": room["id"],
                    "code": room["code"],
                    "name": room["name"],
                    "floor": room["floor"],
                    "capacity": room.get("capacity"),
                    "type": room.get("type"),
                    "boundaryPolygon": room.get("boundaryPolygon"),
                    "timestamp": tel["timestamp"] if tel else None,
                    "acoustics": tel.get("acoustics") if tel else None,
                    "airQuality": tel.get("airQuality") if tel else None,
                    "environment": tel.get("environment") if tel else None,
                    "comfortScore": tel.get("comfortScore") if tel else None,
                }
            )
        return result

    def _overview_summary(self) -> dict[str, Any]:
        scores: list[int] = []
        optimal = 0
        for room in self.rooms:
            tel = self.telemetry_by_room.get(room["id"])
            overall = (tel or {}).get("comfortScore", {}).get("overall")
            if isinstance(overall, (int, float)):
                scores.append(int(overall))
                if overall >= 75:
                    optimal += 1
        avg = round(sum(scores) / len(scores)) if scores else 0
        grade = "Platinum" if avg >= 85 else "Gold" if avg >= 75 else "Silver" if avg >= 60 else "Poor"
        return {
            "totalRooms": len(self.rooms),
            "optimalRoomsCount": optimal,
            "averageComfortScore": avg,
            "overallGrade": grade,
            "bestRoom": None,
            "attentionRoom": None,
            "worstRoom": None,
        }

    def handle_route(self, route: Any) -> None:
        req = route.request
        parsed_url = urllib.parse.urlparse(req.url)
        if "/api/v1" not in parsed_url.path:
            route.continue_()
            return
        path = parsed_url.path.split("/api/v1", 1)[1] or "/"
        query = urllib.parse.parse_qs(parsed_url.query)
        method = req.method.upper()
        headers = req.headers
        body_data: dict[str, Any] = {}
        if req.post_data:
            try:
                body_data = json.loads(req.post_data)
            except Exception:
                body_data = {}

        def fulfill_json(status: int, payload: dict[str, Any]) -> None:
            route.fulfill(
                status=status,
                content_type="application/json",
                body=json.dumps(payload),
            )

        def ok(result: Any = None) -> None:
            fulfill_json(200, {"code": 1000, "result": result})

        def err(status: int, code: int, message: str) -> None:
            fulfill_json(status, {"code": code, "message": message})

        if path == "/auth/login" and method == "POST":
            uname = str(body_data.get("username", "")).strip()
            pwd = str(body_data.get("password", ""))
            expected_pwd = self.valid_demo_passwords.get(uname, "Admin@Demo123")
            if uname not in self.valid_demo_passwords and uname != "admin":
                return err(401, 1006, "Invalid username or password")
            if pwd != expected_pwd:
                return err(401, 1006, "Invalid username or password")
            self.active_username = uname
            return ok({"token": self.current_jwt(), "refreshToken": "mock-refresh-token", "authenticated": True})

        if path == "/auth/refresh" and method == "POST":
            return ok({"token": self.current_jwt(), "refreshToken": "mock-refresh-token-2", "authenticated": True})

        if path == "/auth/logout" and method == "POST":
            return ok(None)

        if path == "/public/rooms" and method == "GET":
            floor_param = query.get("floor", [None])[0]
            floor_val = int(floor_param) if floor_param is not None else None
            return ok(self._public_rooms_payload(floor_val))

        if path.startswith("/public/rooms/") and path.endswith("/latest") and method == "GET":
            rid = urllib.parse.unquote(path.split("/")[3])
            room = next((r for r in self.rooms if r["id"] == rid), None)
            if not room or room.get("publicVisible") is False:
                return err(404, 5002, "Room not found")
            tel = self.telemetry_by_room.get(rid)
            return ok(tel)

        if path.startswith("/public/rooms/") and path.endswith("/furniture") and method == "GET":
            rid = urllib.parse.unquote(path.split("/")[3])
            furn = self.furniture_by_room.get(
                rid,
                {"roomId": rid, "version": 1, "items": [], "auditHistory": []},
            )
            public_items = [
                copy.deepcopy(item)
                for item in furn.get("items", [])
                if item.get("typeId") != "IOT_NODE"
            ]
            return ok({"roomId": rid, "items": public_items})

        if not headers.get("authorization", "").startswith("Bearer "):
            return err(401, 1006, "Unauthorized")

        if path == "/users/myInfo" and method == "GET":
            return ok(self.current_user_obj())

        if path == "/users/change-password" and method == "POST":
            old_pwd = str(body_data.get("oldPassword", ""))
            new_pwd = str(body_data.get("newPassword", ""))
            expected = self.valid_demo_passwords.get(self.active_username, "Admin@Demo123")
            if old_pwd != expected:
                return err(400, 1011, "Current password does not match")
            self.valid_demo_passwords[self.active_username] = new_pwd
            return ok(None)

        if path == "/users" and method == "GET":
            page = int(query.get("page", ["0"])[0])
            size = int(query.get("size", ["10"])[0])
            start = page * size
            slice_items = self.users[start : start + size]
            total_pages = max(1, (len(self.users) + size - 1) // size)
            return ok(
                {
                    "content": slice_items,
                    "page": page,
                    "size": size,
                    "totalElements": len(self.users),
                    "totalPages": total_pages,
                    "last": page >= total_pages - 1,
                }
            )

        if path == "/users" and method == "POST":
            uname = str(body_data.get("username", "")).strip()
            if any(u["username"] == uname for u in self.users):
                return err(400, 1001, "User already existed")
            req_roles = body_data.get("roles") or ["VIEWER"]
            resolved_roles = [copy.deepcopy(r) for r in self.roles if r["name"] in req_roles]
            new_user = {
                "id": self._next_id("u"),
                "username": uname,
                "email": body_data.get("email"),
                "phone": body_data.get("phone"),
                "active": True,
                "roles": resolved_roles,
                "assignedZones": list(body_data.get("assignedZones") or []),
            }
            self.users.insert(0, new_user)
            return ok(new_user)

        if path.startswith("/users/") and path.endswith("/status") and method == "PATCH":
            uid = urllib.parse.unquote(path.split("/")[2])
            active_flag = bool(body_data.get("active", True))
            for user in self.users:
                if user["id"] == uid:
                    user["active"] = active_flag
                    return ok(user)
            return err(404, 1005, "User not found")

        if path.startswith("/users/") and method == "PUT":
            uid = urllib.parse.unquote(path.split("/")[2])
            for user in self.users:
                if user["id"] == uid:
                    if "email" in body_data:
                        user["email"] = body_data["email"]
                    if "phone" in body_data:
                        user["phone"] = body_data["phone"]
                    if "assignedZones" in body_data and body_data["assignedZones"] is not None:
                        user["assignedZones"] = list(body_data["assignedZones"])
                    if "roles" in body_data and body_data["roles"] is not None:
                        user["roles"] = [copy.deepcopy(r) for r in self.roles if r["name"] in body_data["roles"]]
                    return ok(user)
            return err(404, 1005, "User not found")

        if path.startswith("/users/") and method == "DELETE":
            uid = urllib.parse.unquote(path.split("/")[2])
            self.users = [u for u in self.users if u["id"] != uid]
            return ok("User deleted")

        if path == "/roles" and method == "GET":
            return ok(self.roles)

        if path == "/roles" and method == "POST":
            rname = str(body_data.get("name", "")).strip().upper()
            perm_set = set(body_data.get("permissions") or [])
            new_role = {
                "name": rname,
                "description": body_data.get("description", ""),
                "permissions": [copy.deepcopy(p) for p in self.permissions if p["name"] in perm_set],
            }
            self.roles.append(new_role)
            return ok(new_role)

        if path.startswith("/roles/") and method == "PUT":
            rname = urllib.parse.unquote(path.split("/")[2])
            perm_set = set(body_data.get("permissions") or [])
            for role in self.roles:
                if role["name"] == rname:
                    role["description"] = body_data.get("description", role.get("description", ""))
                    role["permissions"] = [copy.deepcopy(p) for p in self.permissions if p["name"] in perm_set]
                    return ok(role)
            return err(404, 2002, "Role does not exist")

        if path == "/permissions" and method == "GET":
            return ok(self.permissions)

        if path == "/permissions" and method == "POST":
            pname = str(body_data.get("name", "")).strip().upper()
            perm = {"name": pname, "description": body_data.get("description", "")}
            self.permissions.append(perm)
            return ok(perm)

        if path == "/rooms" and method == "GET":
            floor_param = query.get("floor", [None])[0]
            page = int(query.get("page", ["0"])[0])
            size = int(query.get("size", ["100"])[0])
            filtered = [
                r for r in self.rooms
                if floor_param is None or r.get("floor") == int(floor_param)
            ]
            start = page * size
            slice_items = filtered[start : start + size]
            total_pages = max(1, (len(filtered) + size - 1) // size)
            return ok(
                {
                    "content": slice_items,
                    "page": page,
                    "size": size,
                    "totalElements": len(filtered),
                    "totalPages": total_pages,
                    "last": page >= total_pages - 1,
                }
            )

        if path == "/rooms" and method == "POST":
            code = str(body_data.get("code", "")).strip()
            if any(r["code"] == code for r in self.rooms):
                return err(409, 5001, "Room code already existed")
            new_room = {
                "id": f"room-new-{len(self.rooms) + 400}",
                "code": code,
                "name": str(body_data.get("name", code)).strip(),
                "floor": int(body_data.get("floor", 4)),
                "type": body_data.get("type", "STUDY_ROOM"),
                "capacity": body_data.get("capacity", 40),
                "targetComfortScore": body_data.get("targetComfortScore", 80),
                "description": body_data.get("description"),
                "thresholds": body_data.get("thresholds"),
                "boundaryPolygon": body_data.get("boundaryPolygon"),
            }
            self.rooms.insert(0, new_room)
            return ok(new_room)

        if path.startswith("/rooms/code/") and method == "GET":
            code = urllib.parse.unquote(path.split("/")[3])
            found = next((r for r in self.rooms if r["code"] == code), None)
            if not found:
                return err(404, 5002, "Room not found")
            return ok(found)

        if path.startswith("/rooms/") and path.endswith("/furniture") and method == "GET":
            rid = urllib.parse.unquote(path.split("/")[2])
            furn = self.furniture_by_room.get(
                rid,
                {"roomId": rid, "version": 1, "items": [], "auditHistory": []},
            )
            return ok(furn)

        if path.startswith("/rooms/") and path.endswith("/furniture") and method == "PUT":
            rid = urllib.parse.unquote(path.split("/")[2])
            prev = self.furniture_by_room.get(
                rid,
                {"roomId": rid, "version": 0, "items": [], "auditHistory": []},
            )
            current_version = int(prev.get("version") or 0)
            expected_version = body_data.get("expectedVersion")
            if expected_version is not None and int(expected_version) != current_version:
                return err(409, 5007, "Furniture layout was modified by another user")
            next_version = current_version + 1
            note = str(body_data.get("changeNote") or "Cập nhật bố cục nội thất")
            updated_furn = {
                "roomId": rid,
                "version": next_version,
                "items": copy.deepcopy(body_data.get("items") or []),
                "updatedBy": self.active_username,
                "updatedAt": _iso_minutes_ago(0),
                "auditHistory": [
                    {
                        "timestamp": _iso_minutes_ago(0),
                        "username": self.active_username,
                        "actionSummary": note,
                        "version": next_version,
                    },
                    *prev.get("auditHistory", []),
                ],
            }
            self.furniture_by_room[rid] = updated_furn
            return ok(updated_furn)

        if path.startswith("/rooms/") and path.endswith("/thresholds") and method == "PUT":
            rid = urllib.parse.unquote(path.split("/")[2])
            for room in self.rooms:
                if room["id"] == rid:
                    room["thresholds"] = copy.deepcopy(body_data)
                    return ok(room)
            return err(404, 5002, "Room not found")

        if path.startswith("/rooms/") and method == "GET":
            rid = urllib.parse.unquote(path.split("/")[2])
            found = next((r for r in self.rooms if r["id"] == rid), None)
            if not found:
                return err(404, 5002, "Room not found")
            return ok(found)

        if path.startswith("/rooms/") and method == "PUT":
            rid = urllib.parse.unquote(path.split("/")[2])
            for room in self.rooms:
                if room["id"] == rid:
                    for key in ("name", "floor", "capacity", "description", "targetComfortScore", "type", "boundaryPolygon"):
                        if key in body_data and body_data[key] is not None:
                            room[key] = body_data[key]
                    return ok(room)
            return err(404, 5002, "Room not found")

        if path.startswith("/rooms/") and method == "DELETE":
            rid = urllib.parse.unquote(path.split("/")[2])
            self.rooms = [r for r in self.rooms if r["id"] != rid]
            return ok(None)

        if path == "/devices/discovered" and method == "GET":
            return ok(self.discovered)

        if path in ("/devices", "/devices/register") and method == "POST":
            hw_id = str(body_data.get("hardwareId", "")).strip()
            new_dev = {
                "id": self._next_id("dev"),
                "name": str(body_data.get("name", hw_id)).strip(),
                "hardwareId": hw_id,
                "zoneId": body_data.get("zoneId", "ZONE_A"),
                "roomId": body_data.get("roomId"),
                "posX": body_data.get("posX"),
                "posY": body_data.get("posY"),
                "deviceType": body_data.get("deviceType", "ESP32_MULTI_SENSOR"),
                "location": body_data.get("location"),
                "firmwareVersion": body_data.get("firmwareVersion", "v2.4.1"),
                "active": True,
                "online": True,
                "connectionState": "ONLINE",
                "lastWifiRssi": -54,
                "lastSeenAt": _iso_minutes_ago(0),
                "lastOfflineAt": None,
            }
            self.devices.insert(0, new_dev)
            self.discovered = [d for d in self.discovered if d["hardwareId"] != hw_id]
            return ok(
                {
                    **new_dev,
                    "rawApiKey": f"mock-demo-key-{hw_id.lower()}-not-real",
                    "alreadyExisted": False,
                }
            )

        if path == "/devices" and method == "GET":
            room_filter = query.get("roomId", [None])[0]
            zone_filter = query.get("zoneId", [None])[0]
            status_filter = (query.get("status", [None])[0] or "").strip().lower()
            search_filter = (query.get("search", [None])[0] or "").strip().lower()
            page = int(query.get("page", ["0"])[0])
            size = int(query.get("size", ["100"])[0])
            filtered = []
            for d in self.devices:
                if room_filter and d.get("roomId") != room_filter:
                    continue
                if zone_filter and d.get("zoneId") != zone_filter:
                    continue
                if status_filter == "online" and not d.get("online"):
                    continue
                if status_filter == "offline" and d.get("online"):
                    continue
                if status_filter == "weak-wifi":
                    rssi = d.get("lastWifiRssi")
                    if rssi is None or rssi >= -75:
                        continue
                if search_filter:
                    haystack = " ".join(
                        str(d.get(k) or "") for k in ("name", "hardwareId", "location", "zoneId")
                    ).lower()
                    if search_filter not in haystack:
                        continue
                filtered.append(d)
            start = page * size
            slice_items = filtered[start : start + size]
            total_pages = max(1, (len(filtered) + size - 1) // size)
            return ok(
                {
                    "content": slice_items,
                    "page": page,
                    "size": size,
                    "totalElements": len(filtered),
                    "totalPages": total_pages,
                    "last": page >= total_pages - 1,
                }
            )

        if path.startswith("/devices/") and path.endswith("/regenerate-key") and method == "POST":
            did = urllib.parse.unquote(path.split("/")[2])
            found = next((d for d in self.devices if d["id"] == did), None)
            if not found:
                return err(404, 3001, "Device does not exist")
            return ok(
                {
                    **found,
                    "rawApiKey": f"mock-rotated-key-{did}-not-real",
                    "alreadyExisted": False,
                }
            )

        if path.startswith("/devices/") and path.endswith("/status") and method == "PATCH":
            did = urllib.parse.unquote(path.split("/")[2])
            active_param = query.get("active", ["true"])[0].lower() == "true"
            for dev in self.devices:
                if dev["id"] == did:
                    dev["active"] = active_param
                    return ok(dev)
            return err(404, 3001, "Device does not exist")

        if path.startswith("/devices/") and method == "GET":
            did = urllib.parse.unquote(path.split("/")[2])
            found = next((d for d in self.devices if d["id"] == did), None)
            if not found:
                return err(404, 3001, "Device does not exist")
            return ok(found)

        if path.startswith("/devices/") and method == "PUT":
            did = urllib.parse.unquote(path.split("/")[2])
            for dev in self.devices:
                if dev["id"] == did:
                    for key in ("name", "zoneId", "roomId", "posX", "posY", "deviceType", "location"):
                        if key in body_data and body_data[key] is not None:
                            dev[key] = body_data[key]
                    return ok(dev)
            return err(404, 3001, "Device does not exist")

        if path.startswith("/devices/") and method == "DELETE":
            did = urllib.parse.unquote(path.split("/")[2])
            self.devices = [d for d in self.devices if d["id"] != did]
            return ok(None)

        if path == "/telemetry/overview/summary" and method == "GET":
            return ok(self._overview_summary())

        if path == "/telemetry/rooms/latest" and method == "GET":
            raw_ids = query.get("roomIds", [])
            requested_ids: set[str] = set()
            for item in raw_ids:
                for token in item.split(","):
                    t = token.strip()
                    if t:
                        requested_ids.add(t)
            if requested_ids:
                return ok({rid: self.telemetry_by_room.get(rid) for rid in requested_ids if rid in self.telemetry_by_room})
            return ok(dict(self.telemetry_by_room))

        if path.startswith("/telemetry/room/") and path.endswith("/latest") and method == "GET":
            rid = urllib.parse.unquote(path.split("/")[3])
            return ok(self.telemetry_by_room.get(rid))

        if path.startswith("/telemetry/device/") and path.endswith("/latest") and method == "GET":
            did = urllib.parse.unquote(path.split("/")[3])
            dev = next((d for d in self.devices if d["id"] == did), None)
            rid = dev["roomId"] if dev and dev.get("roomId") else "room-301"
            return ok(self.telemetry_by_room.get(rid))

        if path.startswith("/telemetry/room/") and path.endswith("/buckets") and method == "GET":
            rid = urllib.parse.unquote(path.split("/")[3])
            return ok(_build_buckets(rid))

        if path.startswith("/telemetry/room/") and method == "GET":
            rid = urllib.parse.unquote(path.split("/")[3])
            return ok(_build_raw_history(rid))

        if path.startswith("/telemetry/device/") and method == "GET":
            did = urllib.parse.unquote(path.split("/")[3])
            return ok(_build_raw_history("room-301", did))

        if path == "/alerts/unread-count" and method == "GET":
            unread = sum(1 for a in self.alerts if a["status"] != "RESOLVED")
            return ok(unread)

        if path == "/alerts/unassigned-count" and method == "GET":
            unassigned = sum(
                1 for a in self.alerts if a["status"] != "RESOLVED" and not a.get("assignedTo")
            )
            return ok(unassigned)

        if path == "/alerts" and method == "GET":
            room_filter = query.get("roomId", [None])[0]
            type_filter = query.get("type", [None])[0]
            status_filter = query.get("status", [None])[0]
            page = int(query.get("page", ["0"])[0])
            size = int(query.get("size", ["10"])[0])
            filtered = [
                a for a in self.alerts
                if (not room_filter or a.get("roomId") == room_filter)
                and (not type_filter or a.get("type") == type_filter)
                and (not status_filter or a.get("status") == status_filter)
            ]
            start = page * size
            slice_items = filtered[start : start + size]
            total_pages = max(1, (len(filtered) + size - 1) // size)
            return ok(
                {
                    "content": slice_items,
                    "page": page,
                    "size": size,
                    "totalElements": len(filtered),
                    "totalPages": total_pages,
                    "last": page >= total_pages - 1,
                }
            )

        if path.startswith("/alerts/") and path.endswith("/acknowledge"):
            aid = urllib.parse.unquote(path.split("/")[2])
            for alert in self.alerts:
                if alert["id"] == aid:
                    alert["status"] = "ACKNOWLEDGED"
                    alert["workflowStatus"] = "IN_PROGRESS"
                    alert["assignedTo"] = alert.get("assignedTo") or self.active_username
                    alert["acknowledgedAt"] = _iso_minutes_ago(0)
                    alert["acknowledgedBy"] = self.active_username
                    return ok(alert)
            return err(404, 6001, "Alert does not exist")

        if path.startswith("/alerts/") and path.endswith("/resolve"):
            aid = urllib.parse.unquote(path.split("/")[2])
            for alert in self.alerts:
                if alert["id"] == aid:
                    alert["status"] = "RESOLVED"
                    alert["workflowStatus"] = "RESOLVED"
                    alert["resolvedAt"] = _iso_minutes_ago(0)
                    alert["resolvedBy"] = self.active_username
                    return ok(alert)
            return err(404, 6001, "Alert does not exist")

        if path.startswith("/alerts/") and path.endswith("/workflow") and method == "PATCH":
            aid = urllib.parse.unquote(path.split("/")[2])
            for alert in self.alerts:
                if alert["id"] == aid:
                    wf = body_data.get("workflowStatus")
                    if wf:
                        alert["workflowStatus"] = wf
                        if wf == "IN_PROGRESS":
                            alert["status"] = "ACKNOWLEDGED"
                            alert["acknowledgedAt"] = alert.get("acknowledgedAt") or _iso_minutes_ago(0)
                            alert["assignedTo"] = alert.get("assignedTo") or self.active_username
                        elif wf == "RESOLVED":
                            alert["status"] = "RESOLVED"
                            alert["resolvedAt"] = _iso_minutes_ago(0)
                    if "assignedTo" in body_data and body_data["assignedTo"] is not None:
                        alert["assignedTo"] = body_data["assignedTo"]
                    if "handlingNote" in body_data and body_data["handlingNote"] is not None:
                        alert["handlingNote"] = body_data["handlingNote"]
                    if "resolutionTag" in body_data and body_data["resolutionTag"] is not None:
                        alert["resolutionTag"] = body_data["resolutionTag"]
                    return ok(alert)
            return err(404, 6001, "Alert does not exist")

        if path == "/zones" and method == "GET":
            return ok(copy.deepcopy(CANONICAL_ZONES))

        return ok({})
