# Hotel Management System

Local system for tracking houses/rooms, bookings, guests, staff, billing and more.
Stack: FastAPI (Python) backend + React frontend, SQLite database, runs entirely on one PC.

## Running in development

**Backend** (http://127.0.0.1:8009):
```
cd backend
venv\Scripts\python.exe -m uvicorn app.main:app --port 8009
```
(`--reload` was tried but proved unreliable in this environment — it didn't always pick up schema/model
changes. Current approach: restart manually on a new port after backend code changes, and update
`frontend/src/api/client.js`'s baseURL to match. Earlier dev servers were left running on 8000/8001/8002 from
older code versions and couldn't be stopped automatically — safe to close those processes/terminal windows
whenever convenient. Stray servers now also on 8003/8004/8005/8006/8007/8008.)
First time only — create the database and the admin login:
```
cd backend
venv\Scripts\python.exe seed.py
```
Default login: `admin` / `admin123` (change this after first login once a "change password" screen is built).

**Frontend** (http://localhost:5173):
```
cd frontend
npm run dev
```

## What's built so far

- Auth & roles (admin / manager / receptionist / housekeeping)
- House & Room Setup: each house has a tree of spaces (hall / room / bathroom), rooms carry type, price, capacity, bathroom type
- Front Desk: walk-in & advance booking, whole-house or individual-room booking, live room status board, check-in/check-out/cancel, double-booking prevention
- Guests: profile with ID proof, contact, preferences
- Billing & Invoicing: auto-computed room charges (room price x nights), editable extra charges/tax%/discount/advance, manual payment entries (cash/card/UPI/split/online), auto due/partial/paid status
- Housekeeping: per-room cleaning status (clean/pending/in_progress), task assignment to staff, per-room checklist, linen/laundry send & return tracking
- Staff Management: employee profiles (name/role/phone/salary/joining date), manual daily attendance (present/absent/half_day), salary payments with advance deduction
- Inventory/Stores: items with unit & low-stock threshold, purchase/consumption transactions taggable to any house/space, auto-computed current stock, low-stock flagging, consumption blocked if it would exceed stock on hand
- Maintenance: issue reporting per room, assign to staff or vendor, status lifecycle (reported → in_progress → resolved), asset/equipment register with purchase & warranty dates
- Restaurant / Room Service POS: menu & pricing by category, order entry for walk-in tables or room service tied to a checked-in booking, orders tied to a booking auto-add their total to that booking's bill (extra charges + tax recomputed automatically), order status lifecycle (open → billed_to_room/closed)
- Reports & Dashboard: home screen (`/`) with a daily summary (rooms occupied today, check-ins/check-outs due, pending guest dues, low-stock items, pending housekeeping/maintenance, open restaurant orders) plus a full Reports page (`/reports`) with date-range occupancy % per house, revenue (billed vs. payments received) per house, monthly staff/payroll with attendance counts, and inventory purchase/consumption cost with a low-stock list
- Notifications: a bell icon in the top bar (every page) auto-generates alerts for checkout-due-today, pending guest dues, pending housekeeping/maintenance tasks, and low-stock items; polls every 30s, plays a short beep + shows a popup toast for new alerts, lets you dismiss one or mark all read, and alerts auto-clear once their underlying condition is resolved (e.g. a due gets paid)

## Packaging as a single .exe

Done. `backend/desktop_app.py` is the desktop entry point: it starts the same FastAPI app in the
background (on an auto-picked free port starting at 8111) and shows it in a native window via
`pywebview` (using the `edgechromium` renderer, i.e. the WebView2 runtime already built into Windows
10/11) — no browser, no terminal, no address bar.

**To build the .exe** (after any code change — rebuild the frontend first if you touched `frontend/src`):
```
cd frontend
npm run build
cd ..\backend
build_exe.bat
```
This produces **one file**: `backend\dist\HotelManagementSystem.exe`. Copy just that file anywhere on
the hotel's PC (Desktop, a USB stick, wherever) and double-click it to run — nothing else needs to be
installed or running alongside it.

**Data storage:** the first time it runs, it creates `hotel.db` right next to the .exe and auto-seeds
the `admin` / `admin123` login (no separate `seed.py` step needed, unlike the dev setup above). Back up
that single `hotel.db` file to keep all data; moving the .exe + its `hotel.db` together to another PC
carries everything over.

**Rebuilding:** PyInstaller can't overwrite the .exe while it's running — close the app window first,
then re-run `build_exe.bat`. The build pulls in `uvicorn`, `pywebview`, and `pythonnet`/`clr_loader`
(for the WebView2 bridge) via `--collect-all`, plus a couple of hidden-import hints for `python-jose`
and `passlib`'s bcrypt backend, which PyInstaller's static analysis can't discover on its own.
