#!/usr/bin/env python3

from __future__ import annotations

import argparse
import json
import os
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path
from typing import Any

from playwright.sync_api import sync_playwright

RECORDER_DIR = Path(__file__).resolve().parent
if str(RECORDER_DIR) not in sys.path:
    sys.path.insert(0, str(RECORDER_DIR))

from clips import ALL_CLIPS, OVERLAY_INIT_SCRIPT, ClipContext, ClipSpec
from mock_state import StatefulMockApi

REPO_ROOT = RECORDER_DIR.parents[1]
FRONTEND_DIR = REPO_ROOT / "frontend"
DEFAULT_OUTPUT_DIR = RECORDER_DIR / "output"

def wait_for_server(url: str, proc: subprocess.Popen[str], timeout: float = 35.0) -> None:
    deadline = time.time() + timeout
    while time.time() < deadline:
        if proc.poll() is not None:
            stdout_tail = proc.stdout.read() if proc.stdout else ""
            raise RuntimeError(
                f"Next.js server exited early with code {proc.returncode}:\n{stdout_tail[-1000:]}"
            )
        try:
            with urllib.request.urlopen(url, timeout=2.0) as resp:
                if resp.status < 500:
                    return
        except Exception:
            time.sleep(0.3)
    raise TimeoutError(f"Timed out waiting for Next.js server at {url}")

def find_chromium_executable() -> str | None:
    candidates: list[str] = []
    if os.name == "nt":
        local_app = os.environ.get("LOCALAPPDATA", "")
        program_files = os.environ.get("PROGRAMFILES", r"C:\Program Files")
        program_files_x86 = os.environ.get("PROGRAMFILES(X86)", r"C:\Program Files (x86)")
        candidates.extend(
            [
                os.path.join(program_files, "Google", "Chrome", "Application", "chrome.exe"),
                os.path.join(program_files_x86, "Google", "Chrome", "Application", "chrome.exe"),
                os.path.join(local_app, "Google", "Chrome", "Application", "chrome.exe"),
                os.path.join(program_files_x86, "Microsoft", "Edge", "Application", "msedge.exe"),
            ]
        )
    else:
        candidates.extend(["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"])
    for candidate in candidates:
        if candidate and os.path.exists(candidate):
            return candidate
    return None


def resolve_next_start_command(port: int) -> list[str]:
    if os.name == "nt":
        local_cmd = FRONTEND_DIR / "node_modules" / ".bin" / "next.cmd"
        if local_cmd.exists():
            return [str(local_cmd), "start", "-p", str(port), "-H", "127.0.0.1"]
        npx_bin = shutil.which("npx.cmd") or shutil.which("npx") or "npx"
        return [npx_bin, "next", "start", "-p", str(port), "-H", "127.0.0.1"]
    return ["./node_modules/.bin/next", "start", "-p", str(port), "-H", "127.0.0.1"]

def convert_webm_to_mp4(webm_path: Path, mp4_path: Path) -> None:
    cmd = [
        "ffmpeg",
        "-y",
        "-loglevel",
        "error",
        "-i",
        str(webm_path),
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "22",
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        str(mp4_path),
    ]
    subprocess.run(cmd, check=True)

def record_single_clip(
    browser: Any,
    spec: ClipSpec,
    base_url: str,
    output_dir: Path,
    keyframe_dir: Path,
    output_format: str,
    keep_webm: bool,
    overlay: bool,
    pace_scale: float,
) -> dict[str, Any]:
    mock_api = StatefulMockApi(active_role=spec.role)
    raw_dir = Path(tempfile.mkdtemp(prefix=f"tqb_rec_{spec.clip_id}_"))
    started = time.time()
    ctx_wrapper: ClipContext | None = None
    page_errors: list[str] = []
    console_errors: list[str] = []
    status = "PASS"
    error_message: str | None = None
    final_video_path: Path | None = None

    context = browser.new_context(
        viewport={"width": 1440, "height": 900},
        device_scale_factor=1,
        record_video_dir=str(raw_dir),
        record_video_size={"width": 1440, "height": 900},
    )

    init_parts = ["if (!window.localStorage.getItem('aiot_locale')) window.localStorage.setItem('aiot_locale', 'vi');"]
    if spec.authenticated:
        init_parts.append("window.sessionStorage.setItem('aiot_refresh_token', 'mock-refresh-token');")
    else:
        init_parts.append("window.sessionStorage.removeItem('aiot_refresh_token');")
    context.add_init_script("".join(init_parts))

    if overlay:
        context.add_init_script(OVERLAY_INIT_SCRIPT)

    page = context.new_page()
    page.on("pageerror", lambda err: page_errors.append(str(err)))
    page.on(
        "console",
        lambda msg: console_errors.append(msg.text) if msg.type == "error" else None,
    )
    page.route("**/api/v1/**", mock_api.handle_route)

    video_handle = page.video
    ctx_wrapper = ClipContext(
        page=page,
        base_url=base_url,
        mock_api=mock_api,
        keyframe_dir=str(keyframe_dir),
        overlay=overlay,
        pace_scale=pace_scale,
    )

    try:
        spec.runner(ctx_wrapper)
        unexpected_console = [
            err for err in console_errors
            if "status of 401" not in err
            and not (spec.clip_id == "01" and "status of 404" in err)
        ]
        assert not page_errors, f"Uncaught pageerror(s): {page_errors}"
        assert not unexpected_console, f"Unexpected console error(s): {unexpected_console}"
    except Exception as exc:
        status = "FAIL"
        error_message = f"{type(exc).__name__}: {exc}"
        try:
            fail_png = keyframe_dir / f"clip_{spec.clip_id}_FAILED.png"
            page.screenshot(path=str(fail_png), full_page=False)
            ctx_wrapper.keyframes.append(str(fail_png))
        except Exception:
            pass
    finally:
        try:
            page.close()
        except Exception:
            pass
        try:
            context.close()
        except Exception:
            pass

        if video_handle is not None:
            try:
                recorded_src = Path(video_handle.path())
                if recorded_src.exists():
                    target_webm = output_dir / f"clip_{spec.title}.webm"
                    shutil.move(str(recorded_src), str(target_webm))
                    if output_format == "mp4" and shutil.which("ffmpeg"):
                        target_mp4 = output_dir / f"clip_{spec.title}.mp4"
                        convert_webm_to_mp4(target_webm, target_mp4)
                        if not keep_webm and target_webm.exists():
                            target_webm.unlink()
                        final_video_path = target_mp4
                    else:
                        final_video_path = target_webm
            except Exception as video_exc:
                if status == "PASS":
                    status = "FAIL"
                    error_message = f"Video finalization error: {video_exc}"
        shutil.rmtree(raw_dir, ignore_errors=True)

    duration_s = round(time.time() - started, 2)
    size_bytes = final_video_path.stat().st_size if final_video_path and final_video_path.exists() else 0
    if status == "PASS" and size_bytes <= 0:
        status = "FAIL"
        error_message = "Recorded video file is empty or missing."

    return {
        "clipId": spec.clip_id,
        "title": spec.title,
        "routes": spec.routes,
        "status": status,
        "durationSeconds": duration_s,
        "videoPath": str(final_video_path) if final_video_path else None,
        "videoBytes": size_bytes,
        "audits": ctx_wrapper.audits if ctx_wrapper else [],
        "keyframes": ctx_wrapper.keyframes if ctx_wrapper else [],
        "error": error_message,
    }

def parse_selected_clips(raw: str) -> list[ClipSpec]:
    if raw.strip().lower() == "all":
        return list(ALL_CLIPS)
    wanted = {part.strip().zfill(2) for part in raw.split(",") if part.strip()}
    selected = [clip for clip in ALL_CLIPS if clip.clip_id in wanted]
    if not selected:
        valid = ", ".join(c.clip_id for c in ALL_CLIPS)
        raise SystemExit(f"No matching clips for '{raw}'. Valid IDs: {valid} or 'all'")
    return selected

def main() -> int:
    parser = argparse.ArgumentParser(
        description="Record 10 automated acceptance videos for AIoTLibTQB frontend modules."
    )
    parser.add_argument(
        "--clips",
        default="all",
        help="Comma-separated clip IDs (e.g. 01,06,10) or 'all' (default: all)",
    )
    parser.add_argument(
        "--port",
        type=int,
        default=3120,
        help="Isolated local port for next start (default: 3120)",
    )
    parser.add_argument(
        "--output-dir",
        default=str(DEFAULT_OUTPUT_DIR),
        help="Directory to write videos, keyframes, and manifest.json",
    )
    parser.add_argument(
        "--format",
        choices=["mp4", "webm"],
        default="mp4",
        help="Video output container format (default: mp4 using ffmpeg)",
    )
    parser.add_argument(
        "--keep-webm",
        action="store_true",
        help="Keep intermediate .webm alongside converted .mp4",
    )
    parser.add_argument(
        "--no-overlay",
        action="store_true",
        help="Disable cursor highlight ripple and scene caption badge overlay",
    )
    parser.add_argument(
        "--pace",
        type=float,
        default=1.0,
        help="Delay multiplier for pacing between steps (default: 1.0)",
    )
    args = parser.parse_args()

    if not (FRONTEND_DIR / ".next").exists():
        print(
            f"ERROR: Missing Next.js production build at {FRONTEND_DIR / '.next'}.\n"
            f"Run: cd {FRONTEND_DIR} && npm run build",
            file=sys.stderr,
        )
        return 2

    if args.format == "mp4" and not shutil.which("ffmpeg"):
        print(
            "WARNING: ffmpeg not found on PATH; videos will stay in .webm format.",
            file=sys.stderr,
        )

    selected = parse_selected_clips(args.clips)
    output_dir = Path(args.output_dir).resolve()
    keyframe_dir = output_dir / "keyframes"
    output_dir.mkdir(parents=True, exist_ok=True)
    keyframe_dir.mkdir(parents=True, exist_ok=True)

    base_url = f"http://127.0.0.1:{args.port}"
    popen_kwargs: dict[str, Any] = {
        "cwd": str(FRONTEND_DIR),
        "stdout": subprocess.PIPE,
        "stderr": subprocess.STDOUT,
        "text": True,
    }
    if os.name != "nt":
        popen_kwargs["start_new_session"] = True
    proc = subprocess.Popen(resolve_next_start_command(args.port), **popen_kwargs)

    results: list[dict[str, Any]] = []
    try:
        wait_for_server(f"{base_url}/login", proc)
        exec_path = find_chromium_executable()
        with sync_playwright() as p:
            launch_kwargs: dict[str, Any] = {
                "headless": True,
                "args": ["--no-sandbox", "--disable-gpu"],
            }
            if exec_path:
                launch_kwargs["executable_path"] = exec_path

            browser = p.chromium.launch(**launch_kwargs)
            for spec in selected:
                print(f"[REC] Starting Clip {spec.clip_id}: {spec.title} ...", flush=True)
                res = record_single_clip(
                    browser=browser,
                    spec=spec,
                    base_url=base_url,
                    output_dir=output_dir,
                    keyframe_dir=keyframe_dir,
                    output_format=args.format,
                    keep_webm=args.keep_webm,
                    overlay=not args.no_overlay,
                    pace_scale=args.pace,
                )
                results.append(res)
                print(
                    f"[REC] Clip {spec.clip_id}: {res['status']} "
                    f"({res['durationSeconds']}s, {res['videoBytes']} bytes) -> {res['videoPath']}",
                    flush=True,
                )
                if res["error"]:
                    print(f"      ERROR: {res['error']}", file=sys.stderr, flush=True)
            browser.close()
    finally:
        try:
            if os.name == "nt":
                proc.terminate()
                proc.wait(timeout=5)
            else:
                os.killpg(os.getpgid(proc.pid), signal.SIGTERM)
                proc.wait(timeout=5)
        except Exception:
            try:
                if os.name == "nt":
                    proc.kill()
                else:
                    os.killpg(os.getpgid(proc.pid), signal.SIGKILL)
            except Exception:
                pass

    passed_count = sum(1 for r in results if r["status"] == "PASS")
    manifest = {
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "totalClips": len(results),
        "passedClips": passed_count,
        "failedClips": len(results) - passed_count,
        "format": args.format,
        "overlayEnabled": not args.no_overlay,
        "results": results,
    }
    manifest_path = output_dir / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"\nSUMMARY: {passed_count}/{len(results)} clips PASSED. Manifest: {manifest_path}")
    return 0 if passed_count == len(results) else 1

if __name__ == "__main__":
    raise SystemExit(main())
