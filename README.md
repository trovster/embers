![Embers: Burn bright, fly fast.](public/assets/img/og-image.jpg)

# Embers

> **Burn bright, fly fast.**

[![Play Embers](play-the-game.svg)](https://embers.games.trovster.com)
<br>
[Find out more](https://games.trovster.com/embers/)

A night flight through a pine forest, built with three.js. A spark lifts out of a camp fire, swells into a ball of fire and sets off down a winding path. You follow just behind it, and you are the only light there is.

Burn bright and you fly faster and see further. Burn low and the dark closes in. Fly through dry brush, pine cones, driftwood and log piles to stay alight, and through each cold camp fire to light it. On the way to dawn the trees open onto a lake, and the path winds through a sleeping campsite.

| | Touch and mouse | Tilt | Keyboard |
| --- | --- | --- | --- |
| Steer | Press anywhere and drag left or right | Tip the left or right edge down | ← / → or A / D |
| Float up or down a little | Drag up or down | Tip the top edge up or down | ↑ / ↓ or W / S |
| Catch again when you go out | Tap as the ember glows | Tap | Space, Enter or any flying key |
| Pause | Button, top right | | P or Escape |
| Mute | Button, top left | | M |

Let go and the fire settles at its usual height and drifts along the path by itself, but it won't dodge anything. Float up to clear fallen logs, though you'll miss the fuel on the ground while you're up there.

Tilt is off each time you open the game, until you press its button next to the sound on a phone or tablet. However you're holding the device when you start or carry on counts as level. It needs https, and iOS asks for permission first.

- **Night Run:** 5 km and seven camp fires, from dusk to dawn. It takes about six and a half minutes. If you burn out, you can rise again from the last camp fire you lit.
- **Endless:** the same forest with no end. How far can you go?
- **Wander:** you can't go out, and trees only nudge you aside.

Clipping a tree costs a quarter of a full fire, and hitting one squarely ends the flight. They stand closer together the further you stray from the path, until there's no way through. When your heat runs out you fall as an ember, which glows three times. Press on a glow and you catch again, once in each run.

## Development

Use Node 24 (`.nvmrc`). Run `npm ci`, then `npm run dev`. `npm test` checks the forest, the flight and the runs, with an autopilot that flies whole nights. `npm run build` type-checks and builds `dist/`.

Add these to the URL to jump to a view:

- `?seed=7` picks the forest. The same seed is always the same night.
- `?mode=night|endless|wander` starts straight away.
- `?from=700` starts that many metres along: 700 is the lake, 2800 the campsite, 4100 the snow and 4900 almost dawn.
- `?heat=20` sets the heat you start with.
- `?bot` flies by itself.
- `?stats` shows the frame rate and flight numbers.
- `?touch=1` uses the lighter drawing settings for phones.

`window.game` is available in development.

## How it works

The forest is made from the seed in rows 32 m deep, as you reach them. The path is three sine waves added together, so it never crosses itself, and everything else is placed by its distance from the path.

- `src/sim/`: the forest, the flight and the rules. It doesn't use three.js and runs on a fixed 120 Hz step, so tests can replay it exactly.
- `src/game/`: the trees, ground, lake, campsite, fire and embers, the synthesised sound, and the camera and game loop (`Game.ts`).

**The light.** Only the fire casts shadows, and it flies low among upright trunks, so the shadows don't need a shadow map. Each frame `trace()` in `Light.ts` finds the nearest trunk, log or cabin in every direction round the fire and stores the distances in a texture one pixel high. Every surface looks itself up in it, and so does the haze, which is where the beams between the trunks come from. Ferns are too small for that, so their shadows are the ferns drawn again, flat on the ground.

If a device can't keep up, the game draws fewer pixels.

## GitHub Pages

The workflow in `.github/workflows/pages.yml` tests, builds and deploys the game on every push to `main`. Set the repository's Pages source to **GitHub Actions**. It gets the public URL and base path from GitHub, so it works at a repository path and at a custom domain. To build for a particular URL by hand:

```sh
VITE_SITE_URL=https://example.com/embers/ npm run build -- --base=/embers/
```

The build also emits `sw.js`, which stores the whole game so that it plays offline after the first visit (on https or localhost).

## Assets

The forest, the cabins and the fire are built in code, and the sound is synthesised, so there are no models, textures or recordings to download. For the logo, icons, social card and launch images, see [docs/artwork.md](docs/artwork.md).

- Lettering in the game: [Barlow](https://github.com/jpt/barlow) (SIL Open Font License).
- Shapes of the trees and the sky: [Pine Forest at Sunset](https://sketchfab.com/3d-models/pine-forest-at-sunset-bef89be6b189456095db79107045d726) by Jagobo was the reference. None of it is in the game.
