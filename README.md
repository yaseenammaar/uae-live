# UAE Live

A mobile-first live map of the UAE that runs in the browser: rain radar, heat, storm risk, clouds, flights, optional traffic, secret spots and trails, in-app directions, and a trip planner ("Travel the UAE like no one did before").

## Web version (GitHub Pages)

The site works as plain static files. On a static host, live flights and traffic are switched off because they need `server.py` as a proxy. Radar, weather, secrets, directions and the trip planner call their sources directly.

## Admin panel

Open `admin.html` (on the live site: `/uae-live/admin.html`) to switch features on or off for everyone and to set an announcement banner.

- Changes are saved to `config/features.json` in this repo through the GitHub API, and GitHub Pages serves the new file within about a minute.
- Publishing needs a fine-grained GitHub token with **Contents: Read and write** on this repo only. Anyone can open the page, but only someone with such a token can publish.
- **Preview** opens the app with your unpublished settings (`?flags=…`) without changing anything for other people.

## Run it

```bash
python3 server.py
```

Open http://localhost:5173. To try it on your phone, open `http://<your-mac's-LAN-IP>:5173` on the same Wi‑Fi. Note that the "my location" button only works over HTTPS or on localhost.

To turn on the traffic layer, get a free key at developer.tomtom.com and run:

```bash
TOMTOM_KEY=your_key python3 server.py
```

No build step and no npm. The server is Python's standard library only.

## What's in it

| Layer | Source | Notes |
|---|---|---|
| Rain radar | RainViewer | Past 2 hours in 10-minute frames with a play/scrub timeline. Tiles go through `server.py`, which caches them; RainViewer allows 500 tile requests per minute per IP. Free for personal use only. |
| Heat | Open-Meteo | Temperature over a 0.35° grid. The colour scale follows today's min and max, so hotspots stand out in any season. |
| Storm risk | Open-Meteo | CAPE (thunderstorm energy) scaled by cloud cover. This is a model estimate, not a hail or lightning warning. |
| Clouds | Open-Meteo | Cloud cover %. |
| Flights | adsb.lol | Live ADS-B data within 250 nm, polled every 10 s and moved smoothly between updates. Proxied because adsb.lol sends no CORS header. |
| Traffic | TomTom flow tiles | Needs `TOMTOM_KEY`, which stays on the server. |
| Base map | OpenFreeMap (dark and light) | Free, no key. |
| Secrets & trails | `data/secrets.json` | Hand-picked from resident roundups. Many pins are approximate. |
| Sights | `data/sights.json` | Major monuments and attractions. Pins marked approx are close, not exact. |
| 3D Museum of the Future | `models/museum-of-the-future/` | "dubai museum of the future" by mdsamiurr05 on Sketchfab, CC BY 4.0. Textures resized; scaled to the real 139 × 39 × 77 m and placed on its OpenStreetMap footprint. |
| Directions & trips | FOSSGIS OSRM (routing.openstreetmap.de) | OpenStreetMap routing, no live traffic. Trips group stops by region and keep each day to roughly 08:30–18:30. |

Open-Meteo is free for non-commercial use only. RainViewer's free tier is for personal use only. Check both before launching publicly.

## Files

- `index.html` contains the markup: top bar, layer chips, floating buttons and the bottom sheet.
- `styles.css` holds the dark glass UI, the sheet and the safe-area handling.
- `app.js` has the map, the layers, the data polling and the draggable sheet.
- `server.py` serves the static files and proxies `/api/flights`, `/api/radar/*`, `/api/traffic/*` and `/api/config`.

## Next ideas

- NASA FIRMS fire and heat hotspots (needs a free key)
- NCM weather alerts
- GDELT news "trending areas"
- Hail and lightning from Xweather or Tomorrow.io (paid)
- Dubai RTA transit stops from GTFS
