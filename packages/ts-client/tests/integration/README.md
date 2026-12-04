# ts-client bridge tests

These suites run the ts-client and its React hooks against a real Spacedrive
daemon. Each one reads a bridge config, connects over TCP, and checks what the
daemon returns and the events it sends after the suite changes files on disk.

## Architecture

The runner in `harness/` replaces the Rust test harness these suites started
with. For each suite it:

1. Creates a temporary root and starts `sd-daemon` on a data directory inside
   it, as a named instance so it gets its own port and never touches a daemon
   on 6969. Default sources stay off.
2. Creates a library with `sd-cli library create` and reads the device slug
   from `sd-cli status`.
3. Writes the suite's fixture tree into the root, tracks it with `sd-cli
   sources track` and waits for the walk to finish. The search suite also
   browses a second directory, which no source tracks, until the listing
   answers with every file. The bulk moves suite waits for content
   identification as well.
4. Writes the bridge config and runs `bun test --config bunfig.toml <suite>`
   with `BRIDGE_CONFIG_PATH` pointing at it.
5. Stops the daemon with SIGTERM and removes the root. A failed suite keeps its
   root and prints the end of the daemon log.

`harness/suites.ts` holds each suite's fixtures and config file name.

### Bridge config

| Key | Meaning |
| --- | --- |
| `socket_addr` | TCP address of the daemon, such as `127.0.0.1:7164` |
| `rpc_secret` | The secret the daemon wrote to `rpc.secret` |
| `library_id` | The suite's library |
| `device_slug` | The daemon's device slug, which physical paths are addressed by |
| `source_path` | The tracked source root (not in the browse streaming config) |
| `browsed_dir_path` | A directory no source tracks (search and browse streaming) |
| `test_data_path` | The suite's temporary root |

## Running the tests

You need `sd-daemon` and `sd-cli` from one spacedriveapp/spacedrive build.
Download them from the `nightly` prerelease, or build them there with
`cargo build --release --bin sd-daemon --bin sd-cli`.

```bash
bun install

cd packages/ts-client
SD_BIN_DIR=/path/to/spacedrive/target/release bun run test:bridge
```

`SD_BIN_DIR` finds the binaries under their cargo names (`sd-daemon`,
`sd-cli`) or their release asset names (`sd-daemon-linux-x86_64`,
`sd-linux-x86_64`). `SD_DAEMON_BIN` and `SD_CLI_BIN` name them directly.

Run some suites by name, and list the names with `--list`:

```bash
bun run test:bridge search browse-streaming
bun run test:bridge --list
```

| Variable | Effect |
| --- | --- |
| `SD_BRIDGE_TMPDIR` | Where suite roots go. Defaults to the system temp directory, or `~/.sd-bridge-tests` on macOS, where the temp directory gets no file events. |
| `SD_BRIDGE_KEEP=1` | Keep the roots of suites that pass. |

To run one suite against a daemon you started yourself, write a bridge config
by hand and run `bun test` with `BRIDGE_CONFIG_PATH` set:

```bash
BRIDGE_CONFIG_PATH=/path/to/config.json \
	bun test --config packages/ts-client/tests/integration/bunfig.toml \
	packages/ts-client/tests/integration/search.test.ts
```

CI runs every suite in `.github/workflows/bridge.yml` against the nightly
binaries. A manual run of that workflow can name a spacedrive ref, which builds
the binaries from that ref instead.

## Suites

| Name | File | What it checks |
| --- | --- | --- |
| `file-moves` | `useNormalizedQuery.test.ts` | A file moved between two folders leaves one listing and joins the other with the same UUID. |
| `folder-rename` | `useNormalizedQuery.folder-rename.test.ts` | A renamed folder replaces the old name in its parent's listing and keeps its UUID. |
| `bulk-moves` | `useNormalizedQuery.bulk-moves.test.ts` | Twenty files moved out of a subfolder reach the root listing once each, with their ids and paths updated, and leave the subfolder's listing. |
| `file-delete` | `useNormalizedQuery.file-delete.test.ts` | Three deleted files leave the folder's listing by name and by id. |
| `search` | `search.test.ts` | `search.files` finds files across the library, under a source path, and in a browsed directory, with and without type filters. |
| `browse-streaming` | `browse-streaming.test.ts` | Browsing an untracked directory streams its files as events, and the event buffer replays them to a late subscriber. |

The `useNormalizedQuery` suites sleep a few seconds after changing files,
because the watcher batches changes before it emits events.

## DOM environment

The hook suites import `./setup` first. It registers Happy DOM's globals so
React Testing Library can render hooks, and it silences React's act() warning,
which daemon events trigger by design.

## Debugging

- Pass `debug: true` to `useNormalizedQuery` to log each event it handles.
- Set `SD_BRIDGE_KEEP=1` and read the daemon logs under
  `<root>/data/instances/<instance>/logs/` and `<root>/data/daemon.out.log`.
- No events usually means the walk had not finished, the subscription's path
  scope does not match the listing's path, or the wait after the change was too
  short.
