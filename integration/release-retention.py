#!/usr/bin/env python3
"""Keep native release payloads named by actual selection and execution."""
import argparse
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
from datetime import datetime, timezone

DIGEST = re.compile(r"[a-f0-9]{64}")
RELEASE = re.compile(r"[0-9][0-9A-Za-z.+-]*-([a-f0-9]{16})-[a-f0-9]{12}")
BUILD = re.compile(r"builds-[a-f0-9]{12}\.[A-Za-z0-9]{8}")
HOSTS = ("atlas", "fedora", "chris")


def atomic_text(path, text):
    fd, temporary = tempfile.mkstemp(prefix=f".{path.name}.", dir=path.parent)
    try:
        with os.fdopen(fd, "w") as output:
            output.write(text)
            output.flush()
            os.fsync(output.fileno())
        os.replace(temporary, path)
        directory = os.open(path.parent, os.O_RDONLY | os.O_DIRECTORY)
        try:
            os.fsync(directory)
        finally:
            os.close(directory)
    finally:
        Path(temporary).unlink(missing_ok=True)


def selected(install):
    link = install / "current"
    if not link.exists() and not link.is_symlink():
        return None
    target = link.resolve(strict=True)
    if target.parent != install / "releases" or not RELEASE.fullmatch(target.name):
        raise ValueError("Unexpected shared CLI selection")
    return target.name


def selection_record(state, install):
    """Commit the old selection only when the native pointer really moved."""
    record = state / "atlas-cli-selection.json"
    pending = state / "atlas-cli-selection.pending"
    current = selected(install)
    if pending.exists():
        intent = json.loads(pending.read_text())
        if current == intent["current"]:
            atomic_text(record, json.dumps(intent) + "\n")
            pending.unlink()
        elif current != intent["previous"]:
            raise ValueError("Shared CLI changed outside its activation intent")
    if not record.exists():
        return None
    data = json.loads(record.read_text())
    if data["current"] != current:
        return None
    for name in (data["current"], data["previous"]):
        if name is not None and not RELEASE.fullmatch(name):
            raise ValueError("Invalid recorded CLI release")
    return data


def activate(state, install, target, privileged):
    if target.parent != install / "releases" or not RELEASE.fullmatch(target.name):
        raise ValueError("Unexpected shared CLI target")
    if target.is_symlink() or not target.is_dir():
        raise ValueError("Shared CLI target is not an installed release")
    selection_record(state, install)
    current = selected(install)
    if current == target.name:
        return
    intent = {"current": target.name, "previous": current}
    atomic_text(state / "atlas-cli-selection.pending", json.dumps(intent) + "\n")
    (state / "retention-requested").touch()
    command = ["sudo", "-n", "--"] if privileged else []
    link = install / "current.new"
    subprocess.run([*command, "ln", "-sfnT", f"releases/{target.name}", str(link)], check=True)
    subprocess.run([*command, "mv", "-Tf", str(link), str(install / "current")], check=True)
    selection_record(state, install)


def live_executables(privileged=False):
    paths = []
    protected = []
    for pid in Path("/proc").iterdir():
        if not pid.name.isdecimal():
            continue
        link = pid / "exe"
        try:
            paths.append(os.readlink(link))
        except PermissionError:
            protected.append(str(link))
        except (FileNotFoundError, ProcessLookupError):
            continue
    if privileged and protected:
        # readlink exits 1 without diagnostics for processes that have exited.
        result = subprocess.run(
            ["sudo", "-n", "--", "readlink", "--", *protected],
            capture_output=True, text=True, check=False,
        )
        if result.returncode not in (0, 1) or result.stderr:
            raise ValueError("Cannot verify shared release process references")
        paths.extend(result.stdout.splitlines())
    return {Path(p.removesuffix(" (deleted)")) for p in paths if p.startswith("/")}


def contains_executable(directory, live):
    return any(path.is_relative_to(directory) for path in live)


def drop(path, privileged=False):
    if privileged:
        subprocess.run(
            ["sudo", "-n", "--", "rm", "-r", "--one-file-system", "--", str(path)],
            check=True,
        )
    elif path.is_symlink() or not path.is_dir():
        path.unlink(missing_ok=True)
    else:
        shutil.rmtree(path)


def link_build(build, retained):
    link = build / "package"
    if not link.exists() and not link.is_symlink():
        link.symlink_to(retained, target_is_directory=True)


def retain_build(state, source, digest, *, compact=False):
    """Move a verified build payload or replace a verified duplicate with a link."""
    if source.name != "package" or source.parent.parent != state:
        return False
    build = source.parent
    if not BUILD.fullmatch(build.name) or not DIGEST.fullmatch(digest):
        return False
    if not source.is_dir() or source.is_symlink() or contains_executable(source, live_executables()):
        return False
    retained = state / "packages" / digest
    if retained.is_symlink():
        raise ValueError("Unexpected canonical package link")
    atomic_text(build / "package-sha256", digest + "\n")
    if not retained.exists():
        if compact:
            raise ValueError("Canonical package was not published")
        os.rename(source, retained)
    elif compact:
        drop(source)
    link_build(build, retained)
    return True


def pins(state, install, live):
    record = selection_record(state, install)
    if record is None:
        print("Preserving legacy releases until the first recorded shared CLI activation")
        releases = {path.name for path in (install / "releases").iterdir()
                    if RELEASE.fullmatch(path.name)}
        digests = {path.name for path in (state / "packages").iterdir()
                   if DIGEST.fullmatch(path.name)}
    else:
        releases = {record["current"], record["previous"]} - {None}
        digests = set()
    install_pending = state / "atlas-cli-selection.pending"
    if install_pending.exists():
        releases.add(json.loads(install_pending.read_text())["current"])
    native_releases = set(releases)
    other_paths = set()
    for host in HOSTS:
        applied = state / f"{host}.applied"
        if applied.exists():
            release = applied.read_text().strip()
            if release:
                native_releases.add(release)
        pending = state / f"{host}.pending"
        if pending.exists():
            lines = pending.read_text().splitlines()
            if len(lines) != 2 or not lines[1].startswith("/"):
                raise ValueError(f"Invalid {host} activation reference")
            native_releases.add(lines[0])
            other_paths.add(Path(lines[1]).resolve())
    desired = state / "desired-package"
    if desired.exists():
        lines = desired.read_text().splitlines()
        if not lines or len(lines) > 2 or not lines[0].startswith("/"):
            raise ValueError("Invalid desired package reference")
        other_paths.add(Path(lines[0]).resolve())
    for release in native_releases:
        match = RELEASE.fullmatch(release)
        if not match:
            raise ValueError("Invalid durable release reference")
        digests.add(match[1])
    for path in other_paths | live:
        for parent, pattern in ((install / "releases", RELEASE), (state / "packages", DIGEST)):
            if path.is_relative_to(parent) and path != parent:
                name = path.relative_to(parent).parts[0]
                match = pattern.fullmatch(name)
                if parent == install / "releases" and match:
                    releases.add(name)
                    digests.add(match[1])
                elif match:
                    digests.add(name)
    return releases, digests, other_paths


def build_digest(build):
    marker = build / "package-sha256"
    try:
        digest = (marker.read_text().strip() if marker.is_file() else
                  json.loads((build / "qualification.json").read_text())["package_sha256"])
    except (FileNotFoundError, TypeError, ValueError, KeyError):
        return None
    return digest if isinstance(digest, str) and DIGEST.fullmatch(digest) else None


def prune(state, install, *, privileged=False, daily=False, live=None):
    today = datetime.now(timezone.utc).date().isoformat()
    last = state / "retention-day"
    requested = state / "retention-requested"
    if daily and not requested.exists() and last.exists() and last.read_text().strip() == today:
        return
    roots = (state, state / "packages", install, install / "releases")
    if any(root.is_symlink() or not root.is_dir() for root in roots):
        raise ValueError("Unexpected native release storage root")
    live = live_executables(privileged) if live is None else live
    releases, digests, other_paths = pins(state, install, live)
    package_root = state / "packages"
    for build in sorted(state.glob("builds-*")):
        if not BUILD.fullmatch(build.name) or build.is_symlink() or not build.is_dir():
            continue
        package = build / "package"
        digest = build_digest(build)
        pinned = digest and any(digest.startswith(pin) for pin in digests)
        canonical = None
        if pinned:
            candidate = package_root / digest
            if candidate.is_dir() and not candidate.is_symlink():
                canonical = candidate
        selected_path = package in other_paths or contains_executable(package, live)
        if not selected_path:
            if package.is_symlink():
                resolved = package.resolve()
                if resolved.parent == package_root and DIGEST.fullmatch(resolved.name):
                    if not any(resolved.name.startswith(pin) for pin in digests):
                        drop(package)
            elif package.is_dir() and (canonical or not pinned):
                if canonical:
                    atomic_text(build / "package-sha256", digest + "\n")
                drop(package)
            if canonical:
                link_build(build, canonical)
        helper = build / "bwrap"
        if helper.is_file() and helper not in live:
            drop(helper)
    for item in sorted(package_root.iterdir()):
        if DIGEST.fullmatch(item.name):
            if any(item.name.startswith(pin) for pin in digests):
                continue
        elif not re.fullmatch(r"\.(?:incoming|publish)\.[A-Za-z0-9]{8}", item.name):
            continue
        if item not in other_paths and not contains_executable(item, live):
            drop(item)
    for item in sorted((install / "releases").iterdir()):
        if item.name in releases or contains_executable(item, live):
            continue
        if RELEASE.fullmatch(item.name) or re.fullmatch(r"\.staging\.[A-Za-z0-9]{8}", item.name):
            drop(item, privileged)
    atomic_text(last, today + "\n")
    requested.unlink(missing_ok=True)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("operation", choices=("activate", "retain-build", "compact-build", "prune"))
    p.add_argument("state", type=Path)
    p.add_argument("path", type=Path)
    p.add_argument("value", nargs="?")
    p.add_argument("--daily", action="store_true")
    p.add_argument("--sudo", action="store_true")
    args = p.parse_args()
    if args.sudo and args.path != Path("/opt/codex"):
        p.error("Privileged retention uses the shared /opt/codex distribution")
    if args.operation == "retain-build":
        raise SystemExit(0 if retain_build(args.state, args.path, args.value) else 1)
    if args.operation == "compact-build":
        retain_build(args.state, args.path, args.value, compact=True)
    elif args.operation == "activate":
        activate(args.state, args.path, Path(args.value), args.sudo)
    else:
        prune(args.state, args.path, privileged=args.sudo, daily=args.daily)
