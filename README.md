# Tiny Town Together

A mobile-first co-op 3D city builder (three.js r128) for two or more people building one town. You build together live, resources keep growing while you're away, you hide surprises for each other, you play a match-3 to earn blueprints for special buildings, and villagers give you shared goals.

## Files
- `index.html`: the whole game. It runs as a claude.ai artifact with the `db`, `user` and `room` capabilities, which gives it real multiplayer.
- `build-pwa.py`: builds `dist/`, an installable PWA (manifest, service worker, icons). The PWA saves on the device; there's no Claude runtime, so it runs solo.
- `assets/icon.svg`: the app icon source.

After editing `index.html`, rerun `python3 build-pwa.py`. The PNG icons in `dist/` are rendered from the SVG.

## Features
- **Build:** 10 base buildings, plus 5 special buildings (Windmill, Bakery, Lighthouse, Ferris wheel, Castle) unlocked by blueprints.
  - Roads bridge the river.
  - Building on wild trees clears them for +3 wood.
  - Level gates: Hamlet → Village (16 people) → Town (40) → City (80) → Metropolis (150).
- **Market Match:** an original match-3 played with town goods.
  - Fill the market order in 20 moves.
  - Match 4 for a rocket, an L or T for a bomb, 5 in a row for a rainbow.
  - You keep the coins, wood, stone and joy you match (+50% if you win). Winning gives 1–3 stars, and each star is one blueprint spark.
  - Each player has 5 tickets, refilling at one per 8 minutes.
- **Villagers:** Mayor Maple, Pip the baker, Juniper the gardener and Captain Wick walk your roads. Each has a chain of requests (build, deliver resources, puzzle stars, surprises). A "!" shows when a request is ready.
- **Milestones:** 17 shared achievements with rewards.
- **Surprises:** hide a keepsake with a note for your partner, who hunts it with hot/cold feedback. Found keepsakes join the town and the album.

## Multiplayer model (why it doesn't conflict)
- **Each tile is its own document** (`cities/{town}/tiles/{x}_{y}`). Building on different tiles never conflicts. On the same tile, the last write wins, and only the winning building is charged.
- **Resources are derived, never stored as a shared counter.** The balance is:
  - start
  - plus each tile's production since it was built, minus its cost
  - minus 10 joy per hidden gift
  - plus each claimed reward, minus any resources handed over for it
  - plus every player's banked ledger
  - Production runs while everyone is offline because it's computed from timestamps.
- **Per-player ledger** (`players/{uid}`), written only by its owner:
  - `banked`: puzzle winnings, plus what's kept when demolishing
  - `sparks` and `stars` earned in the puzzle
  - tickets
  - `lastSeen`, which drives the "while you were away" summary
- **Claims** (`claims/{questOrMilestoneId}`) and **blueprint unlocks** (`unlocks/{building}`) are one document per id. If both players tap at once, the reward or cost still counts once.
- **Shared sparks** = sum of all players' sparks + spark rewards from claims − blueprint costs.
- **Gifts** (`gifts/{id}`): only the person who hid one sees its marker.
- **Presence** (`room.join('town-{code}')`): live cursors, labels like "is playing Market Match", and waves.
- **Fallback:** with no Claude runtime (preview or PWA), it uses localStorage, and tabs sync through BroadcastChannel.

## Controls
- **Touch:** tap to act, drag to pan, pinch to zoom and twist.
- **Mouse:** wheel to zoom, right-drag to rotate.
- **Keyboard:**
  - 1–9 and 0 pick buildings, X clears
  - B, G, P, F, H, T switch tabs (Build, Goals, Puzzle, Find, Hide, Town)
  - Arrows or WASD pan, Q/E rotate, +/− zoom, Esc closes
- **Short or 4:3 screens:** a compact layout in portrait; a side dock and side-by-side puzzle in landscape (height under 560px).
