#!/usr/bin/env bash
# One-time host enrollment for the adapter release identity and fixed hooks.
# Run as the existing owner; privileged operations are explicit and scoped.
set -euo pipefail
[[ $(id -un) == jasonnathan && $(id -u) != 0 ]] || { echo 'run as the enrolled Atlas service owner' >&2; exit 2; }
repo=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
template=/home/jasonnathan/Repos/@theGeekist/estate-release-template
template_revision=ceb168a5565348c875aae004bbad9e8810875053
template_sha=ce8e63402d707fb39a5e9e683f8d739dbb2d4853b8aa1672b7a5c30fac0d4dac
[[ $(git -C "$template" rev-parse HEAD) == "$template_revision" && $(sha256sum "$template/bin/promote" | cut -d' ' -f1) == "$template_sha" ]] || { echo 'shared release helper does not match its qualified pin' >&2; exit 2; }
[[ $(readlink /srv/codex/current) =~ ^releases/[a-f0-9]{40}$ && $(stat -c %U /srv/codex) == root && $(stat -c %U /srv/codex/releases) == root ]] || { echo 'Atlas service home changed; reconcile current ownership before installing' >&2; exit 2; }
if ! getent passwd codex-release >/dev/null; then sudo -n /usr/sbin/useradd --system --create-home --home-dir /var/lib/codex-release --shell /usr/sbin/nologin --groups jasonnathan codex-release; fi
[[ $(getent passwd codex-release | cut -d: -f7) == /usr/sbin/nologin ]] || { echo 'codex-release account has an unexpected login shell' >&2; exit 2; }
sudo -n install -d -o root -g root -m 0755 /usr/local/libexec/estate-release-template /usr/local/libexec/codex-worker-release
sudo -n install -o root -g root -m 0755 "$template/bin/promote" /usr/local/libexec/estate-release-template/promote
for file in publish-release.sh restart health stop adapters.py; do sudo -n install -o root -g root -m 0755 "$repo/integration/worker-mcp/deploy/$file" "/usr/local/libexec/codex-worker-release/$file"; done
sudo -n install -o root -g root -m 0644 "$repo/integration/package-manifest.sh" /usr/local/libexec/codex-worker-release/package-manifest.sh
sudo -n install -o root -g root -m 0440 "$repo/integration/worker-mcp/deploy/codex-release.sudoers" /etc/sudoers.d/codex-release
sudo -n visudo -cf /etc/sudoers.d/codex-release
sudo -n install -o root -g root -m 0644 "$repo/integration/worker-mcp/systemd/codex-adapter-publish@.service" /etc/systemd/system/codex-adapter-publish@.service
sudo -n chgrp codex-release /srv/codex
sudo -n chmod 1775 /srv/codex
sudo -n chgrp codex-release /srv/codex/releases
sudo -n chmod 3775 /srv/codex/releases
sudo -n chown -h codex-release:codex-release /srv/codex/current
if [[ -L /srv/codex/previous ]]; then sudo -n chown -h codex-release:codex-release /srv/codex/previous; fi
sudo -n install -d -o root -g jasonnathan -m 2770 /srv/codex/incoming
sudo -n systemctl daemon-reload
sudo -n -u codex-release test -x /usr/local/libexec/estate-release-template/promote
sudo -n -u codex-release test -x /usr/local/libexec/codex-worker-release/publish-release.sh
echo 'Codex adapter release authority installed; no candidate was promoted.'
