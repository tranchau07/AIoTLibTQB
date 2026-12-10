#!/usr/bin/env python3
import json
import os
import pathlib
import secrets
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

BASE_API = os.environ.get("BASE_API", "http://localhost:8080/api/v1")
REPO_ROOT = pathlib.Path(__file__).resolve().parents[2]
DEMO_PASSWORD = secrets.token_urlsafe(16) + "!A1a"


def assert_local_target(api_url):
    host = urllib.parse.urlparse(api_url).hostname or ""
    if host not in {"localhost", "127.0.0.1", "::1"} and os.environ.get("ALLOW_NON_LOCAL_QA") != "true":
        raise RuntimeError(
            f"Refusing to run QA script against non-local host '{host}' without ALLOW_NON_LOCAL_QA=true"
        )


def _strip_quotes(raw):
    val = raw.strip()
    if len(val) >= 2 and ((val[0] == '"' and val[-1] == '"') or (val[0] == "'" and val[-1] == "'")):
        return val[1:-1]
    return val


def read_env_map():
    env_path = REPO_ROOT / ".env"
    if not env_path.exists():
        env_path = pathlib.Path(".env")
    result = {}
    if not env_path.exists():
        return result
    for line in env_path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        result[k.strip()] = _strip_quotes(v)
    return result


def api_call(method, path, token=None, body=None):
    data = json.dumps(body).encode("utf-8") if body is not None else None
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(f"{BASE_API}{path}", data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            raw = resp.read().decode("utf-8")
            return resp.status, json.loads(raw) if raw else {}
    except urllib.error.HTTPError as exc:
        raw = exc.read().decode("utf-8", errors="ignore")
        try:
            return exc.code, json.loads(raw)
        except Exception:
            return exc.code, {"raw": raw}


def login(username, password):
    for _ in range(16):
        st, res = api_call("POST", "/auth/login", body={"username": username, "password": password})
        if st == 200 and res.get("result", {}).get("token"):
            return res["result"]["token"]
        if st == 429:
            time.sleep(8)
            continue
        raise AssertionError(f"Login failed for {username}: status={st} code={res.get('code')}")
    raise AssertionError(f"Login rate-limited for {username}")


def check(results, name, condition, detail=""):
    results.append((name, bool(condition), detail))
    mark = "PASS" if condition else "FAIL"
    msg = f"[{mark}] {name}"
    if detail:
        msg += f" :: {detail}"
    print(msg, flush=True)


def main():
    assert_local_target(BASE_API)
    env_map = read_env_map()
    admin_pw = os.environ.get("INITIAL_ADMIN_PASSWORD") or env_map.get("INITIAL_ADMIN_PASSWORD")
    if not admin_pw:
        raise RuntimeError("INITIAL_ADMIN_PASSWORD must be set in environment or .env")
    admin_token = login("admin", admin_pw)

    results = []
    temp_user_ids = []
    temp_room_ids = []
    temp_device_ids = []

    try:
        st, zones_res = api_call("GET", "/zones", admin_token)
        zone_ids = [z["id"] for z in zones_res.get("result", [])]
        check(
            results,
            "GET /zones returns canonical 4 zones",
            st == 200 and zone_ids == ["ZONE_A", "ZONE_B", "ZONE_C", "ZONE_HALL"],
            f"status={st} zones={zone_ids}",
        )

        st_role, role_res = api_call(
            "PUT",
            "/roles/ADMIN",
            admin_token,
            {"name": "ADMIN", "description": "Admin", "permissions": ["VIEW_ALL_ZONES", "READ_SENSOR_DATA"]},
        )
        check(
            results,
            "PUT /roles/ADMIN lock MANAGE_ROLES + MANAGE_USERS -> 400 / 2009",
            st_role == 400 and role_res.get("code") == 2009,
            f"status={st_role} code={role_res.get('code')}",
        )

        st_dev_inv, dev_inv_res = api_call(
            "POST",
            "/devices/register",
            admin_token,
            {
                "hardwareId": "QA-INVALID-ZONE-HW",
                "name": "QA Invalid Zone",
                "zoneId": "ZONE_FLOOR_1",
                "deviceType": "ESP32_MULTI_SENSOR",
            },
        )
        check(
            results,
            "POST /devices/register ZONE_FLOOR_1 -> 400 / 3009",
            st_dev_inv == 400 and dev_inv_res.get("code") == 3009,
            f"status={st_dev_inv} code={dev_inv_res.get('code')}",
        )

        st_devs, devs_res = api_call("GET", "/devices?page=0&size=200", admin_token)
        devices = devs_res.get("result", {}).get("content", []) if st_devs == 200 else []
        zone_a_dev = next((d for d in devices if d.get("zoneId") == "ZONE_A" and d.get("roomId")), None)
        zone_b_dev = next((d for d in devices if d.get("zoneId") == "ZONE_B" and d.get("roomId")), None)

        def ensure_zone_fixture(zone_id, floor_num):
            code = f"QA_FIX_{zone_id}_{secrets.token_hex(2).upper()}"
            st_r, res_r = api_call(
                "POST",
                "/rooms",
                admin_token,
                {
                    "code": code,
                    "name": f"QA Fixture {zone_id}",
                    "floor": floor_num,
                    "capacity": 30,
                    "type": "STUDY_ROOM",
                    "zoneId": zone_id,
                    "publicVisible": True,
                },
            )
            if st_r not in (200, 201) or not res_r.get("result", {}).get("id"):
                raise RuntimeError(f"Failed creating fixture room for {zone_id}: status={st_r} body={res_r}")
            rid = res_r["result"]["id"]
            temp_room_ids.append(rid)
            hw = f"QA_FIX_DEV_{zone_id}_{secrets.token_hex(2).upper()}"
            st_d, res_d = api_call(
                "POST",
                "/devices/register",
                admin_token,
                {
                    "name": f"QA Fixture Device {zone_id}",
                    "hardwareId": hw,
                    "zoneId": zone_id,
                    "roomId": rid,
                    "deviceType": "SENSOR_NODE",
                },
            )
            if st_d not in (200, 201) or not res_d.get("result", {}).get("id"):
                raise RuntimeError(f"Failed creating fixture device for {zone_id}: status={st_d} body={res_d}")
            did = res_d["result"]["id"]
            temp_device_ids.append(did)
            return {"id": did, "roomId": rid, "zoneId": zone_id, "hardwareId": hw}

        if not zone_a_dev:
            zone_a_dev = ensure_zone_fixture("ZONE_A", 4)
        if not zone_b_dev:
            zone_b_dev = ensure_zone_fixture("ZONE_B", 5)
        room_a_id = zone_a_dev["roomId"]
        room_b_id = zone_b_dev["roomId"]

        st_old_tmp, old_tmp_res = api_call("GET", "/rooms/code/QA_TMP_ROOM", admin_token)
        if st_old_tmp == 200 and old_tmp_res.get("result", {}).get("id"):
            api_call("DELETE", f"/rooms/{old_tmp_res['result']['id']}", admin_token)

        st_rooms, rooms_res = api_call("GET", "/rooms?page=0&size=10", admin_token)
        check(results, "ADMIN GET /rooms -> 200", st_rooms == 200, f"status={st_rooms}")

        temp_accounts = [
            ("qa_lib_noz", "LIBRARIAN", []),
            ("qa_zm_a", "ZONE_MANAGER", ["ZONE_A"]),
            ("qa_maint_a", "MAINTENANCE", ["ZONE_A"]),
            ("qa_viewer_a", "VIEWER", ["ZONE_A"]),
            ("qa_user_1", "USER", []),
        ]
        st_u_list, u_list_res = api_call("GET", "/users?page=0&size=200", admin_token)
        existing_by_name = {
            u["username"]: u["id"]
            for u in (u_list_res.get("result", {}).get("content", []) if st_u_list == 200 else [])
        }
        for uname, role_name, zones in temp_accounts:
            if uname in existing_by_name:
                api_call("DELETE", f"/users/{existing_by_name[uname]}", admin_token)
            st_c, res_c = api_call(
                "POST",
                "/users",
                admin_token,
                {
                    "username": uname,
                    "password": DEMO_PASSWORD,
                    "email": f"{uname}@example.invalid",
                    "phone": "0900000001",
                    "roles": [role_name],
                    "assignedZones": zones,
                },
            )
            if st_c not in (200, 201) or not res_c.get("result", {}).get("id"):
                raise RuntimeError(f"Failed creating temp user {uname}: {st_c} {res_c}")
            temp_user_ids.append(res_c["result"]["id"])

        zm_id = temp_user_ids[1]
        st_u_inv, u_inv_res = api_call(
            "PUT",
            f"/users/{zm_id}",
            admin_token,
            {"assignedZones": ["ZONE_FLOOR_1"]},
        )
        check(
            results,
            "PUT /users/{id} ZONE_FLOOR_1 -> 400 / 3009",
            st_u_inv == 400 and u_inv_res.get("code") == 3009,
            f"status={st_u_inv} code={u_inv_res.get('code')}",
        )

        lib_token = login("qa_lib_noz", DEMO_PASSWORD)
        st_la, _ = api_call("GET", "/alerts?page=0&size=10", lib_token)
        check(results, "LIBRARIAN (empty assignedZones) GET /alerts -> 200", st_la == 200, f"status={st_la}")
        st_ld, _ = api_call("GET", "/devices/zone/ZONE_B", lib_token)
        check(results, "LIBRARIAN (empty assignedZones) GET /devices/zone/ZONE_B -> 200", st_ld == 200, f"status={st_ld}")
        st_lrc, res_lrc = api_call(
            "POST",
            "/rooms",
            lib_token,
            {
                "code": "QA_TMP_ROOM",
                "name": "QA Temp Room",
                "floor": 1,
                "zoneId": "ZONE_A",
                "capacity": 20,
                "type": "STUDY_ROOM",
            },
        )
        if st_lrc in (200, 201) and res_lrc.get("result", {}).get("id"):
            temp_room_ids.append(res_lrc["result"]["id"])
        check(results, "LIBRARIAN POST /rooms -> 200", st_lrc in (200, 201), f"status={st_lrc}")
        if temp_room_ids:
            st_lrdel, _ = api_call("DELETE", f"/rooms/{temp_room_ids[0]}", lib_token)
            check(results, "LIBRARIAN DELETE /rooms -> 403", st_lrdel == 403, f"status={st_lrdel}")
        st_lu, _ = api_call("GET", "/users?page=0&size=5", lib_token)
        check(results, "LIBRARIAN GET /users -> 403", st_lu == 403, f"status={st_lu}")

        zm_token = login("qa_zm_a", DEMO_PASSWORD)
        start_iso = urllib.parse.quote("2026-01-01T00:00:00Z")
        end_iso = urllib.parse.quote("2026-01-01T02:00:00Z")
        st_zl_b, res_zl_b = api_call("GET", f"/telemetry/room/{room_b_id}/latest", zm_token)
        check(
            results,
            "ZONE_MANAGER GET /telemetry/room/{zoneB}/latest -> 403 / 4031",
            st_zl_b == 403 and res_zl_b.get("code") == 4031,
            f"status={st_zl_b} code={res_zl_b.get('code')}",
        )
        st_zb_b, res_zb_b = api_call(
            "GET",
            f"/telemetry/room/{room_b_id}/buckets?interval=1h&start={start_iso}&end={end_iso}",
            zm_token,
        )
        check(
            results,
            "ZONE_MANAGER GET /telemetry/room/{zoneB}/buckets -> 403 / 4031",
            st_zb_b == 403 and res_zb_b.get("code") == 4031,
            f"status={st_zb_b} code={res_zb_b.get('code')}",
        )
        st_zh_a, _ = api_call("GET", f"/telemetry/room/{room_a_id}", zm_token)
        st_zh_b, res_zh_b = api_call("GET", f"/telemetry/room/{room_b_id}", zm_token)
        check(results, "ZONE_MANAGER raw telemetry ZONE_A -> 200", st_zh_a == 200, f"status={st_zh_a}")
        check(
            results,
            "ZONE_MANAGER raw telemetry ZONE_B -> 403 / 4031",
            st_zh_b == 403 and res_zh_b.get("code") == 4031,
            f"status={st_zh_b} code={res_zh_b.get('code')}",
        )
        st_zd_a, _ = api_call("GET", "/devices/zone/ZONE_A", zm_token)
        st_zd_b, res_zd_b = api_call("GET", "/devices/zone/ZONE_B", zm_token)
        check(results, "ZONE_MANAGER GET /devices/zone/ZONE_A -> 200", st_zd_a == 200, f"status={st_zd_a}")
        check(
            results,
            "ZONE_MANAGER GET /devices/zone/ZONE_B -> 403 / 4031",
            st_zd_b == 403 and res_zd_b.get("code") == 4031,
            f"status={st_zd_b} code={res_zd_b.get('code')}",
        )
        st_zwr_b, _ = api_call("PUT", f"/rooms/{room_b_id}", zm_token, {"name": "Blocked Cross Zone Edit"})
        check(
            results,
            "ZONE_MANAGER PUT /rooms/{zoneB} -> 403",
            st_zwr_b == 403,
            f"status={st_zwr_b}",
        )

        maint_token = login("qa_maint_a", DEMO_PASSWORD)
        st_mh, _ = api_call("GET", f"/telemetry/room/{room_a_id}", maint_token)
        st_ml, _ = api_call("GET", f"/telemetry/room/{room_a_id}/latest", maint_token)
        st_md_a, _ = api_call("GET", "/devices/zone/ZONE_A", maint_token)
        st_md_b, res_md_b = api_call("GET", "/devices/zone/ZONE_B", maint_token)
        st_mf, _ = api_call("GET", f"/rooms/{room_a_id}/furniture", maint_token)
        check(results, "MAINTENANCE raw telemetry -> 403 (QA-05)", st_mh == 403, f"status={st_mh}")
        check(results, "MAINTENANCE latest telemetry -> 200", st_ml == 200, f"status={st_ml}")
        check(results, "MAINTENANCE GET /devices/zone/ZONE_A -> 200", st_md_a == 200, f"status={st_md_a}")
        check(
            results,
            "MAINTENANCE GET /devices/zone/ZONE_B -> 403 / 4031",
            st_md_b == 403 and res_md_b.get("code") == 4031,
            f"status={st_md_b} code={res_md_b.get('code')}",
        )
        check(results, "MAINTENANCE GET /rooms/{id}/furniture -> 200", st_mf == 200, f"status={st_mf}")

        viewer_token = login("qa_viewer_a", DEMO_PASSWORD)
        st_vl, _ = api_call("GET", f"/telemetry/room/{room_a_id}/latest", viewer_token)
        st_vh, _ = api_call("GET", f"/telemetry/room/{room_a_id}", viewer_token)
        st_vd, _ = api_call("GET", "/devices?page=0&size=10", viewer_token)
        st_vf, res_vf = api_call("GET", f"/rooms/{room_a_id}/furniture", viewer_token)
        st_vr_w, _ = api_call(
            "POST",
            "/rooms",
            viewer_token,
            {"code": "QA_VIEWER_DENIED", "name": "Denied", "floor": 1, "zoneId": "ZONE_A", "type": "STUDY_ROOM"},
        )
        viewer_has_iot = any(
            i.get("typeId") == "IOT_NODE"
            for i in (res_vf.get("result", {}).get("items", []) if st_vf == 200 else [])
        )
        check(results, "VIEWER latest telemetry -> 200", st_vl == 200, f"status={st_vl}")
        check(results, "VIEWER raw telemetry -> 403 (QA-05)", st_vh == 403, f"status={st_vh}")
        check(results, "VIEWER GET /devices -> 403", st_vd == 403, f"status={st_vd}")
        check(results, "VIEWER POST /rooms -> 403", st_vr_w == 403, f"status={st_vr_w}")
        check(results, "VIEWER furniture strips IOT_NODE", st_vf == 200 and not viewer_has_iot, f"status={st_vf}")

        user_token = login("qa_user_1", DEMO_PASSWORD)
        st_ur, _ = api_call("GET", "/rooms?page=0&size=10", user_token)
        st_us, _ = api_call("GET", "/telemetry/overview/summary", user_token)
        st_ul, res_ul = api_call("GET", f"/telemetry/room/{room_a_id}/latest", user_token)
        st_uh, _ = api_call("GET", f"/telemetry/room/{room_a_id}", user_token)
        st_ua, _ = api_call("GET", "/alerts?page=0&size=10", user_token)
        st_ud, _ = api_call("GET", "/devices?page=0&size=10", user_token)
        check(results, "USER GET /rooms -> 200", st_ur == 200, f"status={st_ur}")
        check(results, "USER GET /telemetry/overview/summary -> 200", st_us == 200, f"status={st_us}")
        check(
            results,
            "USER (empty assignedZones) GET /telemetry/room/{id}/latest -> 403 / 4031",
            st_ul == 403 and res_ul.get("code") == 4031,
            f"status={st_ul} code={res_ul.get('code')}",
        )
        check(results, "USER raw telemetry -> 403 (QA-05)", st_uh == 403, f"status={st_uh}")
        check(results, "USER GET /alerts -> 403", st_ua == 403, f"status={st_ua}")
        check(results, "USER GET /devices -> 403", st_ud == 403, f"status={st_ud}")

        qa_hw_id = f"QA_RBAC_DEV_{secrets.token_hex(4).upper()}"
        st_reg, res_reg = api_call(
            "POST",
            "/devices/register",
            admin_token,
            {
                "hardwareId": qa_hw_id,
                "name": "QA Temp Device",
                "zoneId": "ZONE_A",
                "roomId": room_a_id,
                "deviceType": "SENSOR_NODE",
            },
        )
        if st_reg in (200, 201) and res_reg.get("result", {}).get("id"):
            temp_device_ids.append(res_reg["result"]["id"])
            raw_key = res_reg["result"].get("rawApiKey")
            st_dauth, res_dauth = api_call(
                "POST",
                "/devices/authenticate",
                body={"hardwareId": qa_hw_id, "apiKey": raw_key},
            )
            dev_token = res_dauth.get("result", {}).get("token") if st_dauth == 200 else None
            check(results, "DEVICE POST /devices/authenticate -> 200", bool(dev_token), f"status={st_dauth}")
            if dev_token:
                st_du, _ = api_call("GET", "/users?page=0&size=5", dev_token)
                st_da, _ = api_call("GET", "/alerts?page=0&size=5", dev_token)
                check(results, "DEVICE token GET /users -> 403", st_du == 403, f"status={st_du}")
                check(results, "DEVICE token GET /alerts -> 403", st_da == 403, f"status={st_da}")
    finally:
        for did in temp_device_ids:
            api_call("DELETE", f"/devices/{did}", admin_token)
        for rid in temp_room_ids:
            api_call("DELETE", f"/rooms/{rid}", admin_token)
        for uid in temp_user_ids:
            api_call("DELETE", f"/users/{uid}", admin_token)

    failed = [r for r in results if not r[1]]
    print(f"Summary: {len(results) - len(failed)}/{len(results)} checks passed")
    if failed:
        sys.exit(1)


if __name__ == "__main__":
    main()
