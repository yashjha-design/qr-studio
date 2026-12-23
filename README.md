# QR Studio

A free QR code maker. No login, no ads. Runs on this Mac.

Open `app/index.html` in Chrome, Safari or Edge.

## Folders

| Folder | What |
|---|---|
| `app/` | The maker (HTML, CSS, JS, font, two libraries) |
| `core/qr-core.js` | Content types, QR drawing, contrast checks. Shared by all |
| `worker/` | Scan tracking on Cloudflare Workers (free plan) |
| `plugins/figma/` | Figma plugin, ready to import |
| `plugins/canva/` | Canva app code and steps |
| `scripts/build-plugins.js` | Rebuilds the Figma panel after app changes |

## Features

- Content: link, text, WiFi, contact, email, SMS, call, WhatsApp, map, event
- Style: solid or gradient colors, 5 dot patterns, 4 corner shapes (outer and inner), logo, "Scan me" frame
- Scan check: reads the code back at large and small size, warns on low contrast
- Download PNG (up to 4000 px), SVG (any size), PDF (10 to 1000 mm, 300 dpi)
- My codes: every downloaded code with its name, search, and Edit
- Editable links: change where a printed code goes, and count scans (Cloudflare Worker)
- Saved styles, stored in the browser on this Mac

## After editing the app

```
node scripts/build-plugins.js
```

This updates `plugins/figma/ui.html`.

## Credits

- QR encoding: qrcode-generator by Kazuhiko Arase (MIT)
- Scan check: jsQR (Apache 2.0, `app/vendor/jsQR.LICENSE`)
- Font: Manrope (SIL Open Font License, `app/fonts/OFL.txt`)
