# Scan tracking (Cloudflare Workers, free plan)

Link codes can open a short link like `https://qr-studio.you.workers.dev/r/aB3xY7k`.
Each scan is counted, then the person goes to your real page.

What is saved per scan: time, country, and device type (phone, tablet, desktop).
No IP address, no cookies.

Free plan limits: 100,000 requests a day on Workers, and D1's free storage and writes.
That is plenty for normal QR use.

## Set up (about 10 minutes)

You need a free Cloudflare account and Node.js 18 or newer.

```
cd qr-studio/worker
npm install
npx wrangler login
npx wrangler d1 create qr-studio
```

Copy the `database_id` it prints into `wrangler.toml`. Then:

```
npm run db:remote
npx wrangler secret put ADMIN_TOKEN
npm run deploy
```

For `ADMIN_TOKEN`, type a long random password. Keep it private.
It stops other people from making links on your worker.

`deploy` prints your worker address. In QR Studio, open **Scan tracking**,
paste the address and the admin key, and click **Save and test**.

## Use it

1. Pick **Link**, type your page address.
2. Tick **Count scans**, then **Make tracked link**.
3. Download the code. Counts show under the link and in **My codes**.
   Click **Stats** to see scans by day, countries, devices, time of day,
   day of the week and the latest scans.
4. To send a printed code somewhere new: **Scan tracking** → **Change link**.

## Try it on this Mac first

```
echo 'ADMIN_TOKEN=test-key' > .dev.vars
npm run db:local
npm run dev
```

## API

| Route | Does |
|---|---|
| `GET /r/:id` | Counts a scan, redirects |
| `POST /api/links` `{ "url": "https://..." }` | Makes a link (admin key) |
| `GET /api/links` | Lists links and counts (admin key) |
| `GET /api/links/:id?tz=330` | Totals, scans by day for the last 30 days, countries, devices, time of day, weekday and the latest 25 scans. `tz` is your offset from UTC in minutes, so days and hours match your clock (admin key) |
| `PATCH /api/links/:id` `{ "url": "https://..." }` | Changes where a link goes. Printed codes keep working (admin key) |
| `PATCH /api/links/:id` `{ "archived": true }` | Hides a link from the list. Printed codes keep working (admin key) |
| `DELETE /api/links/:id` | Stops a link. Printed codes stop working (admin key) |
| `POST /api/links/:id/restore` | Undoes a delete, within 30 days (admin key) |
| `GET /api/links/:id/history` | Every page the link has opened, newest first (admin key) |
| `GET /api/trash` | Links deleted in the last 30 days (admin key) |

Send the admin key as `Authorization: Bearer <key>`.
