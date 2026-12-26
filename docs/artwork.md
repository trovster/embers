# Embers artwork

You need Python with Pillow, and Chrome or Playwright's headless Chromium.

```sh
npm run dev        # in one terminal
npm run artwork    # in another
npm run startup    # launch images
```

If the dev server isn't on port 5173, run `python3 scripts/brand.py && node scripts/artwork.mjs URL` instead of `npm run artwork`.

- **The logo** (`public/assets/ui/logo.webp`) comes from `brand/logo.png`. `scripts/brand.py` brightens the first letter, which is too dark to read over the trees.
- **Icons** (`public/assets/ui/`) come from `brand/icon.png`. They are square and full-bleed, because iOS and Android cut their own corners. The smallest is cropped closer.
- **The social card** (`public/assets/img/og-image.jpg`) is the logo over a fixed moment of a fixed flight in the running game.
- **Launch images** (`public/assets/startup/`) aren't committed: the workflow makes them before each build. The matching `<link>` tags are in `index.html`. For a new device, add its size to `DEVICES` in `scripts/startup-images.py`, run `python3 scripts/startup-images.py`, and replace the tags with the ones it prints.

The page background, `#splash`, the launch images, the manifest and `theme-color` all use `#120a06`, and the logo is the same size on the loading screen and in the launch images. If you change one, change them all.
