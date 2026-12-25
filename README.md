# IG Clean

A single-file userscript for a distraction-free Instagram Web experience on iOS Safari, desktop browsers (Chrome, Firefox, Brave, Edge, Arc, Safari), and Android Firefox.

## Features (all toggleable in-app via the `⚙` button)

- **Chronological Following feed:** Locks home to `https://www.instagram.com/?variant=following`.
- **Hide Ads & Suggested posts:** Strips sponsored/suggested entries from feed API payloads before render, with a DOM fallback.
- **Block Reels:** Hides the Reels nav icon and redirects `/reels/` (with an option to still allow direct `/reel/<id>` links sent in DMs).
- **Block Shop:** Hides Shop links and redirects `/shop/`.
- **Hide Explore grid (keep Search):** Keeps the Explore/Search icon and `/explore/` search bar working while hiding the algorithmic Explore grid.

## Install

### iOS Safari
1. Install the free **Userscripts** app from the App Store and enable it in **Settings → Safari → Extensions → Userscripts** (allow on `instagram.com`).
2. Open the raw script URL in Safari and save it into your Userscripts folder:
   `https://raw.githubusercontent.com/lywjoel/ig-clean/main/ig-clean.user.js`
3. Open `https://www.instagram.com` in Safari.

### Desktop (Chrome / Firefox / Brave / Edge / Arc) & Android Firefox
1. Install **Violentmonkey** or **Tampermonkey**.
2. Open the raw script URL to install with automatic updates:
   `https://raw.githubusercontent.com/lywjoel/ig-clean/main/ig-clean.user.js`

> Note: Mobile Chrome on iOS and Android does not support browser extensions.

## Verify locally

```bash
node --test
```
