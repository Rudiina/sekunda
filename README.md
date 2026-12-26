# Sekunda

[![The 1963 Skopje earthquake on the Sekunda map, with rings that count the seconds](site/share.jpg)](https://rudiina.github.io/sekunda/)

Earthquake early warning from phones and cheap sensors. Research prototype by Rudina Aliu (FINKI, Skopje), built with Claude. **Not an official warning service.**

**Live: https://rudiina.github.io/sekunda/** · [1963 clock](https://rudiina.github.io/sekunda/clock.html) · [Research](https://rudiina.github.io/sekunda/research.html) · [Technical report (PDF)](https://rudiina.github.io/sekunda/Sekunda-report.pdf) · [Film](https://rudiina.github.io/sekunda/#film)

**Join with a phone: https://sekunda.onrender.com/join.html** (a free server, it can need a minute to wake up)

## One old phone in every school
**[Find your school](https://rudiina.github.io/sekunda/schools.html).** 198 real schools of the Skopje region with 81,903 pupils ([open data](https://doi.org/10.17632/gjjy722fnt.4) by Jusufi, Apostolska, Kitanovski and Zdravevski, IZIIS and FINKI), 400 simulated earthquakes of magnitude 5.8 to 7.2 within 120 km. Only pupils who would feel strong shaking count.

| Network | Warned before the strong wave | With 3 seconds or more |
|---|---|---|
| 10 sensors in the city | 54% | 15% |
| 50 schools, one phone each | 84% | 44% |
| 50 schools on a bad day, a third of the phones offline | 78% | 37% |

**The school bell.** Bells and breaks shake phones in many schools at once. The normal engine raised a false alarm in 379 of 1,800 simulated bells. With two extra checks it raised none, and found the same share of earthquakes: every phone keeps a diary of the times when its school usually shakes, and an earthquake has to come out of silence (`FIXED` in `engine/associator.js`). A new phone only listens for 7 days. The rules follow the device: whoever joins by typing a school name, on the web or in the Android app, gets them, and all other phones work as before. The phone also carries a signed copy of its diary and start date, renewed every half hour. A server that forgets everything, as Render's free plan does, gets it back when the phone joins again, so at most half an hour of learning is lost. `SEKUNDA_SECRET` has to stay the same. Study: `study/schools`.

**The classroom** ([open it](https://rudiina.github.io/sekunda/room.html)). You are in class, the old phone on the wall lights up, and you have to get under the desk. Then the same earthquake without the phone. The countdown is the middle result of 200 simulated earthquakes (`study/schools/room.mjs`). Everything in the room, its light and its sound is made in code, without a single picture or model file.

No school takes part yet. If the earthquake starts right under the city, as in 1963, almost nobody gets 3 seconds. We also tried to find the ten best places for sensors. That was no better than ten in the city, so it is not used.

Related work: [phones on walls in Costa Rica](https://agupubs.onlinelibrary.wiley.com/doi/10.1029/2021AV000407), [sensors in Taiwanese schools](https://encyclopedia.pub/entry/16324), [Firstwave](https://github.com/richyrach/firstwave), another open phone warning project from 2026.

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
npm test          # 34 tests, needs a C compiler
npm run bench     # the exam for all methods, about 10 minutes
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
| `bench`, `study`, `report` | The open exam, the replay of past quakes, the technical report |
| `test` | Tests and their results as JSON |

## Results
**One device, real recordings it never saw**

| Test | Result |
|---|---|
| Earthquake recordings caught | 144 of 146 (98.6%), median 1.1 s after the first wave |
| Slow shaking, energy only below 10 / 6 / 4 / 2.5 Hz | 96% / 90% / 69% / 5% caught |
| False quakes from people moving | 0 in 31 minutes of real phone data |
| A resting phone that somebody starts to move | 228 times, noticed 228 times, called an earthquake 0 times |

**Real browser engines** (`node test/browser-phone.mjs`, on every change): Safari's and Chrome's engines play a phone on a table. It joins, is picked up, lies still, feels a recorded earthquake, loses its sensor, is opened again and meets a server that forgot it. Every page is opened in three languages on two phone sizes. A browser engine is still not a real phone in a hand.

**Four real phones on one table** (26 December 2026, `/live.html` on the free Render server): banged twice, two alerts. In the bang that was measured, all four phones felt it within 0.1 s of each other and the alert went out 0.8 s after the shake began. Every phone also said that the bang did not look like an earthquake, which is right. This is the table rule, not the earthquake rule. We did not test yet whether lifting one phone, walking past or slamming a door stays silent.

**Phones as bad as real ones** (`node test/phones.mjs`): the same 146 recordings with the noise, slow sampling and gaps that MyShake measured on 81,000 phones ([arXiv 2407.03570](https://arxiv.org/pdf/2407.03570)). No false reports before the quake in any row.

| Phone | Caught |
|---|---|
| clean recording | 99% |
| very good phone, 0.0005 g | 97% |
| good phone, 0.001 g | 97% |
| normal phone, 0.002 g | 94% |
| noisy phone, 0.005 g | 82% |
| bad phone, 0.01 g | 60% |
| slow phone, 25 Hz, 0.002 g | 86% |
| gaps, 10 per minute | 89% |

**The exam** (`bench/`): 1,000 simulated earthquakes in five regions, then 200 attempts per trick. Practice set and exam set are separate. The published ideas are our own short versions of the papers, not the real products.

| Method | Found M 5 to 6.5 | Found M 6.5 to 7.8 | Median time | Fooled by thunder | Fooled by a mass notification | Fooled by 20% hacked phones |
|---|---|---|---|---|---|---|
| **Sekunda** | 93% | 99% | 8.6 s | 0% | 0% | 1% |
| MyShake idea (cells) | 78% | 95% | 10.4 s | 65% | 24% | 0% |
| Earthquake Network idea (rate test) | 96% | 100% | 7.4 s | 100% | 100% | 100% |
| Ten reports in ten seconds | 94% | 100% | 8.5 s | 99% | 100% | 100% |
| PLUM idea (two devices, made for stations) | 41% | 42% | 7.2 s | 0% | 100% | 100% |

With real-world noise in every phone (`NOISY=1`), Sekunda still found 93% and 98%, up to about 4 seconds later.

Test your own method: `METHOD=./mine.js node bench/run.js`. Practise with `SET=dev`, then sit the exam once. The interface is described in `bench/methods.js`.

**The harsh simulation** (`engine/harsh.js`): other wave speeds and depths than the locator, long faults, uneven ground, 8% of messages lost, regional outages, 30% of phones offline, false reports mixed in. 150 quakes per row, one person in 1,000 taking part. "Strong" means intensity 6 and up.

| Region | Magnitude | Detected | Median time | Strong shaking, warned before | 3 s or more |
|---|---|---|---|---|---|
| Balkans | 5 to 6.5 | 100% | 7.1 s | 53% | 8% |
| Balkans | 6.5 to 7.8 | 100% | 7.3 s | 91% | 82% |
| Utah | 5 to 6.5 | 100% | 6.5 s | 40% | 5% |
| Utah | 6.5 to 7.8 | 100% | 6.6 s | 83% | 58% |
| California | 5 to 6.5 | 92% | 11.9 s | 54% | 9% |
| California | 6.5 to 7.8 | 98% | 12.4 s | 90% | 79% |

| Attempt to fool it | False alerts |
|---|---|
| 7 days of random false reports from 1,301 phones | 0 |
| Crowds, thunder, explosions, mass notifications | 0 of 200 each |
| 20% / 25% / 30% / 40% of local phones hacked | 2% / 0% / 45% / 100% succeed (60 tries each) |

**Two quakes at once** (`engine/network.js`): 60,000 phones across Europe and Türkiye, Skopje and İzmit 12 seconds apart, both found in 10 of 10 runs, about 0.17 ms per report.

**Load** (`node test/load.mjs 12000`): one server process, 12,000 simulated phones over real HTTP on the same computer. The first was warned 3.2 s after the quake began, the last 4.6 s. The free Render server is much weaker than this.

**Sixteen real Balkan quakes since 1958 on today's cities** (`study/`): 8.5 million people at intensity 5 or more, 79% warned before the strong shaking, 61% with 3 seconds or more. Simulated.

A ten-sensor pilot in Skopje, magnitude 6.1: detected 94% under the city (no warning in the city itself), 86% at 30 km (0.9 s), 49% at 60 km (4.3 s).

## Known limits
- No real quake has been detected. Four real phones passed the table demo, but the earthquake network was tested with simulated phones and sensors only.
- The harsh simulation is still a simulation, written by the same project. Real data will bring surprises.
- Earthquake recordings come from seismometers, scaled up, mostly small quakes. Truck-like rumble fools a single device about 3% of the time.
- The test station 109C is one station. A wider test needs the full STEAD dataset.
- One crust layer. The early P-wave is assumed to be 20% of the peak shaking. Both need local data.
- Check the shaking formula coefficients in `engine/physics.js` against the original papers before publishing research with them.
- The ESP32 board file has never run on hardware. Its detection core is tested, and the sketch compiles against stand-in libraries.
- The Android app was tested on a virtual phone (Android 14), not yet on real ones. Phone makers that close background apps may stop it. Unplugged, a sleeping phone can miss a warning. There is no iPhone app; iPhones use the browser page, which stops listening when it closes.
- One internet address may add 150 devices a day, so a school works. It also means a determined attacker can flood a very small network with fake phones.
- A second quake in the same place is separated only from about 40 seconds after the first: found in 39 of 40 simulated runs at 45 seconds, 36 of 40 and about 6 seconds later at 30 seconds. After 80 simulated quakes of magnitude 7 to 7.8 there was no false second alarm.
- The server is one process on one machine. A public service needs several, in different places.

## Why the United States
Public warning (ShakeAlert) runs in California, Oregon and Washington. Utah has none, with an almost 50% chance of a magnitude 6.75+ quake on the Wasatch Front in 50 years (University of Utah). The simulator includes a Salt Lake City M7 and Loma Prieta 1989. Those city warning times are simulated.

## Data and credits
STEAD (Mousavi et al. 2019), NCEDC waveforms via PhaseNet (Zhu & Beroza 2019), UCI HAR (Anguita et al. 2013), GeoNames, Natural Earth, three.js. Methods: Atkinson & Wald 2007, Worden et al. 2012. Related work: MyShake, Android Earthquake Alerts (Allen et al., Science 2025).
