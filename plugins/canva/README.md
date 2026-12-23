# QR Studio for Canva

A Canva app that makes a QR code and adds it to your design.
It uses the same core as the web app (`core/qr-core.js`).

Status: written against the Canva Apps SDK docs, not yet run inside Canva.
Canva needs your developer account to run it.

## Run it

1. Sign in at https://www.canva.com/developers and create an app.
2. In Terminal, make a starter project:
   ```
   npx @canva/cli@latest create qr-studio-canva
   cd qr-studio-canva
   npm install qrcode-generator
   ```
3. Copy two files into the starter's app folder (the folder that holds its `app.tsx`):
   - `qr-studio/plugins/canva/app.tsx` (replace the starter's file)
   - `qr-studio/core/qr-core.js`, renamed to `qr-core.js` next to it
4. Start it with `npm start`, then open the preview link in the Developer Portal.

## What it has

- All 10 content types: link, text, WiFi, contact, email, SMS, call, WhatsApp, map, event
- Pattern, corners, code and background color, "Scan me" frame
- Low-contrast warnings
- Adds a 1200 px PNG to the design

The web app has more (gradients, logo, saved styles, history, scan tracking).
Those can be added here later.
