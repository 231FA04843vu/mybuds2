# Nord Buds 2 — Web Bluetooth Control App

A lightweight, HeyMelody-style **Web Bluetooth PWA** designed for your **iPhone 17** — no Mac, no `.ipa` signing, no Apple ID password in Windows tools, and no 7-day re-signing.

## Files
- `index.html` — Mobile-first 3-tab UI (`Controls`, `BLE Lab`, `iPhone Setup`)
- `styles.css` — Dark glass theme with iPhone safe-area inset support
- `protocol.js` — OnePlus OPOv1 BLE UUIDs (`0000079a-...`), handshake (`HELLO` + `REGISTER`), ANC/EQ/BassWave/Game Mode/Battery packet builders & parser
- `ble.js` — Web Bluetooth client (`writeValueWithoutResponse`, notifications, full GATT service scanner, environment detector)
- `app.js` — UI state, Demo Mode, raw hex debugger, live TX/RX log
- `manifest.webmanifest`, `icon.svg`, `sw.js` — PWA metadata, icon, and offline cache

## Host on GitHub Pages (HTTPS)
1. Push this repo to GitHub (`main` branch).
2. In your GitHub repo go to **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. The included workflow `.github/workflows/deploy-pages.yml` automatically deploys this folder to:
   `https://<your-username>.github.io/<repo-name>/`

## Use as a Home Screen Icon on iPhone 17
Because **iOS Safari blocks Web Bluetooth**, use **Bluefy** (free on the App Store):
1. Install **Bluefy** on your iPhone 17.
2. Pair your **OnePlus Nord Buds 2** in iPhone **Settings → Bluetooth**.
3. Open **Shortcuts → + → Add Action → Open URL**.
4. Enter:
   ```
   bluefy://open?url=https://<your-username>.github.io/<repo-name>/
   ```
5. Tap the shortcut title → **Add to Home Screen** → name it **Nord Buds 2** and choose an icon.

## Local Preview on Windows (Chrome/Edge)
```powershell
npx --yes serve .
```
Or with Python:
```powershell
python -m http.server 8080
```
Open `http://localhost:8080` in Chrome or Edge.

## Verifying Your Nord Buds 2 Firmware
1. Open the **BLE Lab** tab and tap **Connect Buds** (or **Connect (Filtered)**).
2. Check **Discovered GATT Services** for `0000079a-d102-11e1-9b23-00025b00a5a5`.
3. If a command doesn't behave as expected on your firmware, tap **Copy** in **Live Packet Log** and inspect/tune the packet bytes in `protocol.js`.
