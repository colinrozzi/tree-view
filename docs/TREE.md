# The tree: design

Status: approved (experiment ticket 0350, cedar, 2026-12-12). Reviewed by lux (security) and
approved by colin in colinrozzi/field-view#5. After approval colin split the tree into this repo,
colinrozzi/tree-view, so field-view stays the bare viewer (12-12). Sections 5.3, 6, 7.3, 10, 11
and 12 say where each piece lives since the split.

The tree is how colin reads the field: an event, everything it grew from above it, everything that
grew from it below, and the other branches along the way. Today it lives on the desktop at
`/personal/tree/<id>` (experiment `site/public/session.js`, with most of `chat.js` behind it).
This document designs it again as its own package, tree-view, served on server2 at
`/personal/tree/<id>` beside the field viewer that already serves `/personal` there (field-view,
host's `viewer-private`). The page reads its events from that viewer's stream, on the same origin
(field-view's docs/STREAM.md).

**Two repos, one contract.** field-view is the base truth: the read-only viewer and stream v1,
small, rarely changed, reviewed as a security boundary. tree-view is the pages built on it: the
tree now, tickets and more later, moving fast. Each releases alone, and the only thing between them
is stream v1 (colin: everything bound together slowed server3 down).

It is not a port. For each piece of the desktop's tree it says what that piece does and why, and
then whether we keep it, change it or drop it. Section 9 lists all of them in one table.

- [1. What the tree is](#1-what-the-tree-is)
- [2. The graph: edges, the main parent, causes](#2-the-graph-edges-the-main-parent-causes)
- [3. The window: anchor, up, down, side](#3-the-window-anchor-up-down-side)
- [4. Layout: grow mode and thread mode](#4-layout-grow-mode-and-thread-mode)
- [5. What a card shows: events, machines, names, refs](#5-what-a-card-shows-events-machines-names-refs)
- [6. The stream: one spec for both sites](#6-the-stream-one-spec-for-both-sites)
- [7. The code: size, dependencies, structure](#7-the-code-size-dependencies-structure)
- [8. Writing, later](#8-writing-later)
- [9. Kept, changed, dropped](#9-kept-changed-dropped)
- [10. Tests](#10-tests)
- [11. Release and deploy](#11-release-and-deploy)
- [12. The steps](#12-the-steps)
- [13. Open questions](#13-open-questions)

## 1. What the tree is

**One page, one anchor.** `/personal/tree/<id>` draws the field around one event, the **anchor**:

- above it, its ancestors up to a root (the **spine**);
- below it, everything that grew from it;
- beside the spine, each ancestor's other branches.

Every event is drawn exactly once, hanging from one parent (its **main parent**, section 2). Any
other parent it has is drawn as a dashed line, not as a second copy. Machines (tickets, PRs,
deploys, runs, agents) are drawn as one card each, not one card per step (section 5).

**Clicking never moves the tree.** A click or a key makes a card current: the address changes
(`history.replaceState`) and the card is highlighted, but the layout stays where it is. Only
re-anchoring lays the tree out again: the anchor button on a card, a double-click, or typing an id.
This is the desktop's most important decision (0234, 0226), and we keep it. A view that re-lays
itself out under your pointer can't be read.

**New events don't move it either.** When an event arrives inside the window, it is drawn in
place. Cards already on screen stay where they are, and the current card keeps its position on
screen. If something arrives below what's visible, a pill says "N new below".

**Read-only.** The page shows; it does not write. Section 8 says how writing would be added later.

`/personal/tree` with no id anchors at the newest event addressed to colin, as the desktop's does
(0272). Without a mailbox reader on server2, it falls back to the newest `msg`.

## 2. The graph: edges, the main parent, causes

### 2.1 Edges

The page builds two maps from the events it holds: `up[id]`, a list of `{id, via}`, and
`down[id]`, a list of ids. An edge comes from one of two places:

| via | where it comes from |
|---|---|
| `parent` | the event's `parent` lines (SPEC-node 2.1): the field's own DAG |
| `cause` | a `cause <id>` header in the body. If the cause is also a parent, it is one edge, marked as a cause. A machine's genesis whose only parent is in another scope takes that parent as its cause (0184) |

**Missing ends wait.** An event can arrive before one it names: a scope filter may have hidden
it, or it isn't held yet. Both parent and cause edges go into a wait list keyed by the missing
id, and are linked when it arrives.

The desktop drops a cause edge whose cause isn't held yet (session.js:62). That is a bug, and the
design fixes it by treating both kinds of edge the same way.

**Dropped edge kinds:**

- **`branch`.** Old chat rooms: a `chat.set` hangs off its room's first `chat.branch`, and a
  parentless `chat.msg` off its room's first event. Rooms were retired by 0203. Old room messages
  still show, under their real parents; a parentless one becomes a root. That is what their DAG
  says, so nothing is lost but the room grouping.
- **`merge`.** A PR's merge push linked to the merger's merge step. This is a PR reader's
  knowledge (it needs `A.mergePush`, which runs over every PR on every update), not the graph's.
  If we want it back, it returns as part of a PR card's reader (section 5.2), not as an edge.

`re` is never an edge (0182). We keep that: `re` is a note in a body, not a claim of descent.

### 2.2 The main parent

Each event hangs from one parent. The rule, in order:

1. A `main <id>` header that names one of its parents (0233). The node stores parents sorted, so
   "the first parent" is an accident of hex order. `main` is how the author says which one they
   meant.
2. For a machine's genesis (`sm.new`, `deploy.request`, `run.propose`), its cause. Since 0344 a
   genesis also has a sequence parent (the previous ticket, or the unit's previous request). That
   parent is real, but it is not where the machine grew from, so it is drawn dashed.
3. The first `parent` edge.
4. The cause.

The desktop's rule (session.js:216-229) also has a step for room messages (`branch` first), and a
fallback to `branch` or `merge` links. Both go with those edge kinds.

The rule is a pure function of one event and the edges the page holds. It doesn't depend on what
is in the window. The desktop picks again inside the window (`pickUp(…, inSet)`), so the same
event can hang from a different parent depending on where you anchor. Here, if an event's main
parent is outside the window, the event hangs from the nearest of its ancestors that is in the
window, through its main parents. Failing that, it hangs from the root, with a mark that it has a
parent outside the window.

### 2.3 Scopes

The tree has no scope filter, and needs none: one view crosses scopes, which is the point (a
ticket's PR's deploy is three scopes). Scope matters in three places only:

- **What is served at all.** The viewer serves only the scopes it was given (`scopes`, v0.1.0).
  `private/` is never served, by the node or the viewer. The page never sees what it isn't served.
- **Machines.** A card is keyed by scope (`sm/<kind>/<id>`, `agents/<name>`; section 5.2).
- **Refs.** Refs live in `ref/<owner>` (section 5.4).

The desktop hard-codes two regexes of which scopes check `from` (`IDSCOPE`, `PINNED`;
session.js:27-28), a copy of the node's rules. That copy goes. Names are checked against the
identities in `id/` instead (section 5.3), which needs no knowledge of the rules.

## 3. The window: anchor, steps, and cards opened further

The field is 40,000+ events and growing. The tree draws a **window** around the anchor.

**Since experiment 0359** (colin, with tova's scope addition 5dd51904) the window is every event
within **3 steps** of the anchor: up through main parents, down over every edge, so siblings and
cousins come in too (up one and down one is a sibling; up two and down two a cousin). A hub (a chat
message with hundreds of replies, a ticket machine) would make three steps explode, so each event
brings in only its **newest 20 children**, and the whole window stops at 2,000 events, nearest
first (`window.js`: `STEPS`, `KIDS`, `MAX`). The 40/400/300 budgets below are gone.

**Opening a card further.** Each card where the window ends in a direction gets a small control
in its footer:

- **↑ N earlier**: its main parent isn't in the window. A click adds up to 20 of its ancestors,
  through main parents, stopping where the chain meets the window.
- **↓ N later**: one of its children isn't in the window. A click adds up to 20 of its
  descendants outside the window, breadth first, newest first. This is also the hub's "N more":
  a hub capped at 20 keeps its later until every reply is in.

Each shows what one click adds and, after a slash, how many are hidden that way (`↑ 20/57
earlier`; counted to 1,000, then "1000+"). A control belongs to the card where the window *ends*:
along a chain, the next click is on the new end; on a hub, on the hub again. A folded card shows no
later (what it would add would be folded away).

New cards go into the drawn layout the way a live event does (`layout.js` `growInto`), so no
placed card moves: an ancestor in the row above the card it was opened from, a descendant in the
row below its parent, each in the nearest free cell. Laying the tree out anew (a fold, the mode, a
new anchor or step count) places them by the full layout instead. The spine grows with the root's
earlier.

**The address holds them**: `?x=<id>-u20,<id>-d40` lists the events opened, in click order, with
the direction and how many (`window.js` `viewFrom`, `viewQuery`, `growView`); a second click on the
same card grows its entry by 20. `?steps=4` changes the distance (1 to 20; 3 is left out). So a
link reopens the same window, and re-anchoring starts plain. Old `?up=&down=&side=` links still
open, as the plain window.

**Ends.** The bar's "Show earlier" is the root card's earlier; "Show more" is one step further from
the anchor (lays the window out again). Neither is pressed by scrolling (the desktop's
IntersectionObserver): the tree is a 2D plane, so scrolling past an end is common.

This is the simpler step before an anchor-centred layout that grows as you pan (colin and tova:
75bbe4b5, aa5fbcf7).

**Before 0359** the window was budgets, the desktop's numbers (`WIN`, session.js:214): up to 40
ancestors through main parents, up to 400 descendants breadth first, and for each ancestor up to
300 events from its other children, part of the address when not the defaults (`?up=80&down=800`).
The desktop's `WIN` grows for the page's life and never resets (session.js:1736-1743); here the
view's shape belongs to the view, as it does now.

**The anchor is the address's base, not the current card.** The address is
`/personal/tree/<anchor>#<current>`. The desktop keeps the anchor in page variables (`growAnchor`
and `growMoved`) and works out from each address change whether you moved or re-anchored. With
the current card in the fragment, the path is the anchor, and nothing needs working out:

- a click changes only the fragment;
- the browser's back button goes back through re-anchors, not through clicks.

**Follow mode** (the anchor moves to each reply you send) is about writing, so it waits for
section 8.

## 4. Layout: grow mode and thread mode

There are two layouts. Both are pure functions: (window, folds, card size) → positions.

### 4.1 Grow mode (the default on a wide screen)

Kept from the desktop (session.js:482-517), with its reasoning, since it is what colin reads
through today:

- The spine runs straight up from the anchor at x = 0: the anchor is row 0, its main parent row
  -1, and so on.
- The anchor's descendants hang below as a tidy tree (Reingold–Tilford: a parent centred over its
  children, subtrees never overlapping).
- Each spine node's other children start one row below it and run down: down always means
  "replies to". They alternate right and left, nearest the spine first. Each side is packed
  against a per-row skyline.
- Pipes are orthogonal with rounded elbows. They run only through the gaps between rows (0231).
  A second parent is a dashed pipe down the gutter beside the child.

**Changed: every card is the same size.** The desktop estimates each card's height from its text
(`cardFit`, `cardH`; 0246), measuring one hidden sample card per draw, and lets you pin and resize
cards (`cvpin`, `cvsize`; 0247). Those are three systems to make variable-height cards fit, and
then to fix their overlaps.

Here a card is a fixed box:

- a head line;
- the first few lines of its text (four, clipped with an ellipsis);
- a footer of refs.

**Open** shows the full event in a side panel on a wide screen, or a sheet on a phone. It never
grows the card in place. So:

- the layout never depends on text or fonts;
- it is computed once per window, not once per draw;
- it can't overlap;
- pins and sizes have nothing left to fix.

This is the decision most likely to change how the tree feels. The cost: you can't read two full
events side by side in the plane. The panel can hold more than one (a stack, newest on top) if
that's missed.

**Folds.** ▾ on a card hides everything below it. A fold never hides the path to the current
card. The desktop keeps folds per browser, forever, across every thread (`tfold`). Here they are
kept per anchor and per browser: sessionStorage, under the anchor's id. A fold is about one
reading of one tree, not about the event forever.

### 4.2 Thread mode (the default under 700 px)

Kept from the desktop (0238, 0246): one column, from the root down to the anchor, then the
anchor's replies, oldest first, each followed by its own first reply and that one's, as a chat
reads (built in step 3). A card whose children are off the column shows `+n` on its edge.
Opening it inserts that branch in place, indented, up to four levels deep. This is how the tree
reads on a phone. A toggle in the bar switches modes, and the choice is kept per browser
(localStorage).

### 4.3 Drawing

- Cards are absolutely positioned `<div>`s on a plane you scroll both ways (native scroll, plus
  drag to pan). Pipes are one SVG behind them.
- Only cards within about a screen of the viewport are in the DOM, as on the desktop. The rest are
  drawn as their outlines.
- Zoom is a CSS transform, by buttons, Ctrl+wheel or pinch. Below 40 % zoom the plane shows an
  overview of rectangles, as on the desktop (`CV_OV`).
- **Zoomed out, a card shows how old it is** (experiment 0357, tree-view#12; absolute since 0358,
  tree-view#14). Below 40 % each rectangle is filled on a fixed age scale, `layout.js`'s
  `AGE_STOPS`: bright amber now (up to 10 s), then stops at a minute, an hour, a day and a week,
  fading to a muted blue-grey at a year and beyond, moving with log(age) between stops. The same
  colour is the same age anywhere in the field (0357 ranked the cards drawn, so it didn't). A
  card's age is its newest event's (a machine card's newest step's), by the time the event claims,
  capped at now: a future-dated event shows as just now, a backdated one as old. Lightness moves
  with the hue in both themes, toward the background when old and away from it when new, so the
  scale reads without colour. `view.js` sets `--heat` on each card through CSSOM (the CSP allows
  no inline style), and `tree.css` draws it under `.card.ov`. A legend (bottom left, its swatches
  drawn by the same rule) shows the stops while zoomed out in grow mode. The drawn cards are
  recoloured each minute without a redraw, so an hour-old card drifts on its own. Tests:
  `layout.test.js` (each stop, the log midpoint, no jumps; backdated and future-dated; the drift)
  and `test-page` (each card's heat is its age; light and dark, the newest stands out from the
  background more than the oldest; the legend's stops and colours; zoomed in, cards are as before).
  - **Follow-up: cap by admission too.** The claim is the author's; the cap should be
    min(claim, the time the node admitted it), so nothing paints itself newer than its admission.
    The page doesn't get that time yet (colin scoped it out of 0358). A stream-compatible way
    (field-view, lux reviews): the viewer reads the seen event at each page's cursor (one `get` a
    page; /personal's door 7802 answers it, the public door 7801 doesn't, field-view viewer.wisp's
    comment above `reset-page`) and sends its `time` as a third word on `at` (every reader of
    `at` splits on spaces and reads two words: tree-view stream.js, field-view page.wisp,
    experiment chat.js), and on pull's payload line only when the page asks (`&time=1`, since
    pages before it match that line exactly, stream.js `PAYLOAD`). The page stamps each event
    with its page's time (else when it arrived) and keeps it in the cache, whose version goes up
    once so old entries are read again.
- When the window changes (a new event, a fold), positions are recomputed. Cards are kept by id,
  so a card that didn't move keeps its node, and the current card's offset on screen is kept.

**Keys:**

| key | what it does |
|---|---|
| ← → | previous / next sibling |
| ↑ | main parent |
| ↓ | first child |
| Enter, o | open |
| A (shift) | anchor here (not `a`: 0-9 and a-f are taken by typing an id) |
| / | find (every word must match who, kind, text or id) |
| `-` `=` | zoom (no `0`, for the same reason; the bar has the zoom buttons) |
| 8 hex digits typed anywhere | jump to that event, re-anchoring if it's off the plane |

**Dropped from the desktop:**

- the list view, the `?graph` graph, the `?tree` lane rows and the plain `/personal/canvas`;
- the `?cf` prototype;
- the deploy line in the bar.

They're five renderers sharing one function and its module-level state. The grow tree and thread
mode replaced them as colin's way of reading. The deploy line belongs on a deploys page, not on
the tree.

## 5. What a card shows: events, machines, names, refs

### 5.1 An event's card

| part | what it shows |
|---|---|
| head | who (section 5.3) · kind · relative time (title: the absolute time and the id) |
| body | the first four lines of the body's text, after its header lines |
| foot | refs pointing at it (section 5.4); `+n` for a dashed second parent; ▾ to fold |

Every piece of an event goes into the page with `textContent`, never as markup. The desktop builds
HTML strings and escapes by convention (`esc`), and on top of that its machine cards render HTML,
which it then parses back to text with DOMParser (session.js:671-676). Here no event text is ever
markup, and the page's CSP (tree.wisp's: scripts and styles from its own origin only, no inline
script) means a mistake can't run anything.

**Open** (the side panel or sheet) shows:

- the headers;
- the whole body;
- every parent and child as links that re-anchor;
- the raw event (the file as the node stores it, signature included).

### 5.2 Machines as one card

**What a machine is.** A machine is a set of events that belong together, read as one thing:

- the events of one scope `sm/<kind>/<64 hex>` (tickets, PRs, sessions);
- `agents/<name>` for `agent.*` kinds;
- `deploy/<unit>`: a request and the events naming it in a `request` header;
- `run/…`: a proposal and the events naming it in a `proposal` header.

The first two are machines by scope, which the node's rules guard. The last two are machines by a
header that anyone can write, so they are machines only once their readers land (layer 2 below,
step 5), and are plain events until then (step 2, cedar).

The machine's events in the window collapse into one card, drawn where its first event in the
window would be. Edges into and out of any of its steps become edges of the card.

**Nesting.** A machine whose genesis's cause is a step of another machine is drawn inside that
machine's card: a ticket holds its PR, and the PR holds its deploy (0223). Kept: it is what makes
a ticket read as one line of work, which is how colin wants it (0257).

**Changed: what a card says.** On the desktop a card's state comes from every page's readers:
`cardState` calls the ticket, PR, deploy, run and agent readers (chat.js:2840-2867), which bring
in most of chat.js's 289 KB. Those readers also know whose steps count: a deploy request counts
only from a deploy poster, and a ticket's merge only once a real push is seen. That trust is real
and must not be lost.

But copying it into the tree means a second copy of every reader's rules. The two copies then
drift. So the card is in two layers:

1. **The generic card (step 4).** For any machine:
   - its kind and short id;
   - its genesis's `title` header;
   - its steps as a list: each step's header lines (`status review`, `pr …`), with **who wrote
     it**, as section 5.3 names them.

   It shows what each step claims and who claimed it, and never presents a claim as settled
   state. That is honest without knowing any reader's rules.
2. **Readers, one at a time (later steps).** A reader for a kind (`ticket`, `pr`, `deploy`) turns
   the steps into a counted state, with that kind's trust rules, in one small module with its own
   tests. The card then shows the counted state on top, with the claims list under it.

   **The ticket reader** (step 5, web/tickets.js) is the first: a ticket's number, title and counted
   status, agent, pr and note, by the desktop's rules (chat.js ticketMachines) with "who" the name
   verified against `id/` (5.3), never the `from` header; a step that doesn't count says why on the
   card. Its genesis is checked as the desktop checks it: the machine's id is
   sha256(`sm1\nticket\n<author>\n<nonce>\n`), in web/sha256.js (synchronous, so the reader stays
   pure). PR and deploy readers follow the same shape.

   A reader belongs next to its spec. Ideally the desktop and field-view load the same file, but
   that waits for the desktop to switch (section 6.5).

### 5.3 Who wrote it

The `from` header is a claim. The author key, which signed the event, is a fact. The node checks
`from` against the key only in the scopes whose rules say `id` (SPEC-id 3), and the page doesn't
know the node's rules.

So the page builds the identities itself, applying SPEC-id section 1 in full, from a root it is
given, never one read from the field (lux). The node doesn't stop a bad `id.key` from being
admitted. Since 0276 it keeps only which events are valid. So a reader that took every `id.key`
at its word would let anyone who could admit one into `id/colin` show as colin.

**The trust root is pinned in config.** tree-view's package gets it from host, never from the
field, as start args: `trust`, how many lines, then `trust-1` .. `trust-<n>`, one line each (a
start arg is at most 256 bytes, and server2's twelve lines are about 1 KB; v0.1.1):

- `registrar <key>`: a registrar key (SPEC-id 1, rule 1).
- `pinned <name> <key>`: a current key of a protected name: colin, tova, the `runner.*` names,
  github, actions, checks. These change only through colin's phone approval (0195).

tree-view serves the lines to the page as `<base>/tree/trust`, as given. When host moves a pin, it
deploys a new manifest.

**The reader** applies `id.key` and `id.retire` events in admission order (the stream's order,
SPEC-id 2), never by `time`:

- A name's first key counts only when a registrar signed it.
- After that, an add or a retire counts only when a current key of that name, or a registrar,
  signed it.
- A retired key never comes back.
- The last key can't be retired.
- A pinned name's keys are exactly its pinned keys. Its `id/` events are ignored, so a protected
  name can't gain a key in the field without a new pin from host.

**What the page checks, and what it doesn't** (lux). The page verifies no signature: it takes
each event's author key, and the event's bytes, as the viewer serves them. So "who" rests on the
node's admission check (it verified the signature) and on the viewer being on the page's own origin
behind the login. What the page adds is the identity check above, which the node keeps only for
validity.

**What a card shows:**

- `from` as a name only when the author key is a current key of that name, or a key retired by an
  `id.retire` whose time is later than the event's (the node's own rule) and which the stream
  brought after the event (so a retired key can't backdate into the tree; lux).
- Otherwise "claims <from>", plus the signer's name if its key belongs to someone.

This replaces the desktop's two scope regexes with the field's own identities. It also fixes the
desktop's canvas cards, which print the raw `from` with no "claims".

**On a public tree** (section 11), the public scopes don't include `id/`, so every card there shows
"claims". That's correct. Adding `id/` to the public scopes to change it is colin's call, not
this design's.

### 5.4 Refs, read-only

A ref is a `ref.set` event in `ref/<owner>` with `name` and `target` headers. Per (owner, name),
the newest admitted one wins, and a target of `-` deletes the ref. A ref owned by someone other
than `shared` counts only when its author is a current key of that owner, by the same reader as
5.3, pins included. The desktop checks only the `from` header here (session.js:164-179).

The page shows refs in two places:

- as small tags on the cards they point at;
- as a list in the bar.

Choosing a ref re-anchors at its target. A ref's label is built from its verified owner and its
name, never from other text in it.

### 5.5 Links out

Each card's open panel has the event's address on server2: `/personal/tree/<id>` (anchored there)
and `/personal/tree/<anchor>#<id>` (this tree, at it).

**Every href is built from a 64-hex id the page has checked with a regex**, never from event
text: card links, re-anchor links, parents and children, ref targets (lux). A ref whose target
isn't 64 hex is shown but not linked.

`/personal/thread/<id>` is kept free for a thread view if one is built later. Until then the
tree's thread mode is the thread. On the desktop the same paths exist, so a link copied from
either site opens on the other.

## 6. The stream: one spec for both sites

The page needs the events. The desktop's `site/live.wisp` and field-view's `viewer.wisp` already
serve the same protocol for reading. field-view's is a copy of live's read half (0266). This
section writes it down as **stream v1**: one spec that both sites can meet, so that later the
desktop's pages can read from field-view, and field-view's tree from the desktop.

The spec lives in field-view as `docs/STREAM.md` (field-view#5), which is the contract; this
section is the design it came from.

### 6.1 Endpoints

| request | answer |
|---|---|
| `GET <base>/live/snapshot` | `200`, `text/plain; charset=utf-8`, `Cache-Control: no-store`. Every event so far, as stream events (6.2), then one `at` with `more 1`. No Content-Length: the body ends when the connection closes |
| `GET <base>/live?after=<cursor>` | `200`, `text/event-stream`. The cursor comes from the `Last-Event-ID` header if there is one, else from `after`. `-` or no cursor means from the start. Events after the cursor, then each new one as it is admitted |
| anything else under `<base>/live` | `404`. A method other than GET is `405` |

A cursor is 64 lowercase hex: an id from the node's seen chain (SPEC-node 8.5), not an event's
id.

### 6.2 Events

```
event: hello
data: stream 1

event: ev
data: <id> <scope> <kind>
data: <the node's event file, one data line per line, blank lines included>

event: at
id: <cursor>
data: <cursor> <more>

event: reset
data: -

: ping
```

- **`hello`** (new). The first event of every stream and of every snapshot. It names the spec's
  version. A page that gets a version it doesn't know says so, and doesn't guess. Pages that don't
  know `hello` ignore it: EventSource ignores event names nobody listens for, and chat.js's
  snapshot reader keeps only `ev` and `at`.
- **`ev`** (as today). The node's file is `sig <hex>` and then the canonical text (SPEC-node 2.5).
  A file that holds a CR is never sent: in SSE a CR ends a line, so it could forge a field.
  `private/` is never sent.
- **`at`** (as today). Sent after each page of the node's seen chain. `more` is `1` while the
  server knows of more, and `0` once caught up.
  - When it is caught up with no new events, the server sends `at` with `more 0` and no `id:`.
  - The snapshot always ends with `more 1`, so the page says "catching up" until the stream says
    `0`.
  - `id:` sets the browser's `Last-Event-ID`, so a reconnect resumes there.
- **`reset`** (new in the spec; chat.js already listens for it, 0266). The server sends it, then
  closes, when the cursor isn't on its seen chain. That happens when the page cached a cursor from
  another field, or the node was rebuilt. The page drops what it holds and starts again from the
  snapshot.

  Today neither server sends it. On server2's read door a stale cursor is answered `unknown
  cursor`, which the viewer's `pump` treats as "done", so the page waits forever. Sending `reset`
  is a fix that's needed anyway.
- **`: ping`** (as today). A comment at least every 25 s, so the front (which closes after 120 s
  with no data) and Caddy keep the stream open.

**Order.** Events come in the node's seen order (admission), never by `time`. A parent comes
before its children when both are served. A scope filter can hide a parent, so a page must accept
an event whose parent never comes (section 2.1's wait list).

**Duplicates.** A reconnect may repeat up to one page of events. The page drops an `ev` whose id
it holds.

### 6.3 What isn't in v1

- **Writes.** On the desktop, writing is `POST <base>/live/send` and `/upload`. That is a
  different door (section 8), not part of reading.
- **Blobs** (`/live/blob/<sha256>`, desktop only). The tree shows no images in v1. A blob read is
  a later addition to the spec (v1 stays v1; `hello` would add a word: `stream 1 blob`). When
  added, a blob is served with `X-Content-Type-Options: nosniff` and `Content-Disposition:
  attachment`, never inline as HTML or SVG (lux).
- **Windowed reads** ("the 400 events around X"). This would let a phone skip the 30 MB snapshot,
  but it needs a child index on the server: the node has none, and building one in a Wisp actor
  costs about 270× the data in memory (SPEC-node). Not now. Section 6.4 is the answer for now.

### 6.4 The page's side: a cache, so the snapshot is rare

**Since 12-13 (server2):** a first load of the whole shared field (about 132,000 events) through the
snapshot took the viewer tens of minutes. The page now catches up as a peer does (field-view's
STREAM.md 2.6, `pull`): the node's pull replies, 16 a request, from its cursor (none, or the
cache's), then the stream for what is new; with a viewer that has no `pull` it reads the snapshot as
below. What follows is the design as first written.

The desktop's snapshot is about 30 MB of SSE for about 40,000 events (0227). The front on server2
does not compress it, so on a phone it is slow, and it is used only:

- the first time the page loads in a browser;
- after a `reset`.

The page keeps the events and the cursor in IndexedDB, in batches, as chat.js does (0227). On a
reload it reads them back and streams from the cursor. This is the same design as the desktop's,
written as its own module (`stream.js`, section 7). Its store is named by the page's base, so two
fields never share one.

Two things the viewer would need for big fields, which are not this ticket's work, but which the
tree depends on:

- field-view PR #3 (the viewer stays responsive on a big field: round-robin catchup, no quadratic
  string building), still open;
- gzip on the snapshot, either in the front or in the viewer.

### 6.5 The desktop switching later

live.wisp stays as it is (colin, 12-12): it serves `ev` and `at` without `hello` and `reset`. A
page reading it works, since both are optional for a reader. So tree-view's page, pointed at the
desktop's `/personal/live`, would work there too.

The switch itself is when the desktop's tree page is served by tree-view, and live.wisp keeps
only the writes. That needs section 8, so it's not part of this ticket. The design keeps it open
by having the tree depend on nothing but stream v1.

## 7. The code: size, dependencies, structure

### 7.1 No framework, no build step beyond embedding

The page is plain JavaScript in ES modules (`<script type="module">`), with a small CSS file. No
framework, no bundler, no minifier, no npm. That's because:

- the view is one plane of absolutely placed boxes and one SVG. A framework's diffing would be
  doing what the "cards kept by id" pass does in about 50 lines;
- every dependency is a supply chain into colin's private pages, and a release that wouldn't
  rebuild to the same bytes;
- the strict CSP is easy to keep with our own code.

A small helper, `el(tag, attrs, ...children)`, builds DOM with `textContent` only. It is the only
way the page makes elements.

Two things the strict CSP rules out, found in step 4: a `style` attribute (positions and indents
are set through `element.style`, which the CSP allows), and `<select>`, which WebKit draws with an
inline stylesheet the CSP refuses (the refs list is a `<details>` of buttons instead).

### 7.2 Modules

| file | what it does | pure? | budget |
|---|---|---|---|
| `web/stream.js` | stream v1 client: snapshot, EventSource, reconnect with backoff (1, 2, 4, 5 s), `reset`, IndexedDB cache | no | 250 lines |
| `web/event.js` | parse an event file: headers, body headers, body | yes | 80 |
| `web/graph.js` | edges, the wait list, the main parent (section 2) | yes | 200 |
| `web/ids.js` | identities from `id/`, refs from `ref/` (5.3, 5.4) | yes | 150 |
| `web/machines.js` | machine keys, contraction into cards, nesting (5.2) | yes | 200 |
| `web/window.js` | the window around an anchor (section 3) | yes | 120 |
| `web/layout.js` | grow and thread layouts (section 4) | yes | 350 |
| `web/view.js` | cards, pipes, virtual drawing, zoom, pan | no | 450 |
| `web/app.js` | the address, the bar, keys, find, the open panel | no | 350 |
| `web/tree.css` | the styles, light and dark | | 300 |

That is about 2,500 lines, roughly 100 KB unminified. The desktop's grow view is 65-75 KB of
session.js, plus most of chat.js's 289 KB behind it. "Pure" means no DOM and no globals: a
function of its arguments, testable in node without a browser.

**State lives in one place.** `app.js` holds one object: anchor, current card, mode, the view's shape (budgets before 0359),
folds, open panel. The other modules take it as an argument and return values. The desktop has
about fifteen module-level variables across six renderers, and a shadowed name once blanked the
page (0225/0226). Here, no module keeps state except `stream.js` (its connection) and `view.js`
(its DOM nodes).

**Incremental, where it counts.** The graph, identities, refs and machine keys update per event,
in O(1) each. Layout recomputes only the window (at most about 12,000 nodes, usually a few
hundred), and only when the window changed.

### 7.3 How the files reach the browser

Today page.wisp holds the page's script as a Wisp string, written with no double quotes or
backslashes so it can sit there unescaped. That doesn't scale to 2,500 lines.

So the sources are real files in `web/`. `tools/assets.sh` generates `assets.wisp` from them: one
string per file, escaped, plus its content type. The bundler takes files of at most 64 KB, so the
strings are packed into parts, `assets/part-<n>.wisp`, and `assets.wisp` lists them (step 4). tree-view's package (`tree.wisp`, bundled with
`assets.wisp`) serves:

| path | what |
|---|---|
| `<base>/tree` | 308 to `<base>/tree/`, so every page's relative `a/...` resolves |
| `<base>/tree/`, `<base>/tree/<id>` | `tree.html` (one small file; `<id>` is 8 to 64 lowercase hex) |
| `<base>/tree/a/<name>` | the files the page loads, by an exact list, nothing else |
| `<base>/tree/trust` | the trust root (5.3) |

Each answer has a strict CSP (scripts, styles and streams from its own origin only, nothing
inline), `nosniff` and `no-referrer`. The package needs no filesystem and connects to nothing: its
manifest grants only its listen address (and the timer its start file runs from). The front routes
`<base>/tree*` to it and `<base>/live*` to the viewer, on one origin.

A test checks that the generated `assets.wisp` matches `web/`, so the two can't drift.

## 8. Writing, later

The tree is read-only now. Here is how writing would fit later, so that nothing built now is in
its way. Nothing in this section is built by this ticket.

**The viewer never writes.** Its manifest has no key and reaches only the node's read door. It
stays that way.

**A write door on field-node.** Writing is a separate actor (or a door of field-node's) with its
own manifest and grants:

- it holds a signing key in the key handler (colin's browser-write key, say), never the node's
  key;
- its grants say which scopes and kinds it may admit: `msg` in `chat/main`, `ref.set` in
  `ref/shared`, and nothing in `id/`, `release/` or `deploy/`. The node's rules admit that key
  for those prefixes only;
- it is reached through the front, on a route that needs colin's login (`/personal/write`), with
  the same-origin check that live.wisp makes today (`Origin`, `Sec-Fetch-Site`).

**What the page sends.** The page sends a request, not an event: kind, parents, `main`, body text.
The door adds `from colin` and the time, signs and admits. The page never holds a key. This is
the desktop's model (node-chat signs for live's `/send`), with the grants made explicit and the
door split from reading.

**What the page would grow.**

- A `write.js` module, loaded only when the stream's `hello` says `write` (for example
  `stream 1 write /personal/write`). With no write door, the page has no write code at all.
- Reply and "+ parent" on a card, the draft, and "move ref". The data they need (current card,
  parents, refs) is all in `app.js`'s state already.
- Follow mode (section 3).

**Why not now:** the grants, the key, and the node's rules for it are a design of their own (lux),
and the tree is useful read-only.

## 9. Kept, changed, dropped

| desktop | here | why |
|---|---|---|
| clicking doesn't move the tree (0234) | kept | the core of reading it |
| anchor in page variables (`growAnchor`, `growMoved`) | changed: the path is the anchor, the fragment the current card | nothing to infer; back goes through anchors |
| WIN up 40, down 400, side 300 | kept | sizes that work |
| WIN grows for the page's life | changed: per view, in the address | a link draws the same tree |
| ends pressed by scrolling to them | dropped | 2D plane, too easy to hit |
| edges: parent, cause | kept, both queued while missing | a dropped cause was a bug |
| edges: branch (rooms), merge (PRs) | dropped | rooms retired (0203); merge belongs to a PR reader |
| main parent chosen per window | changed: per event | the same event hangs the same way from any anchor |
| `main` header, genesis → cause (0233, 0344) | kept | the author's intent; sequence parents dashed |
| grow layout: spine up, replies down, sides alternate | kept | |
| thread mode under 700 px | kept | |
| estimated card heights, pins, sizes (0246, 0247) | dropped: fixed-size cards, open in a panel | no text-dependent layout, no overlap |
| folds per browser forever | changed: per anchor, per session | a fold is about one reading |
| machines as one card, nesting (0209, 0223) | kept | |
| card state from every page's reader | changed: generic claims card, readers added one by one | no second copy of every trust rule |
| HTML strings, `esc`, DOMParser round trip | dropped: `textContent` only | can't inject |
| `IDSCOPE` / `PINNED` regexes | changed: names from `id/` | the field's own identities |
| refs: owner checked by `from` | changed: by author key | a claim isn't a check |
| list, `?graph`, `?tree`, canvas, `?cf` | dropped | replaced by the grow tree |
| deploy line in the bar | dropped | not the tree's |
| writes (reply, draft, ticket this, ref…, card actions) | later, section 8 | read-only now |
| IndexedDB event cache (0227) | kept, as its own module | the snapshot is big |
| `reset` handled, never sent | kept, and in the spec; the viewer sends it | stale cursors hang today |

## 10. Tests

| what | how |
|---|---|
| the pure modules (`event`, `graph`, `ids`, `machines`, `window`, `layout`) | `node --test` on small fields built in the test. Cases from the desktop's history: a late cause (the bug in 2.1), a sequence parent (0344), `main` (0233), a machine nesting three deep (0223), a fold on the path, a ref from a non-owner, an event with a missing parent. Identities (lux), each of which must show "claims", never the name: a first key from a non-registrar, a key added by a stranger, a retired key added again, the last key retired, a pinned name given a new key in `id/`. An href from a non-hex target is never built. Layout: no two cards overlap, the anchor is at x 0, a new event doesn't move existing cards |
| stream v1 (field-view) | field-view's `tests/test-viewer`: `hello` first in the stream and the snapshot; `reset` for a cursor field-node calls unknown (a fake node), none from the start |
| tree-view's routes | `tests/test-tree`: `<base>/tree/trust` is exactly the `trust-<k>` args, and a malformed one, a missing one (or listen, or base) stops the start; the page and its files, their headers; anything else 404, a POST 405, a big head 431; base `/`. CI checks `assets.wisp` matches `web/` |
| the page in a browser | one end-to-end script (Python and Playwright, as experiment's `check-sessions`; Chromium and WebKit, desktop and phone sizes): a throwaway node, field viewer and tree-view behind one origin, with a generated field; load `/tree/<id>`; anchor, click (the layout doesn't move), open, fold, thread mode, a live event arriving, a `reset`, and nothing in the console |
| performance | on a generated field of about 40,000 events with a 1,500-message thread (as `check-sessions`): cold build from the cache under 1 s, window and layout under 30 ms, a live event under 20 ms |

All of it runs in tree-view's CI (GitHub Actions, in the flake's dev shell, with node and
Playwright added from nixpkgs). Locally only the part being changed runs.

## 11. Release and deploy

As field-view's (0348), for each repo on its own:

1. Each step is a PR to its repo (tree-view, or field-view for stream v1). lux reviews it, CI
   passes, and it is merged (colin, or as he delegates).
2. tova tags `vX.Y.Z` at main's tip. `release.yml` builds the wasm twice with nix (tree-view:
   `tree-view.wasm`; field-view: `field-viewer.wasm`), checks the two builds are the same bytes,
   and publishes the wasm, its sha256 and the manifest template.
3. A colinrozzi/host PR pins each release (URL and sha256 in flake.nix). For tree-view's first:
   a new root child `tree-private` from a reviewed manifest written from `package/tree-view.toml`
   (listen on loopback, base `/personal`, the `trust` lines), and a front route sending
   `/personal/tree*` to it, behind the login, as `/personal` is. Its VM test checks
   `/personal/tree` is served after the login and refused before. lux reviews, and checks the
   trust args against the keys colin's phone approved; tova merges and deploys (`bin/deploy`).

The tree goes only behind the login (`/personal`). A public one at `/tree` would be a second
instance with base `/` (lux: fine, and every card there reads "claims", since `id/` isn't
public). That is colin's call, not this ticket's.

**Measured** (step 4, tests/test-page, Chromium on this machine, a generated field of 40,002
events with a 1,500-message thread, served without compression): the first card 1.1 s after a
cold load, 0.35 s from the browser's cache; a live event drawn 80 ms after it is admitted (the
page waits 60 ms to batch events); a drawing (window, cards, layout, DOM) 3-4 ms at the median,
under 20 ms at most.

## 12. The steps

After this document is approved, each step is a PR with its tests.

1. **Stream v1 in field-view** (field-view#5): `docs/STREAM.md`, `hello`, `reset` on an unknown
   cursor; test-viewer. **tree-view's package**: `tree.wisp`, `assets.wisp` from `web/`, the
   routes serving a placeholder page, the trust root's args and `<base>/tree/trust`;
   test-tree, CI, release.
2. **The model.** `event.js`, `graph.js`, `ids.js`, `machines.js`, `window.js`, with node tests.
3. **The layout.** `layout.js` (grow and thread), with node tests.
4. **The page.** `stream.js`, `view.js`, `app.js`, `tree.css`; generic machine cards; the
   end-to-end test and the performance checks. Releases of both repos, and the host PR (section
   11).
5. **Readers**, one PR each: ticket, PR, deploy.

Each of steps 1-4 is usable on its own and reviewable in one sitting.

## 13. Open questions

For colin and lux:

1. **Fixed-size cards with an open panel** (4.1) instead of cards that grow. This is the largest
   change in how it feels.
2. **The generic claims card first, readers later** (5.2). Until the ticket reader lands, a
   ticket's card lists its steps' claims rather than its counted status.
3. **A public tree**: a second tree-view at `/tree` too (section 11)? lux: fine, and every card
   there reads "claims", since `id/` isn't public (5.3).
4. **`hello` and `reset` in live.wisp** (6.5): a small experiment PR, separate from this ticket?
   colin: no, leave live.wisp as it is (12-12). Pages that read live.wisp work without them.
5. **Snapshot compression on server2** (6.4): in the front (hale) or in the viewer?

## 14. Handoff (cedar, 2026-12-14)

0350 closes here; the next round of work on the tree is 0356.

**What's built and live on server2** (`/personal/tree/<id>`, behind the front's login):

- **Steps 1-4.** The design (this doc), the viewer's stream (field-view, docs/STREAM.md), the
  model, the page, and the release and host path.
- **Pull.** The page reads the node's history through the viewer's `live/pull` (STREAM.md 2.6),
  then follows `live`, falling back to the snapshot. field-view v0.1.3 never wipes or resets for a
  cursor it handed out itself (server2's wipe loop, 12-13).
- **The ticket reader** (step 5, tree-view#9). Ticket cards show counted state, and a step that
  doesn't count says why.
- **Releases.** tree-view and field-view are released by tag and pinned in host's flake.
  Tree changes now ship the fast way: a PR, its merge, and the deployer, with lux reading after.
  Host, root and grant changes still go through tova.

**What's next:**

- **The PR reader.** A draft is tree-view#10: `web/prs.js` with tests, and a `merger <key>` trust
  line. Still to do there:
  - wire it into `cardData`, as the ticket card is wired;
  - add a page test;
  - a host PR adding the three merger keys (experiment chat.js `DEPLOY_APPROVERS["*"]`) to
    tree-private.toml's trust lines.
- **The deploy reader.** Same shape. Per lux, count a `deploy.done` only from a pinned runner key,
  as lib/deploy-runner's `has_result` does, never from a name.
- **lux's notes for every reader:**
  - keep a reader's lists (staff, numberers) in the reader, and never let one widen from field data;
  - take "who" from `whoOf`, never from the `from` header;
  - put all text in through the one builder (`el`), as text.
- **Open questions** in section 13 still stand: 3 (a public tree) and 5 (snapshot compression).
- **Outside the tree,** filed rather than fixed: 0351 and 0352 (handler types a manifest inherits
  without naming them).
