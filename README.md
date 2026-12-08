# ChemSandbox 2D â€” Interactive Atom & Reaction Simulator

**[Live Demo](https://kunsergio117.github.io/chemsandbox/)**

A 100% client-side, zero-server-cost 2D chemistry physics sandbox built with **HTML5 `<canvas>`**, **Vanilla JavaScript (ES Modules)**, and bundled JSON chemistry datasets. Designed to run smoothly in the browser without external physics engines or backend infrastructure.

---

## How It Was Built & Architecture

- **Real-Time 2D Physics & Molecular Geometry (`web/src/engine/PhysicsWorld.js`):**
  - Implements a spatial-hash grid for `O(n)` broad-phase collision detection across hundreds of particles.
  - Models temperature-controlled kinetic velocity (`0â€“3000 K`), Hooke's law bond springs, VSEPR-inspired angular repulsion, and toggleable gravity.
- **Rule-Driven Reaction Engine (`web/src/engine/ReactionEngine.js`):**
  - Evaluates 36 pairwise and decomposition chemical reactions with radical intermediates (`Â·OH`, `NH`, `CHâ‚‚O`), alongside free-play valence bonding for custom molecule experiments.
- **2D Visual Effects (`web/src/engine/VFXManager.js`):**
  - Renders exothermic energy bursts, endothermic frost pulls, bond-snap flashes, and floating reaction callouts directly on the canvas.
- **Interactive Lab & Persistence:**
  - Includes Spawn, Drag/Stir, Spark/Ignite, and Inspect tools, 8 lab presets, 6 guided Lab Challenges, and a persistent `localStorage` Discovery Encyclopedia.

---

## Tech Stack & Hosting

- **Frontend:** Vanilla JavaScript (ES Modules), HTML5 Canvas, CSS3, JSON chemistry datasets
- **Zero-Cost Deployment:**
  - **GitHub Pages:** `gh-pages` branch serves `web/` at [kunsergio117.github.io/chemsandbox](https://kunsergio117.github.io/chemsandbox/).
  - **Cloudflare Workers Static Assets / Pages:** Preconfigured via `wrangler.jsonc` (`"assets": { "directory": "./web" }`) for `npx wrangler deploy`.

---

## Local Preview

```bash
python -m http.server 8080 --directory web
```