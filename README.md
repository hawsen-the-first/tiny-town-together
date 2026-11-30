# Tiny Town Together

A mobile-first co-op 3D city builder (three.js r128) for two or more people building one town. You build together live, resources keep growing while you're away, you hide surprises for each other, you play a match-3 to earn blueprints for special buildings, and villagers give you shared goals.

## What's new
- **Mysteries.** The Old Stones (a split riddle, solved at night), the Sunken Bell (a split riddle, solved at first light) and the Merry Wren (logbook pages from bottles, then a boathouse). They lead to the Lost Map finale, which needs both your spades.
- **Secrets and collections.** Five Almanac recipes, eight curios (from the Thornwick caravan, bottles and Market Match golden keys) and a Curio Museum.
- **A rhythm to play by.** Each day brings a bottle, a duet, the caravan and a cuddle for the cat. Each week brings the Thornwick Cup, each season a festival, and each month an anniversary.
- **Together.** Wish lanterns and fireworks when you're both online, notes pinned to buildings, postcards, and Memories to keep.
- **The world.** Seasons and day/night follow your real time, and villagers bring dilemmas to the council.
- **Economy.** Income is slower, there's more upkeep, and buildings wear out and need repairs.
- **Comfort.** Sound effects, a battery saver, a getting-started guide and a what's-new card.

## Self-hosting (homelab)

One container serves the game and syncs everyone in real time over WebSockets. Towns are stored in SQLite on a Docker volume.

```bash
docker compose up -d --build
```

Then open `http://<homelab-ip>:2323`. Everyone on that address builds the same town.

- **Players are known by name.** The first time a device opens the game, it asks for your name.
  - A new name becomes yours.
  - If the name already belongs to someone, matched ignoring capitals and spaces, the game asks whether that's you on another device. Saying yes carries on as that player, with their votes, winnings and tickets.
  - Renaming in the Town tab can't take a name someone else already has.
  - The server keeps the name book in its database (the `users` table). Anyone who can reach the server, and knows the key if you set one, can play as any name, so use it with people you trust. Use `#t-<code>` town codes for separate towns.

- **Cleaning up duplicate players.** Set `ADMIN_KEY` (in `.env` next to `compose.yaml`) to turn on admin commands. Merging a duplicate into the real player adds their ledgers together, so every town's balance stays the same. It moves their votes and re-credits their buildings, gifts and scouts. Any device still using the old identity switches to the surviving player the next time it connects.
  ```bash
  curl -s "http://localhost:2323/api/admin/players?admin=$ADMIN_KEY"                   # everyone, with towns and last seen
  curl -s -X POST "http://localhost:2323/api/admin/dedupe?admin=$ADMIN_KEY"            # preview merging same-name players
  curl -s -X POST "http://localhost:2323/api/admin/dedupe?admin=$ADMIN_KEY&apply=1"    # do it
  curl -s -X POST "http://localhost:2323/api/admin/merge?admin=$ADMIN_KEY&from=UID&into=UID"  # merge any two, e.g. "Reub" into "Reuben"
  ```
  Dedupe groups players by name, ignoring capitals and spaces. It keeps whoever registered that name, or else whoever was seen most recently.
- **Access key (optional):** run `ACCESS_KEY=something docker compose up -d`, or put `ACCESS_KEY=...` in a `.env` file next to `compose.yaml`. Each device asks for the key once.
- **HTTPS for installing the app:** browsers only allow "Install app" and offline play over HTTPS (plain http works for playing). Put it behind your reverse proxy, which handles WebSockets automatically. For example, with Caddy:
  ```
  town.home.example {
    reverse_proxy tiny-town:8080   # inside Docker; from the host use localhost:2323
  }
  ```
  Or run `tailscale serve --bg 2323` on the host to get an HTTPS URL on your tailnet.
- **Backup:** `GET /api/export?town=home&key=...` downloads a town as JSON. You can also copy the SQLite files from the volume: `docker cp tiny-town:/data ./backup`.
- **Update:** `git pull && docker compose up -d --build`. Data stays in the `town-data` volume.
- **Health:** `/healthz`, which the container's own healthcheck also uses.

Without Docker: `cd server && npm ci && PUBLIC_DIR=../dist node server.js` (needs Node 22.13+).

**Server rules:** each player can write only their own ledger and their own votes, council decisions can't be overwritten, documents are capped at 64 KB and towns at 20,000 documents, and each connection is rate-limited. The server doesn't enforce game rules, so it's meant for people you trust, like everything else on a homelab.

## Files
- `index.html`: the whole game. It runs as a claude.ai artifact with the `db`, `user` and `room` capabilities, which gives it real multiplayer.
- `build-pwa.py`: builds `dist/`, an installable PWA (manifest, service worker, icons). The PWA saves on the device; there's no Claude runtime, so it runs solo.
- `assets/icon.svg`: the app icon source.
- `server/server.js`: the self-hosted sync server (Node, built-in SQLite, `ws`).
- `Dockerfile`, `compose.yaml`: the container setup.

When the page is served by `server.js`, the server sets `window.TTT_SERVER`, and the game syncs through `/ws`. On any other static host it runs solo.

After editing `index.html`, rerun `python3 build-pwa.py`. The PNG icons in `dist/` are rendered from the SVG.

## Features

### Building and the economy
- **Infrastructure.**
  - Water arrives one of two ways: wells cover buildings within 3 tiles, or a river pump feeds pipes under your roads.
  - Power travels along the road network, from wind turbines and watermills or from a coal plant. The coal plant burns wood and its smoke cuts taxes from nearby homes.
  - Separate road networks don't share water or power, so layout matters.
- **Workers and transport.**
  - Jobs need residents who can reach them. People walk 6 tiles (8 in a walkable town), drive on a shared paved-street network, or ride buses, trams or rail between stops.
  - Too many cars on too few streets causes congestion, which cuts how many workers arrive.
- **Upkeep, wear and repairs.** Production runs at a gentle pace, and streets, rail, workplaces, utilities and the big buildings all cost coins to run.
  - Workplaces, utilities and special buildings wear out: 4, 3 and 5 days respectively after they're built or last serviced.
  - A broken building makes nothing until it's repaired, for 30% of its build cost. Servicing it before then costs 15%.
  - The Town tab counts broken buildings and has Repair all. So a town left alone for days slowly grinds to a halt rather than piling up coins.
  - Existing towns switch to these rules from the moment they update (`meta.v3`); everything before that keeps the old rates.
- **Control.** You can see water, power, jobs and traffic as map overlays. Any building can be paused (no output, no upkeep, no workers). The market sells and buys wood and stone (Harbour towns get better prices), and the Town tab breaks down supply, demand and upkeep.
- **Market Match:** an original match-3 played with town goods. Win blueprint sparks for special buildings, which now also need the right charter branch.

### Exploring and governing
- **A world in the mist.** Your town starts as a clearing in a 48×48 world. Highlands, marsh, coast and wild forest sit in a random direction for each town, and you can't see them at first.
  - Build a **Lookout**, then tap the mist to send a scout. The scout takes 12–20 real minutes and comes back with a report in the Journal.
  - New land brings new terrain: hills for turbines, rock for mines, beaches for docks, and mysterious carved stones.
- **The council.** You are the town councillors.
  - Mayor Maple tables five charter motions when the town is ready for them: trade, water, power, streets and transit.
  - A majority of active councillors (anyone seen in the last 14 days) passes a motion. Every decision is permanent and unlocks one branch while closing the others.
  - Villagers bring dilemmas to the council as well: Juniper and Captain Wick clash over a fishing fleet versus a nature reserve, and Pip asks for bright nights versus dark skies. Each choice permanently changes how parts of the town produce.
  - Some options need earlier exploration or decisions: Harbour needs the coast found, buses need paved streets, and trams need a walkable town.
- **Villagers and milestones:** request chains and shared achievements, now including exploration, council decisions, running water and power.

### Mysteries and secrets
- **The Almanac.** Five secret buildings are never listed. They appear when someone arranges the town just so: a fountain ringed by parks, an orchard between gardens, two keepsakes from different people side by side, a lookout on a hill, three shops in a row.
  - The Almanac starts as five ??? entries. Cryptic hints are learned by exploring regions, earning Market Match stars and opening messages in bottles.
  - Both players see a celebration when either one discovers a secret.
- **The Old Stones.** Carved stones lie hidden somewhere in each town's wild forest. Once a scout finds them, the riddle carved on them is split between the councillors: each of you can read only your own half, so you have to compare notes (playing solo, you see both).
  - The answer is to put a flame beside every stone and come back at night on your own clock.
  - Waking them raises a glowing Stone Circle (coins, joy and sparks) and brings the Wanderer, a hooded traveller with requests that lead to the rest of the town's secrets.
- **The Sunken Bell.** In towns with a marsh lake, marsh folk whisper about a bell under the water. The riddle is split between partners again: where the bell lies, and that it rings only at first light for whoever stands on a bridge above it.
  - Build a lane across the lake near the bell and listen between 5 and 8am on your own clock.
  - Ringing it unlocks the Bell Tower.
- **The Merry Wren.** Once you've found the coast, some bottles carry torn pages from a lost ship's log, three in all, each saying where she lies.
  - With all three, a broken mast shows above the waves and you learn to build a Boathouse.
  - Build one on the beach right beside the wreck and row out for her treasure and a Ship's Figurehead.
- **The Lost Map (finale).** Owning the map fragment curio and having solved the Merry Wren puts an X on the map, far from home.
  - Digging there takes three digs, one per person per day, and both of you have to take part.
  - The chest holds the Wanderer's story, which ties the stones, the bell and the ship together, plus a big reward and the Moonlit Arch.
- **The Thornwick caravan and curios.** Traders from the neighbouring village bring three new deals every day (Town tab), and each can be taken once a day by either of you. Harbour or railway towns get 25% more from every deal.
  - Some days the caravan carries a curio, and bottles sometimes do too: eight odd little objects with stories.
  - Collect all eight and you can build a Curio Museum.

### Daily, weekly and seasonal
- **Messages in bottles.** Each day a bottle washes up somewhere along your revealed shores and riverbanks, in the same place for every player. Whoever spots it first opens it.
  - It holds an Almanac hint, treasure, blueprint sparks or a note. Notes are sometimes sweet, sometimes silly, and occasionally a sailor's clue to the Old Stones.
  - Your partner is told when you've got there first.
- **The daily duet.** A small challenge every day that each of you does your own half of: build five things, win a Market Match round, hide or find a surprise, send a scout, or repair something.
  - When you've both done your part, either of you collects the reward for the town.
  - Consecutive days build a streak worth more coins, up to a week.
- **The Thornwick Cup.** Each week, Thornwick's mayor bets their town can beat yours at something: houses, trees, parks, lanterns, scouts or bottles.
  - Beat their number together before the week ends and claim the cup (+120 coins, +30 joy, +3 sparks).
  - Cups won are kept in Memories.
- **Seasonal festivals.** Each season has a shared goal in the Council tab: Winter Lights (8 lanterns), Blossom Fair (10 trees and 3 parks), Midsummer Picnic (a fountain and 4 parks) and Harvest Bonfire (200 wood). Opening one brings a celebration, a reward and an entry in Memories, and each festival returns every year.
- **Anniversaries.** Each month on the day your town was founded, you get a card summing up how far you've come, followed by fireworks.

### Together
- **Surprises:** hide a keepsake with a note for your partner to hunt down.
- **Notes on buildings.** Tap any building and choose Leave a note to pin a message there.
  - Your partner sees an envelope floating over it, taps to read it, and can send a heart back, which you're told about.
  - Recent notes are listed in the Town tab.
- **Wish lanterns.** When you're both online after dark, either of you can light a wish lantern from Who's here, and the other is invited to light theirs.
  - The lanterns rise together over the town.
  - Both wishes are kept in the Town tab's Memories, once a night.
- **Fireworks.** Set them off from Who's here for 30 coins. Anyone else online sees the same show, and they're best after dark.
- **The town cat.** Once your town has 8 residents, a ginger stray adopts it and pads around the houses.
  - Tap it for a cuddle and a purr. The first cuddle of the day gives +10 joy, and your partner is told.
  - Name your cat together in the Town tab.
- **Postcards.** The camera button under the layers button takes a framed snapshot of your town, captioned "Greetings from…" with the date, season and both your names. Save it, or long-press it on a phone.

### Atmosphere and settings
- **Day and night.** These follow each player's own clock: dusk, a starry night with glowing windows, street lamps and fireflies, then dawn. Lanterns light the way, and some things only show themselves after dark.
- **Seasons.** These follow the real calendar, and you can switch to the southern hemisphere in the Town tab.
  - Winter brings snow-covered ground, snow-capped pines and falling snow.
  - Spring brings blossom trees and drifting petals.
  - Autumn brings golden grass, orange and red trees, and falling leaves.
- **Sound effects.** Soft synthesised chimes play for discoveries, bottles, the waking stones and the bell. You can switch them off in the Town tab.
- **Settings** (Town tab): sound effects, seasons hemisphere, and a battery saver that turns off shadows, renders at a lower resolution and caps the frame rate at 30 fps.
- **What's new card.** After an update, returning players see a short list of what's new, once.
- **Guidebook.** A spoiler-free "how things work" in the Town tab, covering homes and jobs, water and power, repairs, the council, exploring, secrets, daily things and playing together.
- **Getting started.** A checklist at the top of the Council tab walks a new player through the basics. You can hide it.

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
- **The economy is replayed, not stored.** Every building's output depends on the whole town (water, power, workers, traffic), so income is the sum over the town's history in 10-minute steps, recomputed by every client from the same records. When a player changes or removes something, the change rewrites that history, and the difference is "settled" in that player's own ledger. That keeps everyone's balance continuous without any shared counter. Towns from before this version keep their old flat rates up to the moment they upgraded (`meta.v2`).
- **Council:** `votes/{motion}~{uid}` (one per councillor, changeable until the motion passes) and `decisions/{motion}` (written once a majority agrees, then permanent).
- **Scouting:** `expeditions/{cx}_{cy}` with an arrival time. A region is revealed for everyone once that time passes, with no extra write.
- **Claims** (`claims/{questOrMilestoneId}`) and **blueprint unlocks** (`unlocks/{building}`) are one document per id. If both players tap at once, the reward or cost still counts once.
- **Shared sparks** = sum of all players' sparks + spark rewards from claims − blueprint costs.
- **Gifts** (`gifts/{id}`): only the person who hid one sees its marker.
- **Write-once records:** discoveries (Almanac secrets and solved mysteries), finds (bottles, duets, festivals, caravan trades, cuddles, digs, cups, keys, wishes) and council decisions are stored once, and the first write stands. On the self-hosted server this is enforced, so two players tapping at the same moment can't both claim a reward.
- **Notes** (`notes/{id}`): pinned to a tile and marked read by the recipient.
- **Presence** (`room.join('town-{code}')`): live cursors, labels like "is playing Market Match", and waves.
- **Fallback:** with no Claude runtime (preview or PWA), it uses localStorage, and tabs sync through BroadcastChannel.

## Controls
- **Touch:** tap to act, drag to pan, pinch to zoom and twist.
- **Mouse:** wheel to zoom, right-drag to rotate.
- **Keyboard:**
  - 1–9 and 0 pick buildings, X clears
  - B, G, P, F, H, T switch tabs (Build, Council, Puzzle, Find, Hide, Town)
  - L cycles the map overlays
  - Arrows or WASD pan, Q/E rotate, +/− zoom, Esc closes
- **Short or 4:3 screens:** a compact layout in portrait; a side dock and side-by-side puzzle in landscape (height under 560px).
