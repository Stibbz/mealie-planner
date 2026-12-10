# mealie-planner (Keukenkast)

Phone-first React/Vite SPA at `mealieplanner.$DOMAINNAME_CLOUD_SERVER`: tick what is in the house, get Mealie recipes ranked by what you can make, plan the week and build a shopping list. Design source: Claude Design canvas "Mealie – Wat kan ik koken?" — the phone frames lead; desktop is derived from them. The desktop layout is derived from those phone screens (see Desktop); the canvas's own desktop frames are an older version and are not followed.

## Commands
- `cd app && npm run dev` — dev server; proxies `/mealie/*` to `VITE_MEALIE_URL` (default `http://localhost:9091`, Mealie's published port) and `/api/state` to `localhost:8080`
- `cd app && MEALIE_URL=http://localhost:9091 MEALIE_PUBLIC_URL=http://localhost:9091 DATA_DIR=./.data npm run server` — state API for dev (household sync only works when the app's server address equals `VITE_MEALIE_PUBLIC_URL`)
- `cd app && npx tsc --noEmit` — typecheck
- `sudo docker compose up -d --build mealie-planner` — rebuild and restart (from `~/Docker`)

## How it talks to Mealie
- One container: `app/server/server.mjs` (Node, no dependencies) serves the built app, `/config.json`, the Mealie passthrough and `/api/state`.
- It proxies `/mealie/*` to `MEALIE_URL` (`http://mealie:9000`, `external` network). It holds no credentials: the browser logs in (`/api/auth/token`) or pastes an API token, and sends its own Bearer token. A password login is swapped for a Mealie API token (`/api/users/api-tokens`, named `Keukenkast <date>`) so the session does not expire. If the user enters a server other than `MEALIE_PUBLIC_URL`, calls go straight to that server (cross-origin, best effort).
- `/config.json` reports `MEALIE_PUBLIC_URL`; it is the default server and the base for "Openen in Mealie" links.
- Reads: recipes (summary list + one detail call per recipe, cached in localStorage and refetched only when the recipe's update stamp changes), favourites (`/api/users/self/ratings`), this week's meal plans.
- Writes: meal plan entries (`dinner`, one per day; `applyPlan` diffs and deletes/creates), "Gekookt" → `PATCH /api/recipes/{slug}/last-made`, "Naar Mealie" → bulk items on the first shopping list.
- Optional ingredients are recognised by the note `optioneel` (see `mealie/CLAUDE.md` conventions); ingredient lines without a food are ignored.

## State and sync
- `GET`/`PATCH /api/state`: the server resolves the Bearer token with Mealie's `/api/users/self` (cached 60 s) and reads/writes `data/household-<id>.json` and `data/user-<id>.json`. `data/` must be writable by `PUID`.
- Per household: pantry (`have` expires after 7 days, `staples` = Meestal in huis, `out` = staple that ran out), usage counts, chosen recipe, bought/dismissed shopping items, onboarding done. Per account: shown filter chips (`shownF`). Per device only: server address and token. Nothing of this is written to Mealie.
- Patches are per key (`null` removes), so concurrent edits to different items both survive; same item = last write wins.
- localStorage keeps a working copy plus `syncBase` (server state last seen); the difference is what still has to be sent, which covers offline edits. Merge rules are in `src/lib/shared.ts`. Sync runs after changes, on focus and every 30 s.
- First contact of a device with a household merges both sides (server wins on conflicts). Data of another household is discarded, never uploaded.
- Sync is off when the app points at a Mealie server other than `MEALIE_PUBLIC_URL`.
- A new synced field must be added to both `src/lib/shared.ts` and the schema in `server/server.mjs`.

## Desktop
- One breakpoint: `desktop` in `src/state.tsx` (`matchMedia('(min-width: 1024px)')`, in the app context). Every screen is the same component; the wide layout is a branch on that flag plus the `.app-desk` section at the end of `styles.css`. Phone CSS is never touched by it.
- Chrome: `SideNav` (brand, the four tabs, refresh/offline footer) replaces `TabBar`; the content pane scrolls on its own. Search and the page action move into `Header`'s children slot. Toast goes bottom right. Sheets become centred dialogs (close button, Escape; the full-height filter sheet keeps its own "Klaar").
- Nothing hidden behind a gesture: `SwipeRow` renders a desktop variant where the back panel folds out under the row from a chevron (reusing `state.swipe` as "which row is open") and a one-shot action becomes a trash button at the end of the row. Help texts and aria-labels say "klik", not "veeg". `.list` becomes a grid of cards instead of one panel.
- Connect is a split layout on desktop (pitch panel + form, "Stap 1 van 2"); the phone keeps the hero card.
- Per tab: Voorraad is a multi-column ingredient grid; Suggesties puts the card grid next to a sticky pane holding the opened recipe (its own scroll — do not drop that, the pane is taller than the viewport); Recepten shows ingredients beside the steps and a 4-up tile grid; Weekplanner drops the segmented control and shows the week plan and the shopping list side by side.
- Checking a change: there is no Mealie in the sandbox, so seed `keukenkast:v1` + `keukenkast:recipes:v1` in localStorage, serve `app/dist` and screenshot with the playwright-core under `ha-dashboard/.ds-sync/node_modules` (`~/.cache/ms-playwright/chromium_headless_shell-1243`, `--no-sandbox --disable-dev-shm-usage --disable-gpu`, one page that is resized — a second `newPage` crashes the browser).

## Open items
- **Check the tagging agent's results.** The design's filter tags (Kip, Gehakt, Vegetarisch, Snel, Eiwitrijk, Koolhydraatarm) are being created in Mealie and assigned to recipes by a separate agent session (started 2026-11-29). Once it is done, check the tags and their recipe counts in Mealie, then decide whether to restore the design's filter behaviour that was left out because those tags did not exist yet:
  - Default chips: those six tags plus Favorieten (now: the 5 most-used tags that are not meal types + Favorieten, `shownF` in `src/state.tsx`). Suggesties and Recepten share one filter state (`FilterChips`/`useRecipeFilter` in `src/components/FilterChips.tsx`). Meal-type tags (`MEAL_TYPES` in `src/lib/model.ts`) are never chips: Suggesties has a single-select dropdown for them, default `Hoofdgerecht`, not persisted.
  - Kip / Gehakt / Vegetarisch are mutually exclusive: picking one turns the others off (`PROT` in the design).
  - The Vegetarisch chip is labelled "Vega" (`favLabel` in `src/screens/Suggesties.tsx`).

## Layout
`server/server.mjs` · `src/state.tsx` (all state, actions, Mealie and household sync) · `src/lib/` (API client, model, shop list, storage, shared state) · `src/screens/` (one file per tab + sheets) · `src/components/` (SwipeRow, Sheet, Photo, Icon, chrome) · `src/styles.css` (design tokens on `:root`).
