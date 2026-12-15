# Changelog

## Unreleased (experiment 0350, step 5)

- The window is every event within 3 steps of the anchor (experiment 0359), each event's newest 20
  children, 2,000 at most, replacing the 40/400/300 budgets. A card where the window ends has
  "↑ N earlier" and "↓ N later": a click adds up to 20 there (ancestors through main parents;
  descendants breadth first, newest first), into the drawn layout, moving no card. The expansions
  and the step count are in the address (`?x=<id>-u20,...&steps=4`). The bar's "Show earlier" is
  the root's earlier, "Show more" one more step.
- Zoomed out, a card's colour is its age on a fixed scale (experiment 0358), not its rank among the
  cards drawn (0357): stops at a minute, an hour, a day and a week, log(age) between them, the
  claimed time capped at now. A legend shows the stops, and the cards recolour each minute.
- The ticket reader (web/tickets.js): a ticket card shows its counted number, status, agent, pr and
  note, by the desktop's rules, with "who" the name verified against id/; a step that doesn't count
  is shown as ignored, with why. web/sha256.js gives the genesis check (sm1 id) synchronously.

## v0.1.3 (2026-12-13, experiment 0350)

- Catching up as a peer does (field-view's STREAM.md 2.6, `pull`): from no cursor or the cache's, the
  page reads the node's pull replies, 16 a request, then the stream for what is new. parsePull reads
  them by length with bounds (a reply at most 4 MiB, a record at most 1 MiB, exact headers) and keeps
  only whole replies (lux). A viewer without `pull` is read as before (the snapshot, or the stream).
  On a 40,000-event field the first card came after 0.25 s, from 1.1 s by the snapshot.

## v0.1.2 (2026-12-13, experiment 0350)

- While a big field is still coming in, the status says how many events have arrived
  ("catching up · 34,000 events"), and an empty tree says it is catching up rather than a bare
  Loading (server2, 12-13: a first load there streams the whole shared field).

## v0.1.1 (experiment 0350)

- The trust root comes as one start arg a line: `trust` (how many, 0 to 256), then `trust-1` ..
  `trust-<n>`, each `registrar <key>` or `pinned <name> <key>`. v0.1.0's `registrars` and `pinned`
  are gone: a start arg is at most 256 bytes, and server2's ten pinned keys didn't fit in one
  (host #36's VM test: "arg pinned is over 256 bytes").

## v0.1.0 (2026-12-12, experiment 0350)

- docs/TREE.md: the tree's design, moved here from field-view#5 where it was reviewed and approved.
- The package: `tree.wisp` serves the tree's page (a placeholder until the page lands), its files
  from `web/` by exact name, and the trust root from its `registrars` and `pinned` args. Its
  manifest grants a listen address and a timer only.
- Built reproducibly by nix with theater-repl v0.1.88; tests/test-tree; CI and release workflows.
- The page's model (step 2): events, the graph and main parents, identities from a pinned trust
  root and refs, machines as cards, the window; tests/test-model.
- The layout (step 3): grow mode, new cards placed without moving any, folds, thread mode.
- The page (step 4): the stream client and its IndexedDB cache, the plane (virtual drawing, pipes,
  zoom, pan), thread mode, the bar (refs, find, show earlier and more), keys, the open panel;
  tests/test-page in Chromium and WebKit.
