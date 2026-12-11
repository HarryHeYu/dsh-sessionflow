#!/usr/bin/env python3
"""Print and verify the Core identity used by an integration lane."""
import json
import os
import re
import subprocess
import sys
from pathlib import Path

lane = os.environ.get("CORE_LANE", "released")
expected_ref = os.environ.get("EXPECTED_CORE_REF", "")
expected_version = (
    os.environ.get("EXPECTED_VERSION")
    or os.environ.get("EXPECTED_CORE_VERSION", "1.7.0")
)
expected_schema = int(os.environ.get("EXPECTED_SCHEMA", "1"))
core_dir = Path(os.environ.get("CORE_DIR", "../core")).resolve()
allowed_roots = [
    Path(item).resolve()
    for item in os.environ.get("ALLOWED_MODULE_ROOTS", "").split(os.pathsep)
    if item
]


def run(args):
    return subprocess.check_output(args, text=True).strip()


def _in_root(path, root):
    try:
        path.relative_to(root)
        return True
    except ValueError:
        return False


def parts(version):
    match = re.match(r"^(\d+)\.(\d+)\.(\d+)", version)
    if not match:
        raise SystemExit("CORE IDENTITY FAIL: unparseable version " + version)
    return tuple(int(match.group(i)) for i in (1, 2, 3))


head = run(["git", "-C", str(core_dir), "rev-parse", "HEAD"])
tree = run(["git", "-C", str(core_dir), "rev-parse", "HEAD^{tree}"])
python = sys.executable

import importlib.metadata as metadata
import voyager

module = str(Path(voyager.__file__).resolve())
# R29 renamed the distribution to `sessionflow`; the import package and CLI
# remain `voyager`. Prefer the Core owner-aware lookup, then fall back to the
# distribution names for older Cores.
try:
    from voyager._version import get_version
    version = get_version()
except Exception:  # noqa: BLE001 - older Core has no _version helper
    try:
        version = metadata.version("sessionflow")
    except metadata.PackageNotFoundError:
        version = metadata.version("voyager")
info = json.loads(run([python, "-m", "voyager.cli", "integration-info", "--json"]))
schema = info.get("schema_version")

print("CORE_LANE=" + lane)
print("CORE_REF=" + expected_ref)
print("CORE_HEAD=" + head)
print("CORE_TREE=" + tree)
print("PYTHON=" + python)
print("VOYAGER_MODULE=" + module)
print("CORE_VERSION=" + version)
print("SCHEMA_VERSION=" + str(schema))

if lane == "released":
    if version != expected_version:
        raise SystemExit(
            "CORE IDENTITY FAIL: released lane expected " + expected_version
            + " but got " + version
        )
else:
    if parts(version) < parts(expected_version):
        raise SystemExit(
            "CORE IDENTITY FAIL: main lane version " + version
            + " regressed below " + expected_version
        )

if schema != expected_schema:
    raise SystemExit(
        "CORE IDENTITY FAIL: schema expected " + str(expected_schema)
        + " but got " + str(schema)
    )

if expected_ref.startswith("v") and lane == "released":
    tag_sha = run(["git", "-C", str(core_dir), "rev-parse", expected_ref + "^{commit}"])
    if head != tag_sha:
        raise SystemExit(
            "CORE IDENTITY FAIL: HEAD " + head + " is not tag " + expected_ref
        )

module_path = Path(module)
in_checkout = False
try:
    module_path.relative_to(core_dir)
    in_checkout = True
except ValueError:
    pass
in_controlled_venv = module.startswith(sys.prefix)
in_allowed_root = any(
    _in_root(module_path, root) for root in allowed_roots
)
if not (in_checkout or in_controlled_venv or in_allowed_root):
    raise SystemExit("CORE IDENTITY FAIL: module path is not controlled: " + module)

print("CORE IDENTITY VERIFIED")