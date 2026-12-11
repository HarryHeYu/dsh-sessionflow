#!/usr/bin/env python3
"""R30 Plugin mutation gate: no eighth tool, no required additive parameter.

Each mutation is applied to a disposable source copy; the R30 surface test must
fail. The checkout is never modified. Directories can be redirected with
R30_PLUGIN_MUTATION_TMPDIR / R30_PLUGIN_MUTATION_REPORT_DIR.
"""
from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Dict, List, Optional, Tuple

REPO = Path(__file__).resolve().parents[1]
NODE = Path(os.environ.get("NODE_BIN", "node"))
Replacement = Tuple[str, str, str, int]

MUTATIONS: List[Dict[str, object]] = [
    {
        "name": "M9",
        "description": "plugin gains an eighth tool",
        "replacements": [(
            "src/index.ts",
            "      evidenceVerifyTool(bridge),\n    ];\n",
            "      evidenceVerifyTool(bridge),\n"
            "      currentWorkTool(bridge),  // MUTATION\n"
            "    ];\n",
            1,
        )],
        "test": "tests/r30-surface.test.ts",
        "grep": "R30 T8a",
    },
    {
        "name": "M10",
        "description": "additive metadata becomes a required parameter",
        "replacements": [(
            "src/tools/current-work.ts",
            "    parameters: {\n      repo: {\n",
            "    parameters: {\n"
            "      required: ['repo'],  // MUTATION\n"
            "      repo: {\n",
            1,
        )],
        "test": "tests/r30-surface.test.ts",
        "grep": "R30 T8d",
    },
    {
        "name": "M11",
        "description": "plugin reimplements the planner",
        "replacements": [(
            "src/tools/current-work.ts",
            "import { defineTool } from '@deepseek-ai/dsh-tools';\n",
            "import { defineTool } from '@deepseek-ai/dsh-tools';\n"
            "const plan_continuation = 1;  // MUTATION\n"
            "void plan_continuation;\n",
            1,
        )],
        "test": "tests/r30-surface.test.ts",
        "grep": "R30 T8c",
    },
]


def _normalized(text: str) -> str:
    return text.replace("\r\n", "\n")


def check_anchors() -> None:
    for mutation in MUTATIONS:
        for rel, old, _new, count in mutation["replacements"]:  # type: ignore[index]
            path = REPO / rel
            text = _normalized(path.read_text(encoding="utf-8"))
            if text.count(old) < count:
                raise RuntimeError("anchor missing {0}x in {1}".format(count, path))
    print("R30 PLUGIN MUTATION ANCHORS: OK")


def _ignore(_dir: str, names: List[str]) -> List[str]:
    return [n for n in names if n in {".git", ".pytest_cache", "__pycache__"}]


def _apply(dst: Path, mutation: Dict[str, object]) -> None:
    for rel, old, new, count in mutation["replacements"]:  # type: ignore[index]
        path = dst / rel
        raw = path.read_bytes()
        crlf = b"\r\n" in raw
        text = _normalized(raw.decode("utf-8"))
        if text.count(old) < count:
            raise RuntimeError("anchor missing in copied {0}".format(rel))
        updated = text.replace(old, new, count)
        if crlf:
            updated = updated.replace("\n", "\r\n")
        path.write_bytes(updated.encode("utf-8"))


def _run_one(root: Path, mutation: Dict[str, object], report_dir: Optional[Path]) -> bool:
    name = str(mutation["name"])
    dst = root / name
    shutil.copytree(REPO, dst, ignore=_ignore)
    _apply(dst, mutation)

    tmp = Path(os.environ.get("R30_PLUGIN_MUTATION_TMPDIR", str(REPO.parent / "tmp")))
    tmp.mkdir(parents=True, exist_ok=True)
    env = dict(os.environ)
    env.pop("NODE_OPTIONS", None)
    env["TMPDIR"] = env["TMP"] = env["TEMP"] = str(tmp)
    env["SESSIONFLOW_R30_TMPDIR"] = str(tmp)
    env["VOYAGER_NO_SYNC"] = "1"

    build = subprocess.run(
        [str(NODE), str(dst / "node_modules" / "typescript" / "bin" / "tsc"),
         "-p", str(dst / "tsconfig.json")],
        cwd=str(dst), env=env, capture_output=True, text=True,
        encoding="utf-8", errors="replace", timeout=300,
    )
    if build.returncode != 0:
        output = build.stdout + "\n" + build.stderr
        caught = True
    else:
        proc = subprocess.run(
            [str(NODE), "--experimental-strip-types", "--test",
             str(dst / str(mutation["test"]))],
            cwd=str(dst), env=env, capture_output=True, text=True,
            encoding="utf-8", errors="replace", timeout=300,
        )
        output = proc.stdout + "\n" + proc.stderr
        grep = str(mutation["grep"])
        caught = proc.returncode != 0 and grep in output
    if report_dir is not None:
        report_dir.mkdir(parents=True, exist_ok=True)
        (report_dir / (name + ".log")).write_text(
            output, encoding="utf-8")
    if caught:
        print("{0} FAILED_AS_EXPECTED — {1}".format(name, mutation["description"]), flush=True)
        return True
    print("{0} NOT_CAUGHT — {1}".format(name, mutation["description"]), flush=True)
    if report_dir is None:
        sys.stdout.write(output[-4000:])
        sys.stdout.flush()
    return False


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check-anchors", action="store_true")
    args = parser.parse_args()
    check_anchors()
    if args.check_anchors:
        return 0
    report_env = os.environ.get("R30_PLUGIN_MUTATION_REPORT_DIR")
    report_dir = Path(report_env) if report_env else None
    tmp_root = Path(os.environ.get("R30_PLUGIN_MUTATION_TMPDIR", str(REPO.parent / "tmp")))
    tmp_root.mkdir(parents=True, exist_ok=True)
    failures: List[str] = []
    with tempfile.TemporaryDirectory(prefix="r30-plugin-mutation-", dir=str(tmp_root)) as scratch:
        root = Path(scratch)
        for mutation in MUTATIONS:
            try:
                ok = _run_one(root, mutation, report_dir)
            except Exception as exc:
                ok = False
                print("{0} RUNNER_ERROR — {1!r}".format(mutation["name"], exc), flush=True)
            if not ok:
                failures.append(str(mutation["name"]))
    if failures:
        print("R30 PLUGIN MUTATIONS: FAIL ({0})".format(", ".join(failures)))
        return 1
    print("R30 PLUGIN MUTATIONS: PASS (M9-M11 all FAILED_AS_EXPECTED)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
