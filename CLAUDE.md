# mealie-planner (Foodplanner)

Phone-first React/Vite SPA at `mealieplanner.$DOMAINNAME_CLOUD_SERVER`: plan meals against a calorie/macro target, tick what is in the house, get Mealie recipes ranked by what you can make, plan the week and build a shopping list. Design source for phones: the "Foodplanner iPhone" artifact (https://claude.ai/artifact/TcGvZEiGQzwJ9H2UcHU6af, sources in `/mnt/project-files/artifacts/keukenkast-iphone-src/`); the older redesign prototype (https://claude.ai/artifact/AZEM3PpD335iigT1cgUDjS) for desktop. Screens, in order: Caloriënteller (default), Keukenkast, Suggesties, Weekplanner, Boodschappenlijst ("Boodschappen" in the phone tab bar). On phones the tab bar has all but Keukenkast, and the menu (top left, `ui/drawer.tsx`) has every page plus Voedingswaardes and Instellingen; desktop has a sidebar. Voedingswaardes also opens from Instellingen and, on desktop, the Caloriënteller header; the day target is the Dagdoel page under the Caloriënteller summary; Instellingen is a nested page.

## Commands
- `cd app && npm run dev` — dev server; proxies `/mealie/*` to `VITE_MEALIE_URL` (default `http://localhost:9091`, Mealie's published port) and `/api/state` to `localhost:8080`
- `cd app && MEALIE_URL=http://localhost:9091 MEALIE_PUBLIC_URL=http://localhost:9091 DATA_DIR=./.data npm run server` — state API for dev (household sync only works when the app's server address equals `VITE_MEALIE_PUBLIC_URL`)
- `cd app && npx tsc --noEmit` — typecheck
- `cd app && npm test` — server end-to-end tests (fixture foods.db + fake Mealie)
- `sudo docker compose up -d --build mealie-planner` — rebuild and restart (from `~/Docker`)

## How it talks to Mealie
- One container: `app/server/server.mjs` (Node, no dependencies) serves the built app, `/config.json`, the Mealie passthrough and `/api/state`.
- It proxies `/mealie/*` to `MEALIE_URL` (`http://mealie:9000`, `external` network). It holds no credentials: the browser logs in (`/api/auth/token`) or pastes an API token, and sends its own Bearer token. A password login is swapped for a Mealie API token (`/api/users/api-tokens`, named `Foodplanner <date>`) so the session does not expire. If the user enters a server other than `MEALIE_PUBLIC_URL`, calls go straight to that server (cross-origin, best effort).
- `/config.json` reports `MEALIE_PUBLIC_URL`; it is the default server and the base for "Openen in Mealie" links.
- Reads: recipes (summary list + one detail call per recipe, cached in localStorage and refetched only when the recipe's update stamp changes), favourites (`/api/users/self/ratings`), this week's meal plans.
- Writes: meal plan entries (`dinner`, one per day; `applyPlan` diffs and deletes/creates), "Gekookt" → `PATCH /api/recipes/{slug}/last-made`, "Naar Mealie" (desktop only) → bulk items on the first shopping list.
- Optional ingredients are recognised by the note `optioneel` (see `mealie/CLAUDE.md` conventions); ingredient lines without a food are ignored.

## State and sync
- `GET`/`PATCH /api/state`: the server resolves the Bearer token with Mealie's `/api/users/self` (cached 60 s) and reads/writes `data/household-<id>.json` and `data/user-<id>.json`. `data/` must be writable by `PUID`.
- Per household: pantry (`have` expires after 7 days, `staples` = Meestal in huis, `out` = staple that ran out), usage counts, chosen recipe, bought/dismissed shopping items, onboarding done. Per account: shown filter chips (`shownF`). Per device only: server address and token. Nothing of this is written to Mealie.
- Patches are per key (`null` removes), so concurrent edits to different items both survive; same item = last write wins.
- localStorage keeps a working copy plus `syncBase` (server state last seen); the difference is what still has to be sent, which covers offline edits. Merge rules are in `src/lib/shared.ts`. Sync runs after changes, on focus and every 30 s.
- First contact of a device with a household merges both sides (server wins on conflicts). Data of another household is discarded, never uploaded.
- Sync is off when the app points at a Mealie server other than `MEALIE_PUBLIC_URL`.
- A new synced field must be added to both `src/lib/shared.ts` and the schema in `server/server.mjs`.

## Caloriënteller data
- Stored per Mealie user in the nutrition SQLite DB (`NUTRITION_DB`, default `DATA_DIR/foods.db`), not in the household JSON. Schema changes go in `server/migrations.mjs` (append a new entry; applied once, recorded in `app_migration`). API: `server/counter.mjs`, routes under `/api/counter`.
- A recipe added to a meal reuses the amounts of the last time; each ingredient gets the product picked last for it in any recipe (`counter_ingredient`), then the hearted variant (`food_source.favorite`), then the best checked source. Ingredients map to foods by last pick, then name match, then NEVO; unmatched counts 0.
- Own recipes ("Eigen recept"): composed on the add page from ingredients in grams plus portions, stored per user in `counter_recipe` (migration 003, `PUT /api/counter/recipe`, ids `own-…`), shown only in the Caloriënteller, never written to Mealie.
- Product search (one `ProductPicker`/`ProductSearchField` in `screens/Products.tsx`, used everywhere): own DB (`/api/counter/search`), then AH (`/api/nutrition/ah`), or "… zelf maken" (on desktop also Enter) → own product form (kcal checked against 4/4/9 per gram). Edited AH/NEVO/Yazio products keep their tag plus "Aangepast" (`food_source.edited`).
- Barcodes: the scan button in `ProductSearchField` opens the camera inline (`src/ui/scanner.tsx`: BarcodeDetector, else lazily loaded ZXing; needs https). A scanned or typed 8–14 digit code goes to `GET /api/counter/barcode`: own DB (`food_source.gtin`), then Open Food Facts (`server/off.mjs`, `OFF_URL`), then AH hits with that exact GTIN. An Open Food Facts product is saved as `manual` with ref `off-<ean>` (tag "Open Food Facts"); a product made after a scan keeps the barcode.
- A product picked loose joins one of your ingredients only when its name ends with that ingredient as whole words (`lib/ingmatch.ts`); otherwise it keeps its own name. Migration 004 moved products that were filed wrongly by the old letter match ("Pasteitjes" under "Ei").
- One serving of an AH product (`food_source.serving_g`, migration 005; NULL = not looked up, 0 = AH has none) is ah.nl's Portiegrootte: `tradeItem.contents.servingSize`. The `servingSize` next to the nutrition table usually just says 100 g. Older products are looked up once when opened (`GET /api/counter/serving`). `AH_URL` points the lookup at a fake AH for tests.
- Suggestions on a meal page: `src/lib/suggest.ts` (pure, tested). Plenty of meals ahead = in the house plus protein; last meals = best fit with what is left. Skipped meals don't count as ahead.
- Weekplanner dinner flows into the counter one way (`counter_day.week_recipe`, so a removal sticks).

## UI
- `src/ui/fx.tsx` is the prototype's motion vocabulary (PillTabs, Toggle, HoldButton, Btn, Menu, SearchExpand, Reveal, Heart, Nested, SplitView, SwipeRow); each pattern means one thing everywhere. Keep it in sync with the prototype rather than diverging.
- `Card` in `screens/Products.tsx` is the one look for a product or recipe in a list: name on its own row, source tag or portion, kcal with macros.
- On phones, removing a row is behind a left swipe (`SwipeRow`) and then a hold; a right swipe is for something harmless that happens at once with undo (a loose product into the Keukenkast). Weekplanner rows are held to drag. Desktop has a visible hold button. Pages with a save button hide the tab bar and have Annuleren beside it.
- Everything you open is a step in the browser history (`lib/nav.ts`), so edge swipes and the browser's buttons work. Pages live in state (`tab`, `open`, `settings`, `planFor`, `waardes`, `pg`), never in a screen's own `useState`; closing one goes back to the step it came from. A new page goes in `Pages` and `keyOf`.
- Holding an AH product (right-click on desktop) opens a small menu with a link to ah.nl (`ui/ahmenu.tsx`); give the element `data-ah`, or `Card` its `ah`.
- The Caloriënteller shows the day and one row per meal (kcal and macros only); what is in a meal and "Bewaar als recept" (tick which ingredients) are on the meal's page (`pg.meal`), suggestions too while it is empty. Rows there show name, amount and kcal only (`Card lean`).
- Adding is one window (`AddPage`): everything tapped, from both tabs (Producten, Recepten; one search), joins "Gekozen" with its amount, and only "Toevoegen" puts it in the meal. It can be saved as a recipe in the same go. What was picked is a draft (`add-<day>-<meal>`) until Toevoegen or Annuleren; a newly composed recipe joins it.
- After something that can be undone only a small "Redo" button shows, bottom right (Chad's word; it runs the undo). The text is there for screen readers. Messages without undo do show their text.
- Boodschappenlijst: every recipe still to cook has a header that unfolds to all its ingredients, to set each in or out of stock.
- Amber (`--accent`) is only for actions; protein is teal, a chosen item is a lighter brown. One amber button per screen, with a label that says what it does ("Diner aanvullen", "Op de lijst"). On phones the screen's main button floats above the tab bar (`MainBar` in `ui/motion.tsx`), on desktop it is in the header. No K/E/V letters beside grams (Chad).
- Movement is 150 to 300 ms and off with reduced motion: `ui/motion.tsx` has `morph` (recipe picture grows into the page, needs `data-photo`), `fly` (what you add flies to its tab), `useGlide` (lists rearrange, items need `data-g`) and `Unfold`.
- A recipe opened from Weekplanner goes back to Weekplanner (`origin` in state, `openRecipe(id, 'week')`). Each tab keeps its scroll (`tabScroll`), view and sorting (`useKeep`).
- Unfinished input survives leaving the page and a refresh: `lib/keep.ts` (`draft`/`keepDraft`, sessionStorage); saving or Annuleren drops it. Recently viewed recipes are in localStorage. Neither is synced; `forgetAll` clears both on logout.
- A recipe without a photo gets a drawn dish (`ui/dish.tsx`), chosen by matching its title and ingredients (Dutch and English). New ingredients go in `MATCH`; nothing recognised = a laid plate.
- `HoldButton` also confirms with two taps or Enter twice; Delete on a swipe row reveals its button; Alt+arrow moves a recipe in Weekplanner.
- No popups, except planning a recipe on a day on phones, which is a sheet from below (`PlanPage sheet`; Chad approved it 2026-12-24): sub-screens are sliding `Nested` pages; desktop lists open a side pane (`SplitView`; double click = full screen). A Caloriënteller entry always opens full page.
- Desktop = `desktop` flag in state (`min-width: 1024px`): sidebar instead of tab bar, same components.
- Suggesties has three equal buttons (`Tools`): Zoek, Koken met, Sorteer; the tapped one takes the row. With "Koken met" ingredients picked, a search stays within recipes that use them.
- Stock in the Caloriënteller: a recipe row says "Mist 3 ingrediënten" (words, never a bare number), a loose product "Niet op voorraad"; the entry page unfolds the list (`Stock`). Entered without values (`unvalued` in `lib/counter.ts`) is louder than out of stock and replaces it: red row, "Dit totaal is te laag" under the meal's total, the meal's row on the day, and "Invullen" that opens the product search with its name filled in. Portions are typed (`Portions`), decimals allowed.
- Installed on iPhone: no `black-translucent` status bar (iOS blurs and shortens the page), and `.edge` in `index.html` is the solid strip iOS needs at the top. A changed status bar tag only takes effect when the home screen icon is added again.
- Checking a change: `/tmp`-style harness — build `foods.db` with `server/test/fixture.mjs`, run a small fake Mealie (users/self, recipes, ratings, mealplans) and `server.mjs` with `STATIC_DIR=dist`, then drive it with Playwright (`require('playwright')`).

## Layout
`server/server.mjs` · `server/counter.mjs` + `server/migrations.mjs` (Caloriënteller) · `server/nutrition/` · `src/state.tsx` (app state, Mealie and household sync) · `src/lib/` (API client, model, counter store, browser history, shop list, storage, shared state, search, drafts and recents) · `src/screens/` (one file per tab, plus Products, Voeding, Connect, Staples) · `src/ui/` (fx, motion, dish, drawer, parts, wheel, icons) · `src/styles.css` (copied from the prototype; app additions and the phone layout at the end).
