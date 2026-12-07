# Web Bluetooth Scanner

Scan, inspect and log nearby Bluetooth Low Energy (BLE) devices — entirely in the browser, with the [Web Bluetooth API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Bluetooth_API). No install, no native app, no server: the page makes no network requests at all.

**Live demo:** https://shunichi19990314-oss.github.io/web-bluetooth-scanner/

## Why this exists

Debugging BLE firmware usually means reaching for a native app (nRF Connect, LightBlue). Those are great, but they need an install and a phone. This tool covers the quick check — *is my ESP32 / nRF / Arduino actually advertising the services I expect?* — from any desktop Chrome or Edge window, and it doubles as a readable, dependency-free example of the Web Bluetooth API.

## Features

- **Scan** nearby BLE devices via the browser's own device picker (name-prefix and service-UUID filters, or accept-all)
- **Inspect** a device: connect over GATT, list primary services and characteristics with their properties, and read characteristic values as hex
- **Known service names** — standard 16-bit UUIDs (Heart Rate `0x180D`, Battery `0x180F`, Environmental Sensing `0x181A`, …) are shown with friendly names
- **Event log** — every discovery, connection and read is timestamped; copy it or export it
- **Export** the session as JSON or CSV
- **Simulator** — no BLE hardware? The "Simulate a device" button adds a mock ESP32 / nRF52 / keyboard so you can try the whole UI
- **Privacy** — everything runs locally in your browser; discovered devices and logs never leave your machine

## Requirements

- Chrome or Edge (desktop, or Android) — Web Bluetooth is not available in Firefox or Safari
- Served over **HTTPS or localhost** (GitHub Pages works)
- A user gesture to start scanning (the browser shows its own device picker; this page never sees devices you don't pick)

## Usage

1. Open the [live demo](https://shunichi19990314-oss.github.io/web-bluetooth-scanner/) (or open `index.html` from a local static server, e.g. `npx serve .`).
2. Click **Start scan** and pick a device in the browser dialog.
3. Click **Inspect** on a discovered device, then **Connect & list services**.
4. Expand a service and click **Read value** on any readable characteristic.
5. Export the session with **Export JSON** / **Export CSV** when you're done.

### Local development

```sh
# any static server works, e.g.
npx serve .
# or
python3 -m http.server 8000
```

Then open http://localhost:8000 — Web Bluetooth works on localhost without HTTPS.

## Project structure

```
index.html   — UI
app.js       — all Web Bluetooth logic (~350 lines, no dependencies)
styles.css   — styling
```

## Browser support

| Browser | Support |
| ------- | ------- |
| Chrome / Edge (desktop, Android) | ✅ Full |
| ChromeOS | ✅ Full |
| Firefox, Safari | ❌ No Web Bluetooth API |

## License

MIT — see [LICENSE](LICENSE).
