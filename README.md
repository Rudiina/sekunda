# Sekunda

Earthquake early warning from phones and cheap sensors. Research prototype by Rudina Aliu (FINKI, Skopje), built with Claude. **Not an official warning service.**

**Live site and simulator: https://rudiina.github.io/sekunda/**

**Join with a phone: https://sekunda.onrender.com/join.html** (a free server, it can need a minute to wake up)

## The website
Every push to `main` runs the tests and then publishes the `public` folder to the live site (see `.github/workflows/pages.yml`). It is in English, Albanian and Macedonian. The simulator and the "Use my phone" detector work there. Joining the phone network needs the server below.

## Run the network
You need Node 20+ on a laptop with internet. Two terminals, both in this folder:
```
npm start
npx cloudflared tunnel --url http://localhost:8080
```
The second command prints a public address ending in `trycloudflare.com`. It changes every time and works only while both commands run.

| Page | What it is for |
|---|---|
| `/` | The website and simulator |
| `/join.html` | Bedside mode: a night clock that listens and gives a personal warning |
| `/live.html` | Table demo: several phones on one table, joined by QR code |
| `/ops.html#KEY` | Operator page: map, sensor health, drills, event history. `npm start` prints the link. Keep it private |

Devices, events and keys are saved in `data/`. Never publish that folder. **Save recording** on the table demo gives a CSV that `node test/check_recording.mjs file.csv` can read.

## The Android app
**[Download the test version](https://github.com/Rudiina/sekunda/releases/download/app/Sekunda-test.apk)** (Android 8.1 or newer). It listens with the screen off while the phone charges, and shows warnings over the lock screen. It asks for a city, never for your location. To update, uninstall the old version first.

Every change is built and tested on a virtual phone: a recorded earthquake is played into its motion sensor while the screen is off, then a drill must appear on the lock screen (`test/android-e2e.mjs`, screenshots in the `ci-screenshots` branch).

## Keep it online all the time
[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/Rudiina/sekunda)

`render.yaml` and `Dockerfile` hold the whole setup. Any host that runs Docker works. Settings: `SEKUNDA_ADMIN` (key for the operator page), `SEKUNDA_SECRET` (signs devices), `SEKUNDA_DATA` (folder to keep), `SEKUNDA_IP_HEADER` (only behind a proxy that sets it).

## Test it
```
npm test          # 9 tests, needs a C compiler
npm run harsh     # the harsh simulation, about 5 minutes
```

## What is inside
| Folder | What it does |
|---|---|
| `engine` | Phone detector, neural network, quake locator, physics, simulators (plain JavaScript) |
| `ml` | Training in PyTorch: `sh get_data.sh`, then `python3 train.py`. Results in `results.json` |
| `server` | Devices, reports, personal warnings, drills, health, CAP alert standard. No dependencies |
| `firmware` | C core and ESP32 sketch for a sensor with a relay |
| `android` | The Android app in plain Java, no libraries |
| `site`, `public` | Source of the site, and the finished build (`node site/build.mjs`) |
| `test` | Tests and their results as JSON |

## Results
**One device, real recordings it never saw**

| Test | Result |
|---|---|
| Earthquake recordings caught | 144 of 146 (98.6%), median 1.1 s after the first wave |
| Slow shaking, energy only below 10 / 6 / 4 / 2.5 Hz | 96% / 90% / 69% / 5% caught |
| False quakes from people moving | 0 in 31 minutes of real phone data |

**The network, harsh simulation** (`engine/harsh.js`): other wave speeds and depths than the locator, long faults, uneven ground, 8% of messages lost, regional outages, 30% of phones offline, false reports mixed in. 150 quakes per row, one person in 1,000 taking part. "Strong" means intensity 6 and up.

| Region | Magnitude | Detected | Median time | Strong shaking, warned before | 3 s or more |
|---|---|---|---|---|---|
| Balkans | 5 to 6.5 | 95% | 6.9 s | 54% | 8% |
| Balkans | 6.5 to 7.8 | 100% | 7.1 s | 91% | 82% |
| Utah | 5 to 6.5 | 97% | 6.4 s | 41% | 4% |
| Utah | 6.5 to 7.8 | 100% | 6.5 s | 84% | 60% |
| California | 5 to 6.5 | 69% | 9.8 s | 54% | 10% |
| California | 6.5 to 7.8 | 96% | 12.0 s | 92% | 81% |

| Attempt to fool it | False alerts |
|---|---|
| 7 days of random false reports from 1,301 phones | 0 |
| Crowds, thunder, explosions | 0 of 200 each |
| A notification that buzzes 15 to 45% of phones at once | 3 of 200 |
| 20% / 25% / 30% / 40% of local phones hacked | 7% / 20% / 72% / 100% succeed |

A ten-sensor pilot in Skopje, magnitude 6.1: detected 94% under the city (no warning in the city itself), 86% at 30 km (0.9 s), 48% at 60 km (4.4 s). Ten sensors protect their own buildings through the relay. Real warning time needs a wider network.

The first version of the network scored 40 to 92% in this simulation. The current one was rebuilt because of it.

## Known limits
- No real quake has been detected. The network was tested with simulated phones and sensors only.
- The harsh simulation is still a simulation, written by the same project. Real data will bring surprises.
- Earthquake recordings come from seismometers, scaled up, mostly small quakes. Truck-like rumble fools a single device about 3% of the time.
- The test station 109C is one station. A wider test needs the full STEAD dataset.
- One crust layer. The early P-wave is assumed to be 20% of the peak shaking. Both need local data.
- Check the shaking formula coefficients in `engine/physics.js` against the original papers before publishing research with them.
- The ESP32 board file has never run on hardware. Its detection core is tested, and the sketch compiles against stand-in libraries.
- The Android app was tested on a virtual phone (Android 14), not yet on real ones. Phone makers that close background apps may stop it. Unplugged, a sleeping phone can miss a warning. There is no iPhone app; iPhones use the browser page, which stops listening when it closes.
- The server is one process on one machine. A public service needs several, in different places.

## Why the United States
Public warning (ShakeAlert) runs in California, Oregon and Washington. Utah has none, with an almost 50% chance of a magnitude 6.75+ quake on the Wasatch Front in 50 years (University of Utah). The simulator includes a Salt Lake City M7 and Loma Prieta 1989. Those city warning times are simulated.

## Data and credits
STEAD (Mousavi et al. 2019), NCEDC waveforms via PhaseNet (Zhu & Beroza 2019), UCI HAR (Anguita et al. 2013), GeoNames, Natural Earth, three.js. Methods: Atkinson & Wald 2007, Worden et al. 2012. Related work: MyShake, Android Earthquake Alerts (Allen et al., Science 2025).
