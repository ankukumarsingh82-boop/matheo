#!/usr/bin/env python3
"""GET-merge-PATCH mathema-corrector so image/cpu/env updates cannot wipe probes."""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys

PROBES = [
    {
        "type": "Liveness",
        "httpGet": {"path": "/health", "port": 8030, "scheme": "HTTP"},
        "initialDelaySeconds": 20,
        "periodSeconds": 30,
        "timeoutSeconds": 10,
        "failureThreshold": 5,
    },
    {
        "type": "Readiness",
        "httpGet": {"path": "/health", "port": 8030, "scheme": "HTTP"},
        "initialDelaySeconds": 5,
        "periodSeconds": 15,
        "timeoutSeconds": 10,
        "failureThreshold": 5,
    },
    {
        "type": "Startup",
        "httpGet": {"path": "/health", "port": 8030, "scheme": "HTTP"},
        "initialDelaySeconds": 10,
        "periodSeconds": 5,
        "timeoutSeconds": 5,
        # ARM Container Apps 2024-03-01 allows failureThreshold 1–10 only.
        "failureThreshold": 10,
    },
]


def _without_none(value):
    if isinstance(value, dict):
        return {key: _without_none(item) for key, item in value.items() if item is not None}
    if isinstance(value, list):
        return [_without_none(item) for item in value]
    return value


def _template_for_patch(template: dict) -> dict:
    """Keep a 2024-03-01-safe template.

    `az containerapp show` returns newer scale fields (cooldownPeriod,
    pollingInterval). PATCH with api-version 2024-03-01 rejects them.
    """
    scale = template.get("scale") or {}
    allowed_scale = {
        key: scale[key]
        for key in ("minReplicas", "maxReplicas", "rules")
        if scale.get(key) is not None
    }
    patched: dict = {"containers": list(template.get("containers") or [])}
    if allowed_scale:
        patched["scale"] = allowed_scale
    for key in ("volumes", "initContainers"):
        if template.get(key):
            patched[key] = template[key]
    return _without_none(patched)


def _parse_setenv(path: str) -> list[tuple[str, str]]:
    items: list[tuple[str, str]] = []
    with open(path, encoding="utf-8") as fh:
        for raw in fh:
            line = raw.strip()
            if not line or "=" not in line:
                continue
            name, value = line.split("=", 1)
            items.append((name, value))
    return items


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--setenv-file", required=True)
    args = parser.parse_args()

    app_name = os.environ["CORRECTOR_APP"]
    rg = os.environ["RESOURCE_GROUP"]
    image = os.environ["IMAGE"]

    show = json.loads(
        subprocess.check_output(
            ["az", "containerapp", "show", "-n", app_name, "-g", rg, "-o", "json"],
            text=True,
        )
    )
    template = show["properties"]["template"]
    container = template["containers"][0]
    container["image"] = image
    container["resources"] = {"cpu": 1.25, "memory": "2.5Gi"}

    env_by_name = {item["name"]: dict(item) for item in container.get("env") or []}
    for name, value in _parse_setenv(args.setenv_file):
        if value.startswith("secretref:"):
            env_by_name[name] = {"name": name, "secretRef": value.split(":", 1)[1]}
        else:
            env_by_name[name] = {"name": name, "value": value}
    container["env"] = list(env_by_name.values())
    container["probes"] = PROBES
    template["containers"][0] = container

    body_path = "/tmp/corrector-patch.json"
    with open(body_path, "w", encoding="utf-8") as fh:
        json.dump({"properties": {"template": _template_for_patch(template)}}, fh)

    subprocess.check_call(
        [
            "az",
            "rest",
            "--method",
            "PATCH",
            "--uri",
            f"{show['id']}?api-version=2024-03-01",
            "--body",
            f"@{body_path}",
        ]
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
