import { PhysicsWorld } from "./engine/PhysicsWorld.js";
import { ReactionEngine } from "./engine/ReactionEngine.js";
import { VFXManager } from "./engine/VFXManager.js";

const STARTER_MOLECULES = ["H2", "O2", "N2", "Cl2", "H2O", "H2O2", "CH4", "CO2", "HCl", "NaOH", "NH3", "C2H2"];
const STORAGE_KEY = "chemsandbox2d_progress_v1";

const LAB_CHALLENGES = [
  { id: "water", label: "Synthesize Water (H₂O)", check: (mols) => mols.has("H2O") },
  { id: "methane", label: "Combust Methane (→ CO₂)", check: (mols, rxns) => rxns.has("formaldehyde-combustion") || (mols.has("CO2") && rxns.has("methane-partial-combustion")) },
  { id: "ammonia", label: "Synthesize Ammonia (NH₃)", check: (mols) => mols.has("NH3") },
  { id: "salt", label: "Form Ionic Salt (NaCl)", check: (mols) => mols.has("NaCl") },
  { id: "neutralize", label: "Neutralize Acid (HCl + NaOH)", check: (_mols, rxns) => rxns.has("acid-base-neutralization") },
  { id: "sulfuric", label: "Brew Sulfuric Acid (H₂SO₄)", check: (mols) => mols.has("H2SO4") }
];

const state = {
  elements: [],
  moleculesData: [],
  reactionsData: [],
  world: null,
  vfx: new VFXManager(),
  engine: null,
  paused: false,
  tool: "spawn", // 'spawn' | 'drag' | 'spark' | 'inspect'
  spawnKind: "molecule", // 'molecule' | 'atom'
  spawnValue: "H2",
  inspectedMoleculeId: null,
  reactionCount: 0,
  recentReactions: [],
  discoveredMolecules: new Set(),
  discoveredReactions: new Set(),
  completedChallenges: new Set(),
  pointer: { down: false, x: 0, y: 0, lastX: 0, lastY: 0, dragAtom: null }
};

function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function isMobile() {
  return window.innerWidth <= 900;
}

function loadProgress() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    (parsed.molecules || []).forEach((m) => state.discoveredMolecules.add(m));
    (parsed.reactions || []).forEach((r) => state.discoveredReactions.add(r));
    (parsed.challenges || []).forEach((c) => state.completedChallenges.add(c));
  } catch {
    // Ignore storage errors
  }
}

function saveProgress() {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        molecules: [...state.discoveredMolecules],
        reactions: [...state.discoveredReactions],
        challenges: [...state.completedChallenges]
      })
    );
  } catch {
    // Ignore storage errors
  }
}

function showToast(text) {
  const el = document.getElementById("challenge-toast");
  el.textContent = text;
  el.classList.remove("hidden");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => el.classList.add("hidden"), 3200);
}

function updateDiscoveryUI() {
  const totalCurated = state.moleculesData.length;
  const knownCurated = state.moleculesData.filter((m) => state.discoveredMolecules.has(m.formula)).length;
  document.getElementById("discovery-count").textContent = `${knownCurated} / ${totalCurated}`;

  for (const ch of LAB_CHALLENGES) {
    if (!state.completedChallenges.has(ch.id) && ch.check(state.discoveredMolecules, state.discoveredReactions)) {
      state.completedChallenges.add(ch.id);
      saveProgress();
      showToast(`Challenge Complete: ${ch.label}`);
    }
  }

  document.getElementById("challenge-progress").textContent = `${state.completedChallenges.size} / ${LAB_CHALLENGES.length}`;
  document.getElementById("challenge-list").innerHTML = LAB_CHALLENGES.map((ch) => {
    const done = state.completedChallenges.has(ch.id);
    return `<div class="challenge-item ${done ? "done" : ""}"><span>${done ? "✓" : "○"} ${esc(ch.label)}</span></div>`;
  }).join("");
}

function recordDiscovery(formula) {
  if (!state.discoveredMolecules.has(formula)) {
    state.discoveredMolecules.add(formula);
    saveProgress();
    updateDiscoveryUI();
  }
}

function recordReaction(rxn) {
  state.reactionCount++;
  state.discoveredReactions.add(rxn.id);
  rxn.products.forEach((p) => state.discoveredMolecules.add(p));
  saveProgress();

  state.recentReactions.unshift({
    equation: rxn.equation,
    name: rxn.name,
    type: rxn.type
  });
  if (state.recentReactions.length > 8) state.recentReactions.pop();

  const feedEl = document.getElementById("reaction-feed");
  feedEl.innerHTML = state.recentReactions
    .map(
      (r) =>
        `<div class="rxn-item ${r.type === "endothermic" ? "endo" : ""}"><strong>${esc(r.equation)}</strong><div class="muted">${esc(r.name)}</div></div>`
    )
    .join("");

  updateDiscoveryUI();
}

function setTemperature(tempK) {
  state.world.temperatureK = tempK;
  const slider = document.getElementById("temp-slider");
  slider.value = String(tempK);
  const c = Math.round(tempK - 273.15);
  document.getElementById("temp-readout").textContent = `${tempK} K (${c}°C)`;
}

function loadPreset(name) {
  state.world.clear();
  state.vfx.clear();
  state.inspectedMoleculeId = null;

  const w = state.world.width;
  const h = state.world.height;
  const rx = () => 60 + Math.random() * Math.max(80, w - 120);
  const ry = () => 60 + Math.random() * Math.max(80, h - 120);

  if (name === "combustion") {
    setTemperature(850);
    for (let i = 0; i < 6; i++) state.world.spawnMolecule("CH4", rx(), ry());
    for (let i = 0; i < 12; i++) state.world.spawnMolecule("O2", rx(), ry());
  } else if (name === "hydrogen") {
    setTemperature(725);
    for (let i = 0; i < 10; i++) state.world.spawnMolecule("H2", rx(), ry());
    for (let i = 0; i < 6; i++) state.world.spawnMolecule("O2", rx(), ry());
  } else if (name === "alkali") {
    setTemperature(325);
    for (let i = 0; i < 6; i++) state.world.spawnAtom("Na", rx(), ry());
    for (let i = 0; i < 10; i++) state.world.spawnMolecule("H2O", rx(), ry());
  } else if (name === "neutralize") {
    setTemperature(300);
    for (let i = 0; i < 8; i++) state.world.spawnMolecule("HCl", rx(), ry());
    for (let i = 0; i < 8; i++) state.world.spawnMolecule("NaOH", rx(), ry());
  } else if (name === "haber") {
    setTemperature(800);
    for (let i = 0; i < 7; i++) state.world.spawnMolecule("N2", rx(), ry());
    for (let i = 0; i < 16; i++) state.world.spawnMolecule("H2", rx(), ry());
  } else if (name === "sulfuric") {
    setTemperature(600);
    for (let i = 0; i < 6; i++) state.world.spawnAtom("S", rx(), ry());
    for (let i = 0; i < 8; i++) state.world.spawnMolecule("O2", rx(), ry());
    for (let i = 0; i < 6; i++) state.world.spawnMolecule("H2O2", rx(), ry());
  } else if (name === "salt") {
    setTemperature(350);
    for (let i = 0; i < 10; i++) state.world.spawnAtom("Na", rx(), ry());
    for (let i = 0; i < 6; i++) state.world.spawnMolecule("Cl2", rx(), ry());
  } else {
    setTemperature(300);
  }

  for (const mol of state.world.molecules.values()) {
    recordDiscovery(mol.formula);
  }
  renderInspector(null);
}

function renderPalettes() {
  const molEl = document.getElementById("molecule-palette");
  molEl.innerHTML = STARTER_MOLECULES.map((f) => {
    const def = state.world.moleculeMap.get(f);
    if (!def) return "";
    const active = state.spawnKind === "molecule" && state.spawnValue === f ? "active" : "";
    return `
      <button type="button" class="spawn-mol-btn ${active}" data-mol="${esc(f)}">
        <strong>${esc(def.display)}</strong>
        <span>${esc(def.name)}</span>
      </button>
    `;
  }).join("");

  molEl.querySelectorAll(".spawn-mol-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.spawnKind = "molecule";
      state.spawnValue = btn.dataset.mol;
      setTool("spawn");
      renderPalettes();
      if (isMobile()) closePalette();
    });
  });

  const atomEl = document.getElementById("atom-palette");
  atomEl.innerHTML = state.elements
    .map((el) => {
      const active = state.spawnKind === "atom" && state.spawnValue === el.symbol ? "active" : "";
      return `
        <button type="button" class="spawn-atom-btn ${active}" data-atom="${esc(el.symbol)}">
          <span class="atom-dot" style="background:${esc(el.color)}"></span>
          <strong>${esc(el.symbol)}</strong>
          <span>Z=${el.atomicNumber} · v${el.valence}</span>
        </button>
      `;
    })
    .join("");

  atomEl.querySelectorAll(".spawn-atom-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.spawnKind = "atom";
      state.spawnValue = btn.dataset.atom;
      setTool("spawn");
      renderPalettes();
      if (isMobile()) closePalette();
    });
  });
}

function setTool(tool) {
  state.tool = tool;
  document.querySelectorAll(".tool-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.tool === tool);
  });
}

function renderInspector(mol) {
  const card = document.getElementById("inspector-card");
  if (!mol) {
    card.innerHTML = `<p class="muted">Tap any atom or molecule with <strong>Inspect</strong> (or click one directly) to view its formula, bond types, geometry, and next reactions.</p>`;
    return;
  }

  const def = state.world.moleculeMap.get(mol.formula);
  const elDef = mol.atoms.length === 1 ? state.world.elementMap.get(mol.atoms[0].symbol) : null;

  const title = def ? `${def.name} (${def.display})` : elDef ? `${elDef.name} Atom (${elDef.symbol})` : `${mol.formula} Cluster`;
  const geometry = def ? def.geometry : elDef ? `Single Atom (Valence ${elDef.valence})` : `${mol.atoms.length}-Atom Free-Play Molecule`;
  const bondSummary = def
    ? def.bondSummary
    : mol.bonds.length
      ? `${mol.bonds.length} bond(s) (${mol.bonds.some((b) => b.kind === "ionic") ? "includes ionic" : "covalent"})`
      : "Unbonded";
  const uses = def ? def.uses : elDef ? `Atomic number ${elDef.atomicNumber}, mass ${elDef.mass} u.` : "Custom synthesized compound formed via free-play valence bonding!";
  const hints = def?.nextHints || [];

  const hintsHtml = hints.length
    ? `<div class="group-label" style="margin-top:4px;">What It Can Produce Next</div>` +
      hints.map((h) => `<div class="hint-btn">${esc(h)}</div>`).join("")
    : "";

  card.innerHTML = `
    <div class="tag-row">
      <span class="pill">${esc(mol.formula)}</span>
      <span class="pill">${esc(geometry)}</span>
    </div>
    <h3>${esc(title)}</h3>
    <p class="muted"><strong>Bonds:</strong> ${esc(bondSummary)}</p>
    <p class="muted">${esc(uses)}</p>
    ${hintsHtml}
  `;

  if (isMobile()) {
    setSheetState("half");
  }
}

function openEncyclopedia() {
  const body = document.getElementById("encyclopedia-body");
  const molCards = state.moleculesData
    .map((m) => {
      const unlocked = state.discoveredMolecules.has(m.formula);
      return `
        <div class="ency-card ${unlocked ? "" : "locked"}">
          <strong>${unlocked ? esc(m.display) : "???"}</strong>
          <div style="font-weight:600;margin-top:2px;">${unlocked ? esc(m.name) : "Undiscovered"}</div>
          <div class="muted" style="margin-top:3px;">${unlocked ? esc(m.uses) : "Experiment in the chamber to synthesize."}</div>
        </div>
      `;
    })
    .join("");

  const rxnCards = state.reactionsData
    .map((r) => {
      const unlocked = state.discoveredReactions.has(r.id);
      return `
        <div class="ency-card ${unlocked ? "" : "locked"}">
          <strong>${unlocked ? esc(r.equation) : "??? + ??? → ???"}</strong>
          <div style="font-weight:600;margin-top:2px;">${unlocked ? esc(r.name) : "Locked Reaction"}</div>
          <div class="muted" style="margin-top:3px;">Min ${r.minTempK} K &bull; ${esc(r.type)}</div>
        </div>
      `;
    })
    .join("");

  body.innerHTML = `
    <div>
      <div class="group-label">Molecules (${state.discoveredMolecules.size} discovered)</div>
      <div class="ency-grid">${molCards}</div>
    </div>
    <div>
      <div class="group-label">Reactions (${state.discoveredReactions.size} / ${state.reactionsData.length} discovered)</div>
      <div class="ency-grid">${rxnCards}</div>
    </div>
  `;
  document.getElementById("encyclopedia-modal").classList.remove("hidden");
}

function openPalette() {
  document.getElementById("palette-panel").classList.remove("hidden");
  document.getElementById("btn-open-palette").classList.add("hidden");
  if (isMobile()) {
    document.getElementById("sidebar-backdrop").classList.remove("hidden");
    setSheetState("peek");
  }
}

function closePalette() {
  document.getElementById("palette-panel").classList.add("hidden");
  document.getElementById("sidebar-backdrop").classList.add("hidden");
  document.getElementById("btn-open-palette").classList.remove("hidden");
}

function setSheetState(mode) {
  const panel = document.getElementById("inspector-panel");
  const toggleBtn = document.getElementById("btn-sheet-toggle");
  panel.style.height = "";
  panel.classList.remove("sheet-peek", "sheet-half", "sheet-full");
  panel.classList.add(`sheet-${mode}`);
  if (toggleBtn) {
    toggleBtn.innerHTML = mode === "peek" ? "&#9652;" : "&#9662;";
  }
}

function findAtomAt(x, y) {
  let best = null;
  let bestDist = Infinity;
  for (const a of state.world.atoms) {
    const d = Math.hypot(a.x - x, a.y - y);
    if (d <= a.radius + 14 && d < bestDist) {
      best = a;
      bestDist = d;
    }
  }
  return best;
}

function renderCanvas(canvas, ctx) {
  const dpr = window.devicePixelRatio || 1;
  const w = state.world.width;
  const h = state.world.height;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }

  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, w, h);

  // Subtle thermal background tint
  const tempRatio = Math.min(1, Math.max(0, (state.world.temperatureK - 300) / 2200));
  if (tempRatio > 0.05) {
    ctx.fillStyle = `rgba(249, 115, 22, ${tempRatio * 0.12})`;
    ctx.fillRect(0, 0, w, h);
  } else if (state.world.temperatureK < 150) {
    ctx.fillStyle = `rgba(56, 189, 248, 0.08)`;
    ctx.fillRect(0, 0, w, h);
  }

  // Lab background grid
  ctx.strokeStyle = "rgba(148, 163, 184, 0.06)";
  ctx.lineWidth = 1;
  const step = 40;
  ctx.beginPath();
  for (let gx = step; gx < w; gx += step) {
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, h);
  }
  for (let gy = step; gy < h; gy += step) {
    ctx.moveTo(0, gy);
    ctx.lineTo(w, gy);
  }
  ctx.stroke();

  const atomById = new Map(state.world.atoms.map((a) => [a.id, a]));

  // Draw chemical bonds
  for (const b of state.world.bonds) {
    const a = atomById.get(b.aId);
    const c = atomById.get(b.bId);
    if (!a || !c) continue;

    const dx = c.x - a.x;
    const dy = c.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const isInspected = a.moleculeId === state.inspectedMoleculeId;

    ctx.save();
    if (b.kind === "ionic") {
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = isInspected ? "#FDE047" : "rgba(250, 204, 21, 0.72)";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(c.x, c.y);
      ctx.stroke();
    } else {
      ctx.strokeStyle = isInspected ? "#38BDF8" : "rgba(226, 232, 240, 0.75)";
      ctx.lineWidth = b.order === 1 ? 2.8 : 2;
      const offsets = b.order === 1 ? [0] : b.order === 2 ? [-3.2, 3.2] : [-4.5, 0, 4.5];
      for (const off of offsets) {
        ctx.beginPath();
        ctx.moveTo(a.x + nx * off, a.y + ny * off);
        ctx.lineTo(c.x + nx * off, c.y + ny * off);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // Draw atoms
  for (const a of state.world.atoms) {
    const isSelected = a.moleculeId === state.inspectedMoleculeId;

    // Thermal / inspected glow
    if (isSelected || a.localTempBoost > 250) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(a.x, a.y, a.radius + 6, 0, Math.PI * 2);
      ctx.fillStyle = isSelected ? "rgba(56, 189, 248, 0.3)" : "rgba(251, 146, 60, 0.28)";
      ctx.fill();
      ctx.restore();
    }

    const grad = ctx.createRadialGradient(
      a.x - a.radius * 0.3,
      a.y - a.radius * 0.3,
      a.radius * 0.15,
      a.x,
      a.y,
      a.radius
    );
    grad.addColorStop(0, "#ffffff");
    grad.addColorStop(0.28, a.color);
    grad.addColorStop(1, "#0f172a");

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(a.x, a.y, a.radius, 0, Math.PI * 2);
    ctx.fill();

    ctx.lineWidth = isSelected ? 2.2 : 1.2;
    ctx.strokeStyle = isSelected ? "#38BDF8" : "rgba(255, 255, 255, 0.25)";
    ctx.stroke();

    // Symbol label
    ctx.fillStyle = a.symbol === "H" ? "#0f172a" : "#f8fafc";
    ctx.font = `700 ${Math.max(10, Math.round(a.radius * 0.65))}px -apple-system, BlinkMacSystemFont, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(a.symbol, a.x, a.y + 0.5);

    // Ionic charge badge
    if (a.charge !== 0) {
      const badge = a.charge > 0 ? (a.charge > 1 ? `${a.charge}+` : "+") : (a.charge < -1 ? `${Math.abs(a.charge)}−` : "−");
      ctx.fillStyle = a.charge > 0 ? "#FACC15" : "#4ADE80";
      ctx.font = "800 10px sans-serif";
      ctx.fillText(badge, a.x + a.radius * 0.78, a.y - a.radius * 0.78);
    }
  }

  // Draw drag tether
  if (state.pointer.down && state.pointer.dragAtom) {
    const da = state.pointer.dragAtom;
    ctx.save();
    ctx.strokeStyle = "rgba(56, 189, 248, 0.7)";
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(da.x, da.y);
    ctx.lineTo(state.pointer.x, state.pointer.y);
    ctx.stroke();
    ctx.restore();
  }

  // VFX Layer
  state.vfx.render(ctx);
  ctx.restore();
}

function wireCanvasInteractions(canvas) {
  const getPos = (e) => {
    const rect = canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  canvas.addEventListener("pointerdown", (e) => {
    canvas.setPointerCapture(e.pointerId);
    const { x, y } = getPos(e);
    state.pointer.down = true;
    state.pointer.x = x;
    state.pointer.y = y;
    state.pointer.lastX = x;
    state.pointer.lastY = y;

    const hit = findAtomAt(x, y);

    if (state.tool === "inspect" || (state.tool === "spawn" && hit)) {
      if (hit) {
        state.inspectedMoleculeId = hit.moleculeId;
        renderInspector(state.world.molecules.get(hit.moleculeId) || null);
      } else {
        state.inspectedMoleculeId = null;
        renderInspector(null);
      }
      return;
    }

    if (state.tool === "drag") {
      if (hit) {
        state.pointer.dragAtom = hit;
        state.world.draggedAtomId = hit.id;
      }
      return;
    }

    if (state.tool === "spark") {
      state.world.applyHeatImpulse(x, y, 100, 1100);
      state.vfx.emitSpark(x, y);
      return;
    }

    if (state.tool === "spawn") {
      if (state.spawnKind === "molecule") {
        const spawned = state.world.spawnMolecule(state.spawnValue, x, y);
        if (spawned.length) {
          recordDiscovery(state.spawnValue);
        }
      } else {
        const atom = state.world.spawnAtom(state.spawnValue, x, y);
        if (atom) recordDiscovery(state.spawnValue);
      }
    }
  });

  canvas.addEventListener("pointermove", (e) => {
    if (!state.pointer.down) return;
    const { x, y } = getPos(e);
    const vx = (x - state.pointer.lastX) * 35;
    const vy = (y - state.pointer.lastY) * 35;
    state.pointer.lastX = state.pointer.x;
    state.pointer.lastY = state.pointer.y;
    state.pointer.x = x;
    state.pointer.y = y;

    if (state.tool === "drag" && state.pointer.dragAtom) {
      state.pointer.dragAtom.x = x;
      state.pointer.dragAtom.y = y;
      state.pointer.dragAtom.vx = Math.max(-550, Math.min(550, vx));
      state.pointer.dragAtom.vy = Math.max(-550, Math.min(550, vy));
    } else if (state.tool === "spark") {
      state.world.applyHeatImpulse(x, y, 80, 350);
      if (Math.random() < 0.35) state.vfx.emitSpark(x, y);
    }
  });

  const endPointer = () => {
    state.pointer.down = false;
    state.pointer.dragAtom = null;
    state.world.draggedAtomId = null;
  };
  canvas.addEventListener("pointerup", endPointer);
  canvas.addEventListener("pointercancel", endPointer);
}

function wireUI(canvas) {
  document.querySelectorAll(".tool-btn").forEach((btn) => {
    btn.addEventListener("click", () => setTool(btn.dataset.tool));
  });

  document.getElementById("temp-slider").addEventListener("input", (e) => {
    setTemperature(Number(e.target.value));
  });

  document.getElementById("preset-select").addEventListener("change", (e) => {
    loadPreset(e.target.value);
  });

  document.getElementById("btn-gravity").addEventListener("click", (e) => {
    state.world.gravityEnabled = !state.world.gravityEnabled;
    e.currentTarget.textContent = state.world.gravityEnabled ? "Gravity: On" : "Gravity: Off";
    e.currentTarget.classList.toggle("active", state.world.gravityEnabled);
  });

  document.getElementById("btn-play-pause").addEventListener("click", (e) => {
    state.paused = !state.paused;
    e.currentTarget.textContent = state.paused ? "Play" : "Pause";
    e.currentTarget.classList.toggle("active", !state.paused);
  });

  document.getElementById("btn-clear").addEventListener("click", () => {
    state.world.clear();
    state.vfx.clear();
    state.inspectedMoleculeId = null;
    renderInspector(null);
  });

  document.getElementById("btn-encyclopedia").addEventListener("click", openEncyclopedia);
  document.getElementById("btn-close-modal").addEventListener("click", () => {
    document.getElementById("encyclopedia-modal").classList.add("hidden");
  });
  document.getElementById("encyclopedia-modal").addEventListener("click", (e) => {
    if (e.target.id === "encyclopedia-modal") {
      e.currentTarget.classList.add("hidden");
    }
  });

  document.getElementById("btn-reset-progress").addEventListener("click", () => {
    state.discoveredMolecules.clear();
    state.discoveredReactions.clear();
    state.completedChallenges.clear();
    localStorage.removeItem(STORAGE_KEY);
    updateDiscoveryUI();
    openEncyclopedia();
  });

  document.getElementById("btn-open-palette").addEventListener("click", openPalette);
  document.getElementById("btn-close-palette").addEventListener("click", closePalette);
  document.getElementById("sidebar-backdrop").addEventListener("click", closePalette);

  const inspectorPanel = document.getElementById("inspector-panel");
  document.getElementById("btn-sheet-toggle").addEventListener("click", () => {
    setSheetState(inspectorPanel.classList.contains("sheet-peek") ? "half" : "peek");
  });
  document.getElementById("btn-close-inspector").addEventListener("click", () => {
    setSheetState("peek");
  });

  const handle = document.getElementById("inspector-handle");
  let dragY = 0;
  let dragH = 0;
  let dragging = false;

  handle.addEventListener("click", () => {
    if (!isMobile()) return;
    setSheetState(inspectorPanel.classList.contains("sheet-peek") ? "half" : "peek");
  });

  handle.addEventListener("touchstart", (e) => {
    if (!isMobile()) return;
    dragging = true;
    dragY = e.touches[0].clientY;
    dragH = inspectorPanel.getBoundingClientRect().height;
    inspectorPanel.style.transition = "none";
  }, { passive: true });

  window.addEventListener("touchmove", (e) => {
    if (!dragging) return;
    const dy = dragY - e.touches[0].clientY;
    const nextH = Math.max(58, Math.min(window.innerHeight * 0.82, dragH + dy));
    inspectorPanel.style.height = `${nextH}px`;
  }, { passive: true });

  window.addEventListener("touchend", () => {
    if (!dragging) return;
    dragging = false;
    inspectorPanel.style.transition = "";
    const ratio = inspectorPanel.getBoundingClientRect().height / window.innerHeight;
    if (ratio > 0.62) setSheetState("full");
    else if (ratio > 0.24) setSheetState("half");
    else setSheetState("peek");
  });

  const resizeObserver = new ResizeObserver(() => {
    const stage = canvas.parentElement;
    if (stage) {
      state.world.resize(stage.clientWidth, stage.clientHeight);
    }
  });
  resizeObserver.observe(canvas.parentElement);
}

async function bootstrap() {
  loadProgress();

  const [elements, moleculesData, reactionsData] = await Promise.all([
    fetch("./src/data/elements.json").then((r) => r.json()),
    fetch("./src/data/molecules.json").then((r) => r.json()),
    fetch("./src/data/reactions.json").then((r) => r.json())
  ]);

  state.elements = elements;
  state.moleculesData = moleculesData;
  state.reactionsData = reactionsData;

  const canvas = document.getElementById("lab-canvas");
  const ctx = canvas.getContext("2d");
  const stage = canvas.parentElement;

  state.world = new PhysicsWorld({
    elements,
    molecules: moleculesData,
    width: stage.clientWidth || 800,
    height: stage.clientHeight || 600
  });

  state.engine = new ReactionEngine({
    world: state.world,
    vfx: state.vfx,
    reactions: reactionsData,
    onReaction: recordReaction,
    onDiscovery: recordDiscovery
  });

  if (isMobile()) {
    closePalette();
    setSheetState("peek");
  }

  renderPalettes();
  wireUI(canvas);
  wireCanvasInteractions(canvas);
  loadPreset("combustion");
  updateDiscoveryUI();

  let lastTs = performance.now();
  function frame(now) {
    const dt = (now - lastTs) / 1000;
    lastTs = now;

    if (!state.paused) {
      state.world.step(dt);
      state.engine.step();
    }
    state.vfx.update(dt);
    renderCanvas(canvas, ctx);

    document.getElementById("hud-pill").textContent =
      `Atoms: ${state.world.atoms.length} • Molecules: ${state.world.molecules.size} • Reactions: ${state.reactionCount}`;

    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

bootstrap();
