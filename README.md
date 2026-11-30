# Tiny Town Together

A mobile-first co-op 3D city builder (three.js r128) for two or more people building one town. You build together live, resources keep growing while you're away, you hide surprises for each other, you play a match-3 to earn blueprints for special buildings, and villagers give you shared goals.

## Self-hosting (homelab)

One container serves the game and syncs everyone in real time over WebSockets. Towns are stored in SQLite on a Docker volume.

```bash
docker compose up -d --build
```

Then open `http://<homelab-ip>:8080`. Each device is asked for a name once, and everyone on that address builds the same town. Use `#t-<code>` town codes for separate towns.

- **Access key (optional):** run `ACCESS_KEY=something docker compose up -d`, or put `ACCESS_KEY=...` in a `.env` file next to `compose.yaml`. Each device asks for the key once.
- **HTTPS for installing the app:** browsers only allow "Install app" and offline play over HTTPS (plain http works for playing). Put it behind your reverse proxy, which handles WebSockets automatically. For example, with Caddy:
  ```
  town.home.example {
    reverse_proxy tiny-town:8080
  }
  ```
  Or run `tailscale serve --bg 8080` on the host to get an HTTPS URL on your tailnet.
- **Backup:** `GET /api/export?town=home&key=...` downloads a town as JSON. You can also copy the SQLite files from the volume: `docker cp tiny-town:/data ./backup`.
- **Update:** `git pull && docker compose up -d --build`. Data stays in the `town-data` volume.
- **Health:** `/healthz`, which the container's own healthcheck also uses.

Without Docker: `cd server && npm ci && PUBLIC_DIR=../dist node server.js` (needs Node 22.13+).

**Server rules:** each player can write only their own ledger, documents are capped at 64 KB and towns at 5,000 documents, and each connection is rate-limited. The server doesn't enforce game rules, so it's meant for people you trust, like everything else on a homelab.

## Files
- `index.html`: the whole game. It runs as a claude.ai artifact with the `db`, `user` and `room` capabilities, which gives it real multiplayer.
- `build-pwa.py`: builds `dist/`, an installable PWA (manifest, service worker, icons). The PWA saves on the device; there's no Claude runtime, so it runs solo.
- `assets/icon.svg`: the app icon source.
- `server/server.js`: the self-hosted sync server (Node, built-in SQLite, `ws`).
- `Dockerfile`, `compose.yaml`: the container setup.

When the page is served by `server.js`, the server sets `window.TTT_SERVER`, and the game syncs through `/ws`. On any other static host it runs solo.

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
