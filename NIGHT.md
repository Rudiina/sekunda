# Work log
## Done, 23 December 2026
- Film (60 s), on the site.
- Engine: P and S together for far quakes, quiet notices that never sound a siren, confidence margin, steady location, many quakes at once (`engine/network.js`), server uses it.
- `bench/`: open exam with five methods. `study/history.js`: 16 past quakes. `report/make.mjs`: technical report.
- Site: film section, research page in three languages, new numbers.
- Second quake from 60 s after the first, load test, claims test (numbers on site and README must match the results), 150 devices per address.
- Study guide for Rudina (private Claude doc): https://claude.ai/artifact/Xg38WHH7sXhs7C83YJrEof
- Fuzz test, accessibility fixes. Phone quality test found a start-up bug (false reports from noisy phones), fixed in JS, Java and C. Trigger 4 -> 2.5. Retraining with noise and gaps was tried and was worse, not used.
- Exam with noisy phones (`NOISY=1`): 93% / 98%, slower by 0 to 4 s.
- Third read-through found and fixed: a drill hid a real quake; the web page stayed silent when a quiet notice became an alarm; IPv6 could dodge the device limit; report link dead on the live server. Second quake now from 40 s.
- Rudina rejected the yellow clock front page (23 Dec). The 3D map is the front page and stays. The clock is a side page, `site/clock.html`. Do not replace the front page or restyle the whole site without showing her first.
## Rules
Tune only on `SET=dev`. After an engine change draw new exam seeds (`base` in `bench/run.js`), then update: bench/results.json, harsh results, history, site numbers (index.html table, i18n r2 hn l2 l6), README, report.
## Next
3. Phone recordings of real quakes, if an open set can be reached.
5. OpenEEW or the central Italy MEMS set (Data in Brief 2024) would give real low-cost sensor recordings. Not reachable from this workspace, Rudina could download it.

## Front page (23 Dec)
The 3D map tells the story by scrolling (`#story`, code "the story" in `site/app.js`). Scrolling sets the time of one precomputed run of the real engine, so every number in the captions comes from the engine. Yellow is only the warning, red is only the destructive wave. The clock page uses a constant 3.5 km/s, the map uses the harsh simulator with uneven speeds, so far towns can differ by a second.

## Review of 23 Dec, 10:50
- Restart in the middle of a quake: the server forgot it. Now events are written at once and restored, same id, so nobody is alarmed twice (`test/restart.test.js`). This needs a disk that survives the restart: Render's free plan has none, there a restart still loses devices and events, and phones register again by themselves.
- Slow phone (4x slower processor, 1.6 Mbit/s, `/tmp/slow.py`): headline after 0.5 s, was 16 s. The map itself is ready after about 14 s without compression.
- Operator page checked with 14 devices and a drill, desktop and phone width.
