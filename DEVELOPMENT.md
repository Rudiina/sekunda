# Notes for developers
**Tuning.** Tune only on the practice set (`SET=dev`). After a change to the engine draw new exam seeds (`base` in `bench/run.js`), run everything again and update `bench/results.json`, the harsh results, the history study, the numbers on the site, the README and the report. `test/claims.test.js` fails when a published number does not match a result file.

**Front page.** The 3D map tells the story by scrolling (`#story`, "the story" in `site/app.js`). Scrolling sets the time of one precomputed run of the real engine, so every number in the captions comes from it. Yellow is only the warning, red is only the destructive wave. The clock page uses a constant 3.5 km/s, the map uses the harsh simulator with uneven speeds, so far towns can differ by a second.

**Sound.** The score follows a fixed quarter-second grid that is planned 0.9 s ahead, so slow computers never shift the beat. Every phone that feels the ground is a note. The clock stops when the wave arrives.

**Restart.** Events are written to disk at once and restored with the same id, so nobody is alarmed twice (`test/restart.test.js`). This needs a disk that survives the restart. Render's free plan has none.

**Tried and not used.** Retraining the detector with phone noise and gaps made it worse on clean recordings.

**Wanted.** Real recordings from phones or low-cost sensors, for example OpenEEW or the MEMS network in central Italy.
