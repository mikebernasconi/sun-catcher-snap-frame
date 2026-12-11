# Sun Catcher Snap Frame

for single-color printers

by Sun Catcher Studio

Turn a stained-glass picture into a snap-together sun catcher you can print on a **single-color** (one nozzle) 3D printer.

The picture’s dark lines become the lead came. The colored regions become panes. The download is a zip of plain 3MF files: a front lead, a back lead, and one plate per pane color, plus STL copies and an assembly guide PDF. There is no server. The page runs entirely in your browser.

## Run it locally

The app is static. Modules and the geometry engine need to be served over HTTP (opening the HTML file directly will not load them).

```bash
cd sun-catcher-snap-frame
python3 -m http.server 8080
```

Then open http://localhost:8080/

`npm install` is only for the check script below. The site itself has no build step.

## Use it

1. Start from the rose window or sunny hills sample, or drop in your own PNG or JPG. Dark lines are lead. Flat colors are panes. A plain light background around the art is ignored.
2. Choose a circle, rectangle, oval, or a shape that follows the art. Set the size in inches or millimetres. Leave the hanging loop on unless you do not want one.
3. Colors and Detail simplify the picture. Bolder drops small shapes. The lead never goes under 4 mm, and a pane opening never goes under 4.6 mm across.
4. Give each color a filament. Translucent panes glow in the room-side preview. Solid panes stay opaque. **My filaments** is your own list, stored only in this browser, with JSON import and export.
5. Download the zip. In your slicer, do not flip the parts. The front lead prints window-face down (sockets up). The back lead prints pins up. Panes print lip down.

**Find on 3DFilamentProfiles** opens [their site](https://3dfilamentprofiles.com/filaments?search=) in a new tab so you can look up a hex and a transmission distance, then paste those into My filaments. Their [terms](https://3dfilamentprofiles.com/terms) forbid scraping and mirroring, and bulk access is only through the [licensed API](https://3dfilamentprofiles.com/docs/api). That API does not send CORS headers (`Access-Control-Allow-Origin` is absent on `GET /api/v1/filaments`), so a web page cannot call it. This app does not bundle their data and does not ask for an API key.

The built-in palette is a short list of common translucent and solid PLA colors with generic names. It is not copied from a filament database. The [Open Filament Database](https://openfilamentdatabase.org) is MIT-licensed and would allow redistribution with credit, but it is not bundled here. You can import your own JSON instead.

## Deploy on GitHub Pages

Paths are relative, so the site works at `https://<user>.github.io/<repo>/`.

1. Push this repo to GitHub.
2. Settings → Pages → Build and deployment → GitHub Actions.
3. The workflow in `.github/workflows/pages.yml` publishes the static files on every push to `main`. No build step runs at serve time.

## What you get

| File | What it is |
|---|---|
| `*_Front_Lead.3mf` / `.stl` | Front came, sockets up, window face on the bed. Includes the hanging loop. |
| `*_Back_Lead.3mf` / `.stl` | Back came, pins up. Flip it left-to-right onto the front. |
| `*_Panes_<Color>.3mf` / `.stl` | Every pane of that filament, lip down, as separate named objects. |
| `*_Instructions.pdf` | Filament list, which file is which color, print orientation, numbered pane map, assembly steps. |

3MF files contain geometry, part names, and display colors only. They do not contain printer profiles, process presets, or gcode.

Weights in the PDF are estimates from mesh volume at 1.24 g/cm³. Your slicer has the real time.

## Fit (do not change these)

These are the fit2 dimensions from the working sg_gen v0.7 snap frame (Evans Logo / Lilac / Sailboat). The app uses them as-is.

| | mm |
|---|---|
| Pane body clearance, each side | 0.30 |
| Rebate into the lead | 1.30 |
| Lip clearance inside the rebate | 0.18 |
| Lip catch into the lead | 1.12 (minimum 1.05) |
| Front groove / back groove | 0.80 / 0.50 |
| Lip chamfer | 0.30 × 0.40 |
| Pane thickness | 2.95 |
| Each lead half | 2.60 (5.20 assembled) |
| Snap pin | 3.00 diameter, 1.90 long, 2.85 constriction |
| Alignment socket | 3.10 |
| Pin wall / pin spacing | 1.20 / 20 |

Lead between panes is 4–6 mm depending on the Detail slider, never under 4 mm. The outer border defaults to 8 mm (7.5 mm minimum, so a 3 mm pin still has a wall). The loop is 11.5 mm outside radius, 5.5 mm hole, sitting 5.5 mm down from the top edge.

## Check the geometry

```bash
npm install
npm run samples   # redraws samples/ if you want to regenerate them
npm run verify
```

`npm run verify` builds a two-pane coupon and the rose window, reloads every 3MF into the geometry kernel, and checks that the meshes are watertight solids and that the snap interference, thicknesses, and clearances match the table above.

## Third-party code

Geometry booleans use [Manifold](https://github.com/elalish/manifold) (Apache-2.0). The PDF uses [pdf-lib](https://pdf-lib.js.org/) (MIT). Zip files use [fflate](https://github.com/101arrowz/fflate) (MIT). Copies and licenses are in `vendor/`.

## Limits

- The tracer wants a stained-glass style picture: dark lead lines and flat panes. Photos and soft gradients get simplified hard, on purpose.
- Very thin glass is dropped rather than printed as a sliver.
- Pins sit in the outer came (and in any lead wide enough for a 3 mm pin plus 1.2 mm of wall). Narrow interior leads do not get pins. The lip, not the pins, holds each pane.
- A piece much larger than about 250 mm needs a bigger bed than 256 mm. The PDF says so.
- Times are not estimated. Weights are.
- 3DFilamentProfiles cannot be searched from the page. Use the link, then paste what you find.
