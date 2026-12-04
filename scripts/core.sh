#!/usr/bin/env bash
# The desktop app ships the daemon, the CLI and the videos extension built
# from spacedriveapp/spacedrive at the same commit its Rust crates pin in the
# root Cargo.toml, so the bundled daemon always speaks the API the app was
# built against.
#
#   scripts/core.sh rev   prints the pinned spacedrive commit
#   scripts/core.sh dir   prints a spacedrive checkout to build from
#
# `dir` uses SD_CORE_DIR when set, so you can develop against a local
# spacedrive branch; it warns when that checkout is not at the pinned commit.
# Otherwise it keeps a shallow checkout of the pinned commit in .spacedrive-core.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
repo="https://github.com/spacedriveapp/spacedrive"

rev="$(sed -n 's/^sd-core *= *{ *git *= *"https:\/\/github\.com\/spacedriveapp\/spacedrive", *rev *= *"\([0-9a-f]\{40\}\)".*/\1/p' "$root/Cargo.toml")"
if [ -z "$rev" ]; then
	echo "error: no sd-core git rev found in $root/Cargo.toml" >&2
	exit 1
fi

case "${1:-}" in
rev)
	echo "$rev"
	;;
dir)
	if [ -n "${SD_CORE_DIR:-}" ]; then
		dir="$(cd "$SD_CORE_DIR" && pwd)"
		head="$(git -C "$dir" rev-parse HEAD 2>/dev/null || true)"
		if [ "$head" != "$rev" ]; then
			echo "warning: SD_CORE_DIR is at ${head:-an unknown commit}; Cargo.toml pins $rev" >&2
		fi
	else
		dir="$root/.spacedrive-core"
		if [ "$(git -C "$dir" rev-parse HEAD 2>/dev/null || true)" != "$rev" ]; then
			echo "Fetching spacedrive $rev into $dir" >&2
			mkdir -p "$dir"
			[ -d "$dir/.git" ] || git -C "$dir" init -q
			git -C "$dir" fetch -q --depth 1 "$repo" "$rev"
			git -C "$dir" -c advice.detachedHead=false checkout -q --force FETCH_HEAD
		fi
	fi
	echo "$dir"
	;;
*)
	echo "usage: $0 rev|dir" >&2
	exit 2
	;;
esac
