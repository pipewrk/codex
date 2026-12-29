#!/usr/bin/env python3
"""Personal CLI entry point for the host's existing managed Codex App Server."""

import os
import sys
from pathlib import Path


VALUE_OPTIONS = {
    "-c", "--config", "--enable", "--disable", "--remote", "--remote-auth-token-env",
    "--env", "-i", "--image", "-m", "--model", "-p", "--profile", "-s", "--sandbox",
    "-C", "--cd", "--add-dir", "-a", "--ask-for-approval", "--local-provider", "--color",
    "-o", "--output-last-message", "--output-schema", "--cyber-access-program", "--thread-source",
}
ADMIN_COMMANDS = {
    "login", "logout", "mcp", "plugin", "app-server", "remote-control", "completion",
    "update", "doctor", "sandbox", "debug", "apply", "queue", "archive", "delete",
    "migrate-rollouts", "migrate-nfs-db", "unarchive", "exec-server", "features",
    "help", "tcp-tunnel", "git-credential",
}


def argument_parts(argv):
    """Identify options and positional arguments without treating option values as commands."""
    skip_value = False
    for index, argument in enumerate(argv):
        if skip_value:
            skip_value = False
            continue
        if argument == "--":
            break
        option = argument.split("=", 1)[0]
        is_option = argument.startswith("-") and argument != "-"
        yield index, option if is_option else argument, is_option
        skip_value = is_option and option in VALUE_OPTIONS and "=" not in argument


def managed_resume_arguments(argv, command_index, parts):
    # Thread source applies to new or forked threads. The remote daemon keeps the
    # existing thread's source and validates the exact UUID on Exec resume.
    sources = [index for index, option, is_option in parts if is_option and option == "--thread-source"]
    if len(sources) == 1 and sources[0] > command_index:
        start = sources[0]
        if "=" in argv[start]:
            argv = argv[:start] + argv[start + 1:]
        elif start + 1 < len(argv) and not argv[start + 1].startswith("-"):
            argv = argv[:start] + argv[start + 2:]
    return [*argv[:command_index + 1], "--remote", "unix://", *argv[command_index + 1:]]


def managed_arguments(argv, *, socket, distinct_home=False):
    parts = list(argument_parts(argv))
    options = {value for _, value, is_option in parts if is_option}
    positionals = [(index, value) for index, value, is_option in parts if not is_option]
    index, command = positionals[0] if positionals else (None, None)

    if distinct_home or command in ADMIN_COMMANDS or options & {"-h", "--help", "-V", "--version"}:
        return argv
    if options & {"--no-daemon", "--oss", "--local-provider"}:
        raise ValueError("Use a separate CODEX_HOME for standalone execution. This home uses the managed Codex daemon.")
    if options & {"--remote", "--cloud"}:
        return argv
    if command == "review":
        raise ValueError("Managed Codex 0.178 cannot attach the review subcommand. Use exec resume with a review prompt.")
    if command in {"exec", "e"}:
        subcommand = positionals[1][1] if len(positionals) > 1 else None
        if subcommand != "resume":
            raise ValueError(
                "Managed Exec needs an existing thread UUID to preserve the project. "
                "Start new project work through the native broker or the managed interactive client."
            )
        if socket.is_socket():
            return managed_resume_arguments(argv, index, parts)
    elif socket.is_socket():
        return ["--remote", "unix://", *argv]

    raise ValueError("Shared Codex socket unavailable. Check systemctl --user status codex-remote.service.")


def main():
    home = Path.home()
    managed_home = home / ".codex"
    config_home = Path(os.environ.get("CODEX_HOME", str(managed_home))).expanduser()
    binary = managed_home / "packages/app-server-daemon/current/bin/codex"
    try:
        argv = managed_arguments(
            sys.argv[1:],
            socket=managed_home / "app-server-control/app-server-control.sock",
            distinct_home=config_home.resolve() != managed_home.resolve(),
        )
    except ValueError as error:
        sys.exit(str(error))
    os.execv(str(binary), [str(binary), *argv])


if __name__ == "__main__":
    main()
