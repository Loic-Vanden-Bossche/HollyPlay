#!/bin/sh
# Extract the pinned distribution binary and configuration from standard input.
set -eu
umask 077
dir="$HOME/.local/share/hollyplay-registry"
unit="$HOME/.config/systemd/user/hollyplay-registry.service"
test ! -e "$dir" && test ! -e "$unit" || exit 1
test "$(uname -m)" = x86_64
test "$(loginctl show-user "$(id -un)" -p Linger --value)" = yes
mkdir -p "$dir/data" "$(dirname "$unit")"
tar -xf - -C "$dir" registry config.yml hollyplay-registry.service
chmod 700 "$dir/registry"
install -m 600 "$dir/hollyplay-registry.service" "$unit"
systemctl --user daemon-reload
systemctl --user enable --now hollyplay-registry.service
curl --retry 5 --retry-connrefused -fsS http://127.0.0.1:5297/v2/ >/dev/null
