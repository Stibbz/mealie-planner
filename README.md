# Foodplanner

A phone-first app on top of [Mealie](https://mealie.io): count calories against a day target, keep track of what is in the house, get recipes ranked by what you can make, plan the week and get a shopping list. The app itself is in Dutch.

One container: a small Node server without dependencies that serves the app, passes requests on to Mealie and stores the app's own data. It holds no Mealie credentials; everyone logs in with their own Mealie account.

## Install and update

You need Docker with Compose, a running Mealie on the same Docker network (`external`), and a reverse proxy that gives the app https (the camera for barcodes needs it).

1. Clone this repository to `~/Docker/mealie-planner` and include `docker-compose.mealie-planner.yml` in your compose setup.
2. Make the data folder, writable by the user the container runs as: `mkdir ~/Docker/mealie-planner/data`.
3. From `~/Docker`: `sudo docker compose up -d --build mealie-planner`. The same command installs an update after `git pull`.
4. Open the app and log in with your Mealie account.

| Setting | Default | What it is |
|---|---|---|
| `MEALIE_URL` | required | Where the server reaches Mealie |
| `MEALIE_PUBLIC_URL` | required | Mealie's address in the browser |
| `DATA_DIR` | `/data` | Everything the app stores |
| `NUTRITION_DB` | `DATA_DIR/foods.db` | Products, their values and what everyone ate |
| `BACKUP_DIR` | `DATA_DIR/backups` | The daily backups |
| `NOTIFY_URL` | empty | Address that gets a plain text POST about errors, a failed backup or Mealie being away, for example an [ntfy](https://ntfy.sh) topic. In the compose file it comes from `FOODPLANNER_NOTIFY_URL` |

`foods.db` must exist before the Caloriënteller works. Its tables are in `app/server/nutrition/schema.sql`; `nevo-import.mjs` beside it fills it from a NEVO download. The app adds its own tables when it starts.

## Backup and restore

While it runs, the app makes one backup a day in `data/backups/<date>/` and keeps the last 7. Do not copy `data/foods.db` by itself from a running app: recent changes are in `foods.db-wal` next to it.

These backups are on the same disk as the data. **Include `data/backups` in the server's own backup**, or a broken disk takes both.

To restore a day, from `~/Docker`:

```sh
sudo docker compose stop mealie-planner
cp -a mealie-planner/data mealie-planner/data-before-restore
cd mealie-planner/data
rm -f foods.db-wal foods.db-shm
cp backups/2026-12-28/* .
cd ../..
sudo docker compose start mealie-planner
```

Leaving the old `-wal` file in place would damage the restored database. The files must stay writable by the container's user. Recipes and the week plan are Mealie's, so they are in Mealie's backup.

## Going back to an older version

`git checkout <commit>` in `~/Docker/mealie-planner`, then build again as above. `git checkout main` brings you back.

## Development

Needs Node 22.18 or newer.

```sh
cd app
npm ci
npm run demo   # server with a made-up Mealie; any username and password; data is thrown away
npm run dev    # in a second terminal: the app, on http://localhost:5173
npm test
npx tsc --noEmit
```

Nothing here touches a real Mealie unless you set `VITE_MEALIE_URL` and run `npm run server` yourself. How the app works and the rules for its design are in [CLAUDE.md](CLAUDE.md).
