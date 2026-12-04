#!/usr/bin/env bash
# Builds sd-mobile-core for every installed iOS and Android Rust target and
# copies the iOS static libraries into the native module. This replaces
# `cargo xtask build-mobile`, which lived in spacedriveapp/spacedrive before
# the app moved here.
set -euo pipefail

root="$(cd "$(dirname "$0")/../../.." && pwd)"
cd "$root"

installed="$(rustup target list --installed)"
has_target() { grep -qx "$1" <<<"$installed"; }

build() {
	echo "  Building for $2 ($1)..."
	cargo build --release -p sd-mobile-core --target "$1"
}

if [ "$(uname -s)" = Darwin ]; then
	built_ios=0
	for target in aarch64-apple-ios aarch64-apple-ios-sim; do
		if has_target "$target"; then
			IPHONEOS_DEPLOYMENT_TARGET=18.0 build "$target" "iOS"
			built_ios=1
		fi
	done
	if [ "$built_ios" = 0 ]; then
		echo "No iOS targets installed. Run: rustup target add aarch64-apple-ios aarch64-apple-ios-sim"
	fi
fi

built_android=0
for target in aarch64-linux-android x86_64-linux-android; do
	if has_target "$target"; then
		build "$target" "Android"
		built_android=1
	fi
done
if [ "$built_android" = 0 ]; then
	echo "No Android targets installed. Run: rustup target add aarch64-linux-android x86_64-linux-android"
fi

libs="apps/mobile/modules/sd-mobile-core/ios/libs"
mkdir -p "$libs/device" "$libs/simulator"
if [ -f target/aarch64-apple-ios/release/libsd_mobile_core.a ]; then
	cp target/aarch64-apple-ios/release/libsd_mobile_core.a "$libs/device/"
	echo "  Copied device library"
fi
if [ -f target/aarch64-apple-ios-sim/release/libsd_mobile_core.a ]; then
	cp target/aarch64-apple-ios-sim/release/libsd_mobile_core.a "$libs/simulator/"
	echo "  Copied simulator library"
fi

echo "Mobile core build complete. Libraries are in $libs"
