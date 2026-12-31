#!/usr/bin/env python3
"""Build and inspect a portable Step Code plugin ZIP for ProofLoop.

Includes only the declarative plugin files plus the runnable ProofLoop package
files (no node_modules, no credentials, no run artifacts).
"""
import sys
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_OUT = ROOT / "dist" / "proofloop-0.1.0.zip"

FILES = [
    "step.plugin.json",
    ".claude-plugin/plugin.json",
    ".step-plugin/marketplace.json",
    "skills/proofloop/SKILL.md",
    "commands/proof.md",
    "package.json",
    "package-lock.json",
    "bin/proofloop.js",
    "src/claims.js",
    "src/cli.js",
    "src/judge.js",
    "src/loop.js",
    "src/receipt.js",
    "src/recorder.js",
    "src/stepfun.js",
    "src/util.js",
    "src/video.js",
    "demo/app/server.js",
    "demo/app/public/app.js",
    "demo/app/public/dashboard.html",
    "demo/app/public/login.html",
    "demo/app/public/styles.css",
    "demo/apply-fix.js",
    "demo/reset.js",
    "demo/scenarios/broken-login.json",
    "demo/scenarios/done-broken.md",
    "demo/scenarios/request.md",
]


def main() -> int:
    out = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else DEFAULT_OUT
    if out.exists():
        raise SystemExit(f"Refusing to overwrite existing archive: {out}")
    out.parent.mkdir(parents=True, exist_ok=True)
    entries = []
    for rel in FILES:
        path = ROOT / rel
        if not path.is_file() or path.is_symlink():
            raise SystemExit(f"Missing or non-regular plugin file: {rel}")
        entries.append((path, rel))
    with ZipFile(out, "x", compression=ZIP_DEFLATED, allowZip64=False) as zf:
        for path, rel in entries:
            zf.write(path, arcname=rel)
    with ZipFile(out) as zf:
        stored = [i.filename for i in zf.infolist()]
        if stored != [rel for _, rel in entries]:
            raise SystemExit("Archive entries do not match expected file list")
        if zf.testzip() is not None:
            raise SystemExit("Archive CRC check failed")
    print(f"built {out} ({out.stat().st_size} bytes, {len(entries)} files)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
