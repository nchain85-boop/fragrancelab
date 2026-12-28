# Sensory Fragrance Lab 
Three dials pour bergamot, fig leaf and oud into a ray-traced glass bottle; hold the nozzle to mist the view, wipe it to read hidden notes.
Scroll and the bottle comes apart into cap, atomiser, label and raw materials; then a slider runs eight hours of wear from noon to candlelight.
Bottle a blend and it drops onto a velvet tray, with its formula beside it. The checkout is pretend: no payment, no personal details, nothing sent.

Concept by Tidewright. Brand, scents and blends are invented; nothing is for sale.
- `npm i && node build.mjs` writes one self-contained file, `index.html` (GitHub Pages serves it)
- `node --test tests/*.mjs` checks the blend and tray arithmetic; `node tools/flow.mjs phone|wide|calm|flat` drives the page
- Chinese: every line is in `src/zh.js`. After changing one, run `python tools/zhfonts.py FOLDER` so the cut-down fonts hold every character. `node tools/zh.mjs phone|wide` checks nothing is left in English.
- `node tools/walk.mjs shots/a 363 650` photographs every screen at one phone size.
- Address options: `?lang=zh` Chinese, `?perf` frame rate, `?d=8-3-2` dial start, `?flat` no-3D version, `?calm` reduced motion, `?hold` stop the clock
- Fonts: Imbue, Hanken Grotesk, Noto Serif SC and Noto Sans SC, SIL Open Font License. No libraries: plain WebGL 2.
- Raw materials are shaped and shaded in Blender: `cd blender`, run `python bake.py NAME /tmp/pl` for each of peel, cardamom, leaf, moss, cedar, amber (needs `pip install bpy numpy`), then `python pack.py`.
- The browser tests need `python3 -m http.server 8123` running in this folder.
