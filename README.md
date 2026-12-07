# ChemSandbox 2D — Interactive Atom & Reaction Simulator

A 100% client-side, zero-server-cost 2D chemistry physics sandbox built with HTML5 `<canvas>`, ES Modules, and bundled JSON chemistry datasets.

## Features
- **Real-Time 2D Physics & Molecular Geometry** (`web/src/engine/PhysicsWorld.js`): Spatial-hash O(n) collision detection, temperature-controlled kinetic speed (0–3000 K), Hooke's law bond springs, VSEPR-like angular repulsion, and optional gravity.
- **Reaction Engine** (`web/src/engine/ReactionEngine.js`): 36 pairwise/decomposition reactions with radical intermediates (·OH, NH, CH₂O), plus free-play valence bonding for custom molecule experiments.
- **2D VFX System** (`web/src/engine/VFXManager.js`): Exothermic bursts, endothermic frost pulls, bond-snap flashes, and floating reaction callouts.
- **Interactive Tools & Discovery**: Spawn, Drag/Stir, Spark/Ignite, Inspect, 8 lab presets, 6 Lab Challenges, and a persistent `localStorage` Discovery Encyclopedia.

## Hosting ($0 Static Deployment)
- **GitHub Pages**: `gh-pages` branch serves `web/`.
- **Cloudflare Workers Static Assets / Pages**: `wrangler.jsonc` is preconfigured with `"assets": { "directory": "./web" }` for instant `npx wrangler deploy`.

## Local Preview
```bash
python -m http.server 8080 --directory web
```
