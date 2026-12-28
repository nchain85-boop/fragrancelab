# Sensory Fragrance Lab (phase 1 prototype)
Three dials pour bergamot, fig leaf and oud into a ray-traced glass bottle; hold the nozzle to mist the view, wipe it to read hidden notes.
Concept by Tidewright. Brand, scents and blends are invented; nothing is for sale.
- `npm i && node build.mjs` writes one self-contained file, `index.html` (GitHub Pages serves it)
- `node --test tests/*.mjs` checks the blend arithmetic; `node tools/flow.mjs phone|wide|calm|flat` drives the page
- Address options: `?perf` frame rate, `?d=8-3-2` dial start, `?flat` no-3D version, `?calm` reduced motion, `?hold` stop the clock
- Fonts: Imbue and Hanken Grotesk, SIL Open Font License. No libraries: plain WebGL 2.
