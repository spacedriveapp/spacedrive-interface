# Spacedrive Interface Development Guide

This repository holds the React UI for Spacedrive, the TypeScript client, the Tauri desktop app and the frozen React Native app. The daemon, the CLI, the wire API and the GPUI client live in spacedriveapp/spacedrive. Read `README.md` first.

## Commands

```bash
bun install            # install dependencies (Bun 1.3.4)
bun run typecheck      # tsc for the desktop app and everything it imports
bun run lint           # eslint
bun run test           # unit tests for packages/interface and packages/ts-client
cargo clippy           # the Tauri crates
cd apps/tauri && bun run tauri:dev   # desktop app with a development daemon
```

## Rules

- Keep type safety from the generated wire types in `packages/ts-client/src/generated/types.ts`. Never cast to `any` and never redefine a backend type by hand. The hooks in ts-client are typed by wire method; use them.
- Never edit `generated/types.ts` by hand. It comes from spacedrive (`bun run generate-types` in packages/ts-client).
- A change that needs a new daemon API starts in spacedriveapp/spacedrive. Develop against your branch with `SD_CORE_DIR`, then move the pin in the root `Cargo.toml` once the core change has merged.
- Every spacedriveapp/spacedrive git dependency in `Cargo.toml` uses the same rev. Move them together.
- `apps/mobile` is frozen. Keep it compiling; do not add features to it.
- Tabs for indentation, no emojis, `cargo fmt` for Rust, `tracing` macros instead of `println!` in Rust.
- Explain why in comments, not what. No placeholder comments.
