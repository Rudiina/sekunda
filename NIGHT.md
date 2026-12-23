# Work log
## Done, 23 December 2026
- Film (68 s), on the site.
- Engine: P and S together for far quakes, quiet notices that never sound a siren, confidence margin, steady location, many quakes at once (`engine/network.js`), server uses it.
- `bench/`: open exam with five methods. `study/history.js`: 16 past quakes. `report/make.mjs`: technical report.
- Site: film section, research page in three languages, new numbers.
- Second quake from 60 s after the first, load test, claims test (numbers on site and README must match the results), 150 devices per address.
- Study guide for Rudina (private Claude doc): https://claude.ai/artifact/Xg38WHH7sXhs7C83YJrEof
- Fuzz test, accessibility fixes. Phone quality test found a start-up bug (false reports from noisy phones), fixed in JS, Java and C. Trigger 4 -> 2.5. Retraining with noise and gaps was tried and was worse, not used.
- Exam with noisy phones (`NOISY=1`): 93% / 98%, slower by 0 to 4 s.
- Third read-through found and fixed: a drill hid a real quake; the web page stayed silent when a quiet notice became an alarm; IPv6 could dodge the device limit; report link dead on the live server. Second quake now from 40 s.
- New identity: station clock numbered in seconds, arrivals board, ticket (`site/index.html`, `site/home.js`). The old front page is `site/system.html`. Fonts Fira Sans, yellow #f6c60f, ink #15130d, enamel #fbf8ee, red #d9251a, blue #15398a. The dial must stay different from the Swiss railway clock (no round red paddle, no blank bars).
## Rules
Tune only on `SET=dev`. After an engine change draw new exam seeds (`base` in `bench/run.js`), then update: bench/results.json, harsh results, history, site numbers (index.html table, i18n r2 hn l2 l6), README, report.
## Next
1. The film still has the old look (orange, black). Recut it with the new clock, board and colours.
2. Android app: same colours and the station clock.
3. Phone recordings of real quakes, if an open set can be reached.
5. OpenEEW or the central Italy MEMS set (Data in Brief 2024) would give real low-cost sensor recordings. Not reachable from this workspace, Rudina could download it.
