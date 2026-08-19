# Multi-PC shop (LAN tills)

One **main PC** runs Electron + the Node API + the database. Extra PCs (tills) run Electron only and talk to that API over the shop LAN. **Internet is not required** for tills to sell, unless the main PC’s database itself is a cloud PostgreSQL server.

Tills never open SQLite or PostgreSQL themselves.

Related: [DESKTOP.md](../DESKTOP.md) (installers, license, data folder) · [README-BACKEND.md](../README-BACKEND.md) (`DB_PROVIDER`).

---

## License (how many PCs)

`maxDevices` on the shop license is the **total number of PCs** for that shop: **main PC + extra tills**. The shop cannot raise this in Settings. You raise it on the license platform (plan / license `max_devices`) and the shop re-validates online on the **main PC**.

Extra tills send a device id to the main API. Over the limit they get `403` (`TILL_LIMIT`). Activate the license on the main PC only.

Starter plans are 1 PC; a 2-PC shop needs a license with `max_devices: 2` (or Standard). Extra tills still **do not activate** that key — only the main PC does. Giving the key to another shop does **not** let them activate a second main PC (server allows **1 online bind** by default).

---

| Shop size | Database on the main PC | Notes |
|-----------|-------------------------|--------|
| 1–5 tills, typical POS | **SQLite** (default installer) | Simplest. File lives in the app data folder. |
| Same tills, you already run Postgres | **PostgreSQL** (local) | Needs a **PostgreSQL-built** installer + `DATABASE_URL` on the main PC only. |
| Main PC → hosted Postgres | **PostgreSQL** (cloud) | Same POS behaviour. **Main PC needs internet** to reach the host. Tills still use LAN → Node. |

You **cannot** switch SQLite ↔ PostgreSQL in Settings. The installer is baked at build time (`DB_PROVIDER`). Extra tills use the **same edition installer** (Pharmacy or Retail) as the main PC.

---

## Setup (SQLite or PostgreSQL — tills are the same)

### 1. Main PC

1. Install Payilo (Pharmacy or Retail).
2. Activate the license on **this** PC.
3. **Settings → This PC on LAN** → **Main PC (this till + database)**.
4. Enable **Share this PC on LAN**.
5. **Save** → **Restart app**.
6. Note the address shown, e.g. `http://192.168.1.10:3001`.
7. Windows Firewall: allow inbound **TCP 3001** (or the port shown) on the private network.

Keep this PC on during shop hours. If it sleeps or the API stops, every till stops.

### 2. Extra till (install alone, no internet)

You only need the **installer file** (USB / share folder) and the main PC’s LAN address.

1. Install the **same** app (same edition, ideally same version).
2. **Settings → This PC on LAN** → **Extra till**.
3. Enter `http://MAIN_PC_LAN_IP:3001`.
4. **Save** → **Restart app**.
5. Log in with shop users (accounts live on the main PC’s database).

Do **not** create a second shop / second database on the till. This PC must not run its own Node+SQLite for live sales.

### 3. Check

- Sale on till A appears on till B after refresh.
- Printer / cash drawer still use **that till’s** Windows printers.
- **Backup** only on the main PC (SQLite or PostgreSQL button, matching the installer).

---

## SQLite vs PostgreSQL

Extra tills do not change. Only the **main PC** process talks to the database.

### SQLite (default)

- File: `pos.db` in the [data folder](../DESKTOP.md#data-folder-per-computer).
- WAL + busy timeout + retries are applied on the Node process (several tills writing through one API).
- **Settings → Backup DB** creates a consistent snapshot (`VACUUM INTO`). Copy that file off-box (USB / another disk).

### PostgreSQL — local (same LAN / same PC)

- Install PostgreSQL on the **main PC** (or a machine the main PC can reach **without** the public internet, if you prefer).
- Build/run Payilo with `DB_PROVIDER=postgresql`.
- Set `DATABASE_URL` for the **backend process** at launch (not baked into the installer), e.g.  
  `postgresql://user:pass@127.0.0.1:5432/payilo_pos`
- Tills still point at `http://MAIN_PC:3001` — not at Postgres.
- **Backup DB** in Settings: SQLite uses `VACUUM INTO`; PostgreSQL uses `pg_dump` (separate button). Extra tills cannot back up.

### PostgreSQL — hosted / “online”

Same as local PostgreSQL for the POS: Node uses `DATABASE_URL`.

| | Local Postgres | Cloud Postgres |
|--|----------------|----------------|
| Tills | LAN → main PC Node | LAN → main PC Node |
| Internet | Not needed | **Main PC** must reach the host |
| If the link dies | Shop runs if Postgres is local | Shop stops until Node can connect again |
| Latency | Low | Depends on the host |

Do **not** point tills at the cloud URL. Always: till → shop Node → database.

---

## Updates

| Piece | Where it lives | How to update |
|-------|----------------|----------------|
| POS screens (packaged extra till loads UI from the main PC) | Served by the main PC API | Update the **main PC** first |
| Electron (print, drawer, LAN role) | Each PC’s installer | Run the new installer on **each** PC |
| Database file / Postgres | Main PC only | Back up **before** updating the main PC |

Recommended order: backup main PC → update main PC → confirm login/sale → update tills to the same installer version. Avoid mixing old Electron with a much newer server for long.

A till can be installed “alone” later with USB + the current main PC address; it does not need its own database copy.

---

## Backup

| Database | What to copy | Where |
|----------|----------------|-------|
| SQLite | **Settings → Backup SQLite** (`VACUUM INTO`) | Main PC only |
| PostgreSQL | **Settings → Backup PostgreSQL** (`pg_dump` → `.sql`). Needs `pg_dump` on that PC | Main PC only |

Extra tills have no shop `pos.db` to back up.

---

## Troubleshooting

| Symptom | Check |
|---------|--------|
| Till cannot connect | Main PC on, share enabled, restart after save, ping LAN IP, firewall 3001, address `http://…:3001` |
| Till works, then all stop | Main PC sleep / app quit / Postgres or `pos.db` disk issue |
| Two different shops | Till was left as **Main PC** (its own DB). Switch to Extra till and restart |
| License on the till | Activate on the **main PC**. Tills use that API |
| Backup fails | Main PC only. SQLite vs PostgreSQL button must match the installer. Postgres needs `pg_dump` installed |
| License allows N PCs but till blocked | Raise `max_devices` on the license platform and validate online on the main PC |
| Postgres build won’t start | `DATABASE_URL` missing or Node cannot reach the host |

---

## Developer notes

- Config file on each Electron PC: `lan-config.json` in the user data folder (`role`, `lanShare`, `port`, `serverUrl`).
- Main PC with share on: `POS_LAN_LISTEN=1`, bind `0.0.0.0`. CORS allows private LAN `http` origins.
- Extra till: does not fork the backend; window loads `http://main:3001`.
- `DB_PROVIDER` is build-locked; see [README-BACKEND.md](../README-BACKEND.md#database-provider-build-time).
