# T Krobot Stickers

Transparent PNG sticker assets for T Krobot, Tinkertanker's robot mascot with glasses, and the TT Stickers iOS app that ships them.

Browse and download the pack at [stickers.tk.sg](https://stickers.tk.sg).

**Agents:** start at `AGENTS.md`.

## Files

- `stickers/`: definitive 1254×1254 transparent PNG masters, with `manifest.json` as the authoritative catalogue (descriptions, tags, provenance) and `contact-sheet.png` as the visual overview.
- `models/tkrobot-3d-opus/`: the rigged 3D T Krobot, its sources and print files.
- `docs/`: generation guidance and skills; `references/hand-size-anchor.png` locks hand/finger scale.
- `tools/scripts/`: pack verification, contact sheet, README sync, site manifest, and chat export helpers.
- `archive/`: historical attempts and references; consult when a manifest `source_path` points there.

No licence is granted by default; treat these as Tinkertanker mascot assets unless separately approved. One exception: the 3D model (`tkrobot.glb`) is free for personal and classroom use. Do not sell it, or suggest that Tinkertanker endorses what you make with it.

## iOS app

See `ios/README.md` for TT Stickers (iMessage + WhatsApp) Xcode setup and bundle IDs, and `docs/ios-app-migration.md` for remaining App Store and legacy-repo work.

After changing the pack, generate 512 WebP/PNG chat assets in gitignored `ios/Derived/`:

```sh
python3 tools/scripts/export_chat_pack.py
```

## Website

The gallery in `site/` uses Cloudflare Workers Static Assets: Worker `tkrobot-stickers`, **Tinkertanker** account (`b8b1032c61d9475cd00229c74db7ec72`), serving `stickers.tk.sg` and `tkrobot-stickers.tinkertanker.workers.dev`. It offers uncropped previews, single and multi-file downloads, and update dates from Git history.

Use Node.js 22+ and Python 3 with a full Git checkout (`git fetch --unshallow` if needed):

```sh
npm ci
npm run build
# With CLOUDFLARE_API_TOKEN supplied securely:
npm run deploy
```

The 3D page at `/3d/` lives in `site/3d/`. The build bundles it with three.js, compresses the model for the page, and offers the original `tkrobot.glb` as the download, so it needs `npm ci` first. After changing the model, rebuild it in `models/tkrobot-3d-opus/` and then rebuild the site.

The build refreshes `site/stickers.json` and stages only the public site and pack in gitignored `dist/`, excluding iOS assets, archives, and credentials. PNGs use immutable caching; site files revalidate. `/healthz` returns `ok`.

Agent guidance lives at [`/llms.txt`](https://stickers.tk.sg/llms.txt), advertised by the gallery's HTML and an HTTP `Link` header. It maps conversational intent to real PNG downloads, explains format and tone, and grants no usage rights. Keep its choices and links in sync when the pack changes. `site/stickers.json` includes descriptions and tags generated from the authoritative manifest, alongside versioned asset paths. WebMCP is intentionally not added: this public static catalog needs no browser-state actions, and direct HTTP retrieval also works for agents outside a browser.

Deploy from a Tinkertanker orb, which already has a Cloudflare credential:

```sh
CLOUDFLARE_API_TOKEN="$CLOUDFLARE_API_KEY_TT" npm run deploy
```

We don't deploy from GitHub: pushing `main` or a `v*` tag deploys nothing. To deploy from somewhere else, use a Cloudflare token with Tinkertanker account permissions **Workers Scripts Edit** and **Account Settings Read**, plus **tk.sg Zone Read** and **DNS Edit** for custom domains.
