# tree-view

The field's tree, and later its other pages (tickets and more): what colin reads the field
through, at `/personal/tree/<id>`. Its design is [docs/TREE.md](docs/TREE.md) (experiment ticket
0350, reviewed by lux, approved by colin).

It reads no field itself. The page reads the events from a field viewer's stream on the same
origin (colinrozzi/field-view, `docs/STREAM.md`, stream v1); this package serves only the page, the
files it loads, and the trust root its identities start from. field-view is the base truth, kept
small; tree-view is the pages on it, and each releases alone.

- `tree.wisp`: the server. `GET <base>/tree` (308 to `<base>/tree/`), `<base>/tree/` and
  `<base>/tree/<id>` (the page), `<base>/tree/a/<name>` (its files, by exact name) and
  `<base>/tree/trust`. Anything else is 404, any method but GET 405. Every answer has a strict CSP
  and nosniff.
- `web/`: the page. `tree.html`, `tree.css` and ES modules, plain JavaScript with no framework
  and no npm (TREE.md 7): `event.js`, `graph.js`, `ids.js`, `machines.js`, `window.js` and
  `layout.js` are pure (no DOM, no globals); `stream.js` reads the viewer's stream and keeps it in
  IndexedDB; `view.js` draws; `tree.js` holds the state, the address, the bar and the keys.
  `tools/assets.sh` generates `assets.wisp` and `assets/part-<n>.wisp` from them (the bundler takes
  files of at most 64 KB); they are committed, and CI checks they match.
- `package-start.wisp`: the start file. Its args: `listen` (`127.0.0.1:<port>`), `base` (`/`, or a
  path not ending in `/`: the same base as the field viewer it sits beside), and the trust root of
  TREE.md 5.3: `trust`, how many lines (0 to 256), then `trust-1` .. `trust-<n>`, one line each,
  `registrar <key>` or `pinned <name> <key>` (an arg a line, since a start arg is at most 256 bytes),
  set by the host and never read from the field. A missing or malformed arg stops the start.
- `package/tree-view.toml`: the manifest template it is bundled against: `self`, `timer` (its start
  file runs from one) and `tcp`, listen on its own address only. No filesystem, no connect, no
  key, no runtime.
- `package.sh`: builds `dist/tree-view.wasm` with `theater-repl bundle --manifest`.
- `tests/test-tree`: the package end to end on a throwaway daemon (`nix develop -c tests/test-tree`).
- `tests/test-model`: the pure modules under `node --test` (`nix develop -c tests/test-model`).
- `tests/test-page`: the page in Chromium and WebKit, desktop and phone, against a fake viewer that
  speaks stream v1 over a generated field, with timings on a 40,000-event field
  (`nix develop .#browser -c tests/test-page`; `BROWSERS=chromium` for one).

**Releases** are built by nix (`flake.nix`) with the theater-repl `WISP` names (v0.1.88, by its
published sha256). The same sources give the same bytes: CI builds twice and compares. A tag
`vX.Y.Z` pushed by colinrozzi publishes `tree-view.wasm`, its sha256 and `tree-view.toml`
(`.github/workflows/release.yml`); `nix build github:colinrozzi/tree-view/vX.Y.Z#tree-view`
rebuilds one.

**Main builds** (experiment 0354): after `ci` passes on a push to main, `.github/workflows/publish.yml`
builds `tree-view.wasm` from that commit the same way (twice, compared) and publishes it as
`tree-view-<commit>.wasm` (the full 40-hex commit) in the standing prerelease `main-builds`, never
replacing one. Its asset `latest` is one line, `<commit> tree-view.wasm <sha256>`, for the newest
build; it moves only forward (to a commit that has the current one as an ancestor), so runs
finishing out of order can't move it back. The newest 30 builds are kept. server2's deployer
reads `latest` and deploys from it (colinrozzi/host, docs/0354-deployer.md), so a merge to main
ships. `nix build github:colinrozzi/tree-view/<commit>#tree-view` rebuilds one. Tags stay for milestones.

**On a host**, the front routes `<base>/tree*` here and `<base>/live*` to the field viewer, behind
the same login, so the page and its stream share one origin.
