# DriveSG

Learn to drive on real Singapore roads. DriveSG is a browser game with a low-poly, PS2-style look.
It starts with **Sengkang** and the **Class 3A (automatic)** licence.

It runs in any modern browser on a laptop or phone. You don't install anything.

## What's in this first version

- **A real Sengkang map.** Roads, lane counts, one-way streets, speed limits, buildings, parks and
  traffic lights come from OpenStreetMap. If that map can't load, a practice town loads instead.
- **Car physics like a real automatic.** It has tyre grip and slip, an engine and a 6-speed automatic gearbox,
  and it creeps forward in D, just like a real auto car. To leave P, you must hold the brake.
  The car is right-hand drive, so the driver's-seat camera sits on the right.
- **Computer traffic.** Other cars keep left, stay in lane, keep a safe gap, slow for turns,
  stop at red lights, give way when joining bigger roads, and signal before they turn.
- **Traffic lights** cycle green, amber and red, with stop lines and give-way markings on the road.
- **Driving checks**, like a tester would make: speeding, running a red light, collisions, driving the
  wrong way, not keeping left, and turning without signalling. Indicators cancel themselves after a turn.
- **Road sign lessons** (signs redrawn from scratch) and a **theory quiz**.
- **Controls** for keyboard, touchscreen (steering wheel, pedals, gear buttons) and game controller.

## Controls

| Action | Keyboard |
| --- | --- |
| Gas / brake | `W` / `S` or arrow keys (hold `Shift` to press gently) |
| Steer | `A` / `D` or arrow keys |
| Gears P R N D | `1` `2` `3` `4` (hold the brake) |
| Indicators | `Q` left, `E` right, `F` hazard lights |
| Handbrake | `Space` |
| Camera | `C` |
| Pause | `Esc` |

On a phone, drag the wheel on the left. The pedals are on the right: press higher on a pedal to press harder.

## Running it on your computer

You need [Node.js](https://nodejs.org) (the LTS version). Then, in a terminal inside this folder:

```bash
npm install      # once, downloads the libraries
npm run dev      # starts the game; open the link it prints
```

`npm run dev` also prints a "Network" link. Open it on your phone, on the same Wi-Fi, to play there.

## Publishing it as a link (GitHub Pages)

1. On GitHub, open **Settings → Pages**. Under "Source", choose **GitHub Actions**.
2. Merge changes into `main`. The **Publish game** workflow builds the game and puts it online at
   `https://<your-username>.github.io/drivesg/`.
3. On your phone, open that link and choose **Add to Home Screen**. It then opens like an app.

## Map data

`public/data/sengkang.json` is made by `scripts/fetch-osm.mjs`, which downloads the area from
OpenStreetMap. The **Update map data** workflow runs this for you, either when the script changes or when you
start it from the Actions tab. To add another town later, add its bounding box to `AREAS` in
`src/map/osm.js`.

Map data © OpenStreetMap contributors, available under the Open Database Licence (ODbL).

## How the code is organised

| Folder | What it does |
| --- | --- |
| `src/map` | Loads OpenStreetMap data and has the practice-town fallback |
| `src/world` | Road network, traffic lights, and building the 3D town |
| `src/car` | Car physics and the low-poly car models |
| `src/traffic` | Computer-driven cars |
| `src/rules.js` | Driving checks and fault scoring |
| `src/lessons` | Road signs and the theory quiz |
| `src/input.js` | Keyboard, touch and gamepad controls |

DriveSG is a practice tool. It doesn't replace lessons with a certified instructor or the official handbook.
