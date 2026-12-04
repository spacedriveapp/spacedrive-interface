# Spacedrive Interface

The React user interface for [Spacedrive](https://github.com/spacedriveapp/spacedrive): the web UI that `sd-server` serves, the Tauri desktop app, and the frozen React Native mobile app. Everything here talks to a Spacedrive daemon over its JSON-RPC API. The daemon, the CLI and the native GPUI client live in spacedriveapp/spacedrive.

This repository was split out of spacedriveapp/spacedrive at commit `723724bdb615b0094f231ae44bffe67722555f47` (tag `split-from-spacedrive@723724b`). The history of every moved path came along with paths unchanged, so `git log` and `git blame` still work, and PR numbers in old commit messages point at spacedriveapp/spacedrive.

## Layout

| Path | What it is |
|---|---|
| `packages/interface` | The React UI shared by the web and desktop apps |
| `packages/ts-client` | The TypeScript client for the daemon: transport, hooks, normalized cache and the generated wire types |
| `packages/assets` | Icons, images, sounds and their generated TypeScript index |
| `packages/config` | Shared TypeScript config |
| `apps/web` | The Vite shell around the UI that `sd-server` embeds |
| `apps/tauri` | The Tauri desktop app (Rust in `src-tauri`, `sd-tauri-core` and `crates/`) |
| `apps/mobile` | The React Native app, frozen as it was at the split |
| `docs/react` | Notes on the React UI |

## Requirements

- [Bun](https://bun.sh) 1.3.4, the version `package.json` and CI pin
- Rust, at the version `rust-toolchain.toml` pins, for the desktop app
- On Linux, the WebKitGTK development packages Tauri needs (see `.github/workflows/ci.yml`)

## Develop

```bash
bun install
bun run typecheck
bun run lint
bun run test
```

Run the web UI against a daemon you already started:

```bash
cd apps/web
bun run dev
```

Run the desktop app. It builds and starts a development daemon for you:

```bash
cd apps/tauri
bun run tauri:dev
```

## The spacedrive pin

The desktop app's Rust crates depend on crates in spacedriveapp/spacedrive through git dependencies, all at one commit set in the root `Cargo.toml`. The daemon and CLI that the app bundles, and the videos extension, are built from that same commit, so a desktop build always ships a daemon that speaks the API it was built against.

`scripts/core.sh rev` prints the pinned commit. `scripts/core.sh dir` prints the spacedrive checkout the sidecar scripts build from: a shallow checkout of the pinned commit kept in `.spacedrive-core/`, or your own checkout when `SD_CORE_DIR` points at one. Use `SD_CORE_DIR=../spacedrive` to work against an unmerged spacedrive branch. The script warns when that checkout is not at the pinned commit.

To move the pin, change every `rev` on the spacedriveapp/spacedrive git dependencies in `Cargo.toml` together, then run `cargo update -w` and commit the lockfile.

## Wire types

`packages/ts-client/src/generated/types.ts` is generated from the Rust types in spacedrive. Until the generated types are published to npm as `@spacedrive/core-types`, the file stays committed here. To regenerate it from the pinned commit (or `SD_CORE_DIR`):

```bash
cd packages/ts-client
bun run generate-types
```

## License

Apache-2.0. See `LICENSE` and `NOTICE`.
