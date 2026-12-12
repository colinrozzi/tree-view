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
- `web/`: the page's sources (`tree.html`, `tree.js`, `tree.css`). `tools/assets.sh` generates
  `assets.wisp` from them, one Wisp string per file; it is committed, and CI checks it matches.
- `package-start.wisp`: the start file. Its args: `listen` (`127.0.0.1:<port>`), `base` (`/`, or a
  path not ending in `/`: the same base as the field viewer it sits beside), `registrars` (`-`, or
  64-hex keys `k1,k2`) and `pinned` (`-`, or `name:key,name:key`), the trust root of TREE.md 5.3,
  set by the host and never read from the field. A missing or malformed arg stops the start.
- `package/tree-view.toml`: the manifest template it is bundled against: `self`, `timer` (its start
  file runs from one) and `tcp`, listen on its own address only. No filesystem, no connect, no
  key, no runtime.
- `package.sh`: builds `dist/tree-view.wasm` with `theater-repl bundle --manifest`.
- `tests/test-tree`: end to end on a throwaway daemon (`nix develop -c tests/test-tree`).

**Releases** are built by nix (`flake.nix`) with the theater-repl `WISP` names (v0.1.88, by its
published sha256). The same sources give the same bytes: CI builds twice and compares. A tag
`vX.Y.Z` pushed by colinrozzi publishes `tree-view.wasm`, its sha256 and `tree-view.toml`
(`.github/workflows/release.yml`); `nix build github:colinrozzi/tree-view/vX.Y.Z#tree-view`
rebuilds one.

**On a host**, the front routes `<base>/tree*` here and `<base>/live*` to the field viewer, behind
the same login, so the page and its stream share one origin.
