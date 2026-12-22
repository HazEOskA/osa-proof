#!/usr/bin/env python3
"""Populate a local file Maven repository by iterating Gradle offline
builds and downloading each missing module with curl (for sandboxes
where Java TCP egress is blocked but curl works).

Usage:
  OSA_MAVEN_LOCAL=~/workspace/tools/maven-local \
  python3 scripts/fetch-maven-deps.py -- <gradle command...>
The gradle command must include:
  -I scripts/maven-local.init.gradle --offline
with OSA_MAVEN_PROXY=file://$OSA_MAVEN_LOCAL
"""
import os
import re
import subprocess
import sys
from pathlib import Path

LOCAL = Path(os.environ.get("OSA_MAVEN_LOCAL", Path.home() / "workspace/tools/maven-local"))
UPSTREAMS = [
    "https://dl.google.com/dl/android/maven2",
    "https://repo.maven.apache.org/maven2",
    "https://plugins.gradle.org/m2",
]
MISSING_RE = re.compile(
    r"(?:Could not find|No cached version of|Could not resolve) "
    r"([\w.-]+):([\w.-]+):([\w+()-]+(?:\.[\w+()-]+)*)"
)


def curl(url: str) -> tuple[int, bytes]:
    proc = subprocess.run(
        ["curl", "-sL", "-w", "\n%{http_code}", url], capture_output=True, timeout=300
    )
    body, _, code = proc.stdout.rpartition(b"\n")
    return (int(code) if code.strip().isdigit() else 0), body


def fetch_module(group: str, artifact: str, version: str, force: bool = False) -> bool:
    rel = f"{group.replace('.', '/')}/{artifact}/{version}"
    dest = LOCAL / rel
    if not force and dest.exists() and any(dest.iterdir()):
        return True
    for base in UPSTREAMS:
        # Google Maven has no directory listing; canonical file names
        # are tried directly, listing (Maven Central) adds classifiers.
        names = [f"{artifact}-{version}.{ext}" for ext in ("pom", "module", "jar", "aar")]
        code, listing = curl(f"{base}/{rel}/")
        if code == 200:
            files = sorted(set(re.findall(rb'href="([^"/]+)"', listing)))
            for f in files:
                name = f.decode()
                if not name.endswith("/") and name not in names:
                    names.append(name)
        got = False
        dest.mkdir(parents=True, exist_ok=True)
        for name in names:
            if name.endswith((".asc", ".md5", ".sha1", ".sha256", ".sha512")):
                continue
            code, body = curl(f"{base}/{rel}/{name}")
            if code == 200 and body:
                (dest / name).write_bytes(body)
                got = True
        if got:
            print(f"fetched {group}:{artifact}:{version} from {base}", flush=True)
            return True
    print(f"NOT FOUND {group}:{artifact}:{version}")
    return False


def fetch_file(group: str, artifact: str, version: str, filename: str) -> bool:
    rel = f"{group.replace('.', '/')}/{artifact}/{version}"
    dest = LOCAL / rel
    dest.mkdir(parents=True, exist_ok=True)
    for base in UPSTREAMS:
        code, body = curl(f"{base}/{rel}/{filename}")
        if code == 200 and body:
            (dest / filename).write_bytes(body)
            print(f"fetched file {filename} from {base}", flush=True)
            return True
    print(f"NOT FOUND file {filename}")
    return False


def main() -> int:
    argv = sys.argv[1:]
    if argv and argv[0] == "--":
        argv = argv[1:]
    if not argv:
        print(__doc__)
        return 2
    LOCAL.mkdir(parents=True, exist_ok=True)
    for iteration in range(1, 301):
        proc = subprocess.run(argv, capture_output=True, text=True, timeout=900)
        out = proc.stdout + proc.stderr
        if proc.returncode == 0:
            print(out[-3000:])
            print(f"BUILD PASS after {iteration} iteration(s)")
            return 0
        missing = sorted(set(MISSING_RE.findall(out)))
        # "Could not find baseLibrary-8.7.2.jar (group:artifact:version)"
        file_missing = sorted(set(re.findall(
            r"Could not find ([\w.-]+\.(?:jar|aar)) \(([\w.-]+):([\w.-]+):([\w+()-]+(?:\.[\w+()-]+)*)\)",
            out,
        )))
        fresh = [
            m for m in missing
            if not (LOCAL / m[0].replace(".", "/") / m[1] / m[2]).exists()
            or not any((LOCAL / m[0].replace(".", "/") / m[1] / m[2]).iterdir())
        ]
        if not fresh and not file_missing:
            print(out[-5000:])
            print("No new missing modules to fetch; build still failing.")
            return 1
        print(f"iteration {iteration}: fetching {len(fresh) + len(file_missing)} module(s)", flush=True)
        for group, artifact, version in fresh:
            fetch_module(group, artifact, version)
        for filename, group, artifact, version in file_missing:
            fetch_module(group, artifact, version, force=True)
            fetch_file(group, artifact, version, filename)
    print("iteration limit reached")
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
