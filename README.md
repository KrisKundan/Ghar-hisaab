# Ghar Hisab — Cloud edition (GitHub Pages + Firebase)

This is the house construction expense manager as a **free website**: one address that works on your laptop and phone, from anywhere, with no computer of yours kept running.

- **GitHub Pages** hosts the app's screens.
- **Firebase Authentication** handles sign-in, by email and password.
- **Cloud Firestore** stores every record. It is cached on each device, so the app also works offline.
- **Receipt photos** are shrunk in the browser to about 300 KB each and stored in Firestore, so no paid storage plan is needed.

👉 **To set it up, follow [SETUP.md](SETUP.md).** It takes about 25 minutes of point-and-click.

## What's the same as the laptop version
All features are the same:
- dashboard and charts
- nested sections
- expenses with quantity × rate
- partial payments, contractor and labour advances and adjustments
- budgets
- suppliers and their ledger
- labour attendance and wage bills
- pending payments
- 13 reports with Excel, CSV and PDF export
- recycle bin and undo
- activity history
- import from Excel or CSV
- full backup and restore
- bill scanning (OCR)
- calendar and material price history
- multiple projects
- light and dark mode
- ₹ amounts with Indian grouping, and DD/MM/YYYY dates

All money is stored as integer paise, exactly as before.

## What's different
| | Laptop version | Cloud edition |
|---|---|---|
| Where it runs | Your laptop must be on | Anywhere, any device |
| Login | Username + password stored in the app | Email + password via Firebase |
| Data | SQLite file on the laptop | Your own Firebase project |
| Receipts | Original files, up to 20 MB | Photos shrunk to about 300 KB; PDFs under 0.9 MB; no HEIC |
| Automatic daily snapshots | Yes | No. Download a backup weekly (the app reminds you) |
| Offline | – | Opens and saves offline, and syncs later |
| Cost | Free | Free (Firebase Spark plan + GitHub Pages) |

Backups from the laptop version can be restored into the cloud edition.

## How it works
There's no server. The original server logic was rewritten to run in the browser, in `src/engine/`:
- Pages still request `/api/...` addresses.
- `src/lib/client.ts` answers those requests in the browser, using the engine.
- The engine reads and writes through a `Store`:
  - `FirestoreStore` in production. It keeps live listeners on the open project, an IndexedDB offline cache, and atomic write batches.
  - `MemoryStore` for tests and demo mode.
- `public/sw.js` caches the app's own files, so it opens with no internet.

```
src/engine/      categories, expenses, payments, suppliers (+ labour), dashboard, reports,
                 exporters (Excel/CSV/PDF), importer, backup, trash, sample, router, stores
src/app/(app)/   pages
firestore.rules  security rules (only listed emails can read/write)
.github/workflows/deploy.yml   builds and publishes to GitHub Pages
```

## Developing
```bash
npm install
npm run demo        # http://localhost:3000, in-memory demo data, no Firebase needed
# with your Firebase project: put the config in .env.local (see .env.example), then
npm run dev
```

## Tests
```bash
npx tsx tests/engine-server.ts 3500 &              # the engine behind a tiny HTTP test server
python3 tests/api_test.py http://localhost:3500    # 94 checks: maths, payments, advances, roll-ups, exports, import, backup/restore

NEXT_PUBLIC_DEMO=1 NEXT_PUBLIC_BASE_PATH=/ghar-hisab npx next build
mkdir -p /tmp/site && ln -s "$PWD/out" /tmp/site/ghar-hisab && (cd /tmp/site && python3 -m http.server 3600 &)
python3 tests/ui_smoke.py http://localhost:3600/ghar-hisab /tmp/shots   # browser test (Playwright + Chrome)
```

Fonts: DejaVu Sans (`public/fonts/DejaVu-LICENSE.txt`).
