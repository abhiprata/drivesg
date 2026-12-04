# DriveSG

Learn to drive on real Singapore roads. DriveSG is a browser game. With a Google key it shows the real 3D Sengkang;
without one it draws its own version of the town from map data.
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
| Camera (8 views: chase, far, driver, bonnet, bumper, side, top, orbit) | `C`, or drag the screen to look around |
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

## Real 3D city (optional Google key)

DriveSG can show Google's photorealistic 3D Sengkang behind its own roads, signs, lights and traffic.
This needs **your own** Google Maps Platform key, and Google bills your account for use above the free monthly allowance.

1. Go to <https://console.cloud.google.com/>, create a project and turn on billing.
2. Open **APIs & Services → Library**, find **Map Tiles API** and click **Enable**.
3. Open **APIs & Services → Credentials → Create credentials → API key**.
4. Click the new key. Under **Application restrictions**, choose **Websites** and add
   `https://abhiprata.github.io/*` and `http://localhost:5173/*`. Under **API restrictions**, choose **Map Tiles API**.
5. Use the key in one of two ways:
   - **Just for you:** in the game, open **Settings**, paste it into **Google Maps API key**.
   - **For everyone who opens the link:** on GitHub, open **Settings → Secrets and variables → Actions → New repository secret**,
     name it `GOOGLE_MAPS_KEY` and paste the key. The next publish uses it.

Never paste the key into a file in this repo. If the key fails, the game switches back to its own buildings.
Google tiles are streamed, not stored, so this mode needs internet.

## Font

The UI is set up for **Realtime Rounded**, a paid font. After buying a web licence, put
`realtime-rounded-regular.woff2` and `realtime-rounded-bold.woff2` in `public/fonts/`. Until then it uses Nunito.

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
