#!/usr/bin/env python3
"""Raise Nest→corrector HTTP timeouts so a 33-page homework OCR can finish.

Applies a Container Apps resiliency timeout of 600s (Nest's stage budget).
If the environment already has premium ingress, also raises idle timeout to
15 minutes. Does not provision a D4 ingress profile.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys


API_VERSIONS = ("2024-10-02-preview", "2023-11-02-preview", "2024-03-01")


def _az_json(args: list[str]) -> dict:
    raw = subprocess.check_output(["az", *args, "-o", "json"], text=True)
    return json.loads(raw)


def _az_rest(method: str, uri: str, body: dict | None = None) -> subprocess.CompletedProcess[str]:
    cmd = ["az", "rest", "--method", method, "--uri", uri]
    if body is not None:
        cmd.extend(["--body", json.dumps(body)])
    return subprocess.run(cmd, text=True, capture_output=True)


def ensure_resiliency(app_id: str) -> None:
    body = {
        "properties": {
            "timeoutPolicy": {
                "responseTimeoutInSeconds": 600,
                "connectionTimeoutInSeconds": 30,
            }
        }
    }
    last_err = ""
    for api in API_VERSIONS:
        uri = f"{app_id}/resiliencyPolicies/long-ocr?api-version={api}"
        result = _az_rest("PUT", uri, body)
        if result.returncode == 0:
            print(f"corrector resiliency long-ocr timeout=600s api={api}", flush=True)
            return
        last_err = (result.stderr or result.stdout or "").strip()
        print(f"resiliency PUT api={api} failed: {last_err}", flush=True)
    raise SystemExit(f"could not set corrector resiliency policy: {last_err}")


def maybe_raise_idle_timeout(environment_id: str) -> None:
    show = None
    last_err = ""
    for api in API_VERSIONS:
        result = _az_rest("GET", f"{environment_id}?api-version={api}")
        if result.returncode == 0 and result.stdout:
            show = json.loads(result.stdout)
            break
        last_err = (result.stderr or result.stdout or "").strip()
    if not show:
        print(f"skip idle timeout: could not read environment ({last_err})", flush=True)
        return

    ingress = (show.get("properties") or {}).get("ingressConfiguration") or {}
    if not ingress:
        print(
            "skip idle timeout: environment has no premium ingress "
            "(streaming OCR keeps the hop from going idle)",
            flush=True,
        )
        return

    current = int(ingress.get("requestIdleTimeout") or 4)
    if current >= 15:
        print(f"idle timeout already {current} minutes", flush=True)
        return

    ingress["requestIdleTimeout"] = 15
    props = dict(show.get("properties") or {})
    props["ingressConfiguration"] = ingress
    api = "2024-10-02-preview"
    result = _az_rest("PATCH", f"{environment_id}?api-version={api}", {"properties": props})
    if result.returncode == 0:
        print("raised premium ingress idle timeout to 15 minutes", flush=True)
        return
    print(f"skip idle timeout patch: {(result.stderr or result.stdout or '').strip()}", flush=True)


def main() -> int:
    app_name = os.environ["CORRECTOR_APP"]
    rg = os.environ["RESOURCE_GROUP"]
    app = _az_json(["containerapp", "show", "-n", app_name, "-g", rg])
    ensure_resiliency(app["id"])
    env_id = (app.get("properties") or {}).get("environmentId")
    if env_id:
        maybe_raise_idle_timeout(env_id)
    return 0


if __name__ == "__main__":
    sys.exit(main())
