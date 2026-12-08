/**
 * 2D Physics & Molecular Geometry World for ChemSandbox 2D.
 * Uses a spatial hash grid for O(n) collision checks, Hooke's law bond springs,
 * angular VSEPR-like repulsion between sibling bonds, and connected-component tracking.
 */
export class PhysicsWorld {
  constructor({ elements, molecules, width = 800, height = 600 }) {
    this.elementMap = new Map(elements.map((e) => [e.symbol, e]));
    this.moleculeMap = new Map(molecules.map((m) => [m.formula, m]));
    this.width = width;
    this.height = height;

    this.temperatureK = 300;
    this.gravityEnabled = false;
    this.maxAtoms = 320;

    this.nextAtomId = 1;
    this.nextBondId = 1;
    this.nextHBondId = 1;
    this.atoms = [];
    this.bonds = [];
    this.hydrogenBonds = []; // Intermolecular O...H hydrogen bonds below 273.15 K (0 C)
    this.molecules = new Map(); // moleculeId -> { id, formula, atoms, bonds, centerX, centerY, avgSpeed }
    this.collisionPairs = [];
    this.draggedAtomId = null;
  }

  resize(width, height) {
    this.width = Math.max(240, width);
    this.height = Math.max(240, height);
    for (const a of this.atoms) {
      a.x = Math.min(this.width - a.radius - 4, Math.max(a.radius + 4, a.x));
      a.y = Math.min(this.height - a.radius - 4, Math.max(a.radius + 4, a.y));
    }
  }

  clear() {
    this.atoms.length = 0;
    this.bonds.length = 0;
    this.hydrogenBonds.length = 0;
    this.molecules.clear();
    this.collisionPairs.length = 0;
    this.draggedAtomId = null;
  }

  targetSpeedFor(atom) {
    const base = 24 * Math.sqrt(Math.max(10, this.temperatureK) / Math.max(1, atom.mass));
    return Math.min(460, base);
  }

  spawnAtom(symbol, x, y, vx = null, vy = null, extra = {}) {
    if (this.atoms.length >= this.maxAtoms) return null;
    const def = this.elementMap.get(symbol);
    if (!def) return null;

    const pad = def.radius + 8;
    const px = Math.min(this.width - pad, Math.max(pad, x));
    const py = Math.min(this.height - pad, Math.max(pad, y));

    const speed = 22 * Math.sqrt(Math.max(20, this.temperatureK) / def.mass);
    const angle = Math.random() * Math.PI * 2;
    const atom = {
      id: this.nextAtomId++,
      symbol: def.symbol,
      name: def.name,
      atomicNumber: def.atomicNumber,
      mass: def.mass,
      maxValence: def.valence,
      radius: def.radius,
      color: def.color,
      electronegativity: def.electronegativity,
      x: px,
      y: py,
      vx: vx !== null ? vx : Math.cos(angle) * speed,
      vy: vy !== null ? vy : Math.sin(angle) * speed,
      charge: extra.charge || 0,
      localTempBoost: extra.localTempBoost || 0,
      reactionCooldown: extra.reactionCooldown ?? 0.25,
      moleculeId: 0
    };
    this.atoms.push(atom);
    this.rebuildMolecules();
    return atom;
  }

  spawnMolecule(formula, x, y, angle = null, extra = {}) {
    const def = this.moleculeMap.get(formula);
    if (!def) {
      // Fallback: if formula is a single element symbol
      if (this.elementMap.has(formula)) {
        const a = this.spawnAtom(formula, x, y, extra.vx ?? null, extra.vy ?? null, extra);
        return a ? [a] : [];
      }
      return [];
    }
    if (this.atoms.length + def.atoms.length > this.maxAtoms) return [];

    const theta = angle !== null ? angle : Math.random() * Math.PI * 2;
    const cos = Math.cos(theta);
    const sin = Math.sin(theta);

    const avgMass =
      def.atoms.reduce((acc, a) => acc + (this.elementMap.get(a.symbol)?.mass || 12), 0) /
      def.atoms.length;
    const driftSpeed = 20 * Math.sqrt(Math.max(20, this.temperatureK) / avgMass);
    const driftAngle = Math.random() * Math.PI * 2;
    const baseVx = extra.vx !== undefined ? extra.vx : Math.cos(driftAngle) * driftSpeed;
    const baseVy = extra.vy !== undefined ? extra.vy : Math.sin(driftAngle) * driftSpeed;

    const spawned = [];
    for (const spec of def.atoms) {
      const rx = spec.dx * cos - spec.dy * sin;
      const ry = spec.dx * sin + spec.dy * cos;
      const atom = this.spawnAtomInternal(spec.symbol, x + rx, y + ry, baseVx, baseVy, extra);
      if (atom) spawned.push(atom);
    }

    for (const bSpec of def.bonds) {
      const [iA, iB, order = 1, kind = "covalent", chA = 0, chB = 0] = bSpec;
      const a = spawned[iA];
      const b = spawned[iB];
      if (!a || !b) continue;
      if (chA) a.charge = chA;
      if (chB) b.charge = chB;
      const dist = Math.hypot(b.x - a.x, b.y - a.y) || 34;
      this.bonds.push({
        id: this.nextBondId++,
        aId: a.id,
        bId: b.id,
        order,
        kind,
        restLength: dist
      });
    }

    this.rebuildMolecules();
    return spawned;
  }

  spawnAtomInternal(symbol, x, y, vx, vy, extra = {}) {
    const def = this.elementMap.get(symbol);
    if (!def) return null;
    const pad = def.radius + 6;
    const atom = {
      id: this.nextAtomId++,
      symbol: def.symbol,
      name: def.name,
      atomicNumber: def.atomicNumber,
      mass: def.mass,
      maxValence: def.valence,
      radius: def.radius,
      color: def.color,
      electronegativity: def.electronegativity,
      x: Math.min(this.width - pad, Math.max(pad, x)),
      y: Math.min(this.height - pad, Math.max(pad, y)),
      vx,
      vy,
      charge: extra.charge || 0,
      localTempBoost: extra.localTempBoost || 0,
      reactionCooldown: extra.reactionCooldown ?? 0.25,
      moleculeId: 0
    };
    this.atoms.push(atom);
    return atom;
  }

  removeAtomsAndBonds(atomIdsToRemove) {
    const rmSet = new Set(atomIdsToRemove);
    this.atoms = this.atoms.filter((a) => !rmSet.has(a.id));
    this.bonds = this.bonds.filter((b) => !rmSet.has(b.aId) && !rmSet.has(b.bId));
    this.hydrogenBonds = this.hydrogenBonds.filter((hb) => !rmSet.has(hb.oId) && !rmSet.has(hb.hId));
    this.rebuildMolecules();
  }

  isMoleculeFrozen(molId) {
    const mol = this.molecules.get(molId);
    if (!mol || mol.formula !== "H2O") return false;
    const atomIds = new Set(mol.atoms.map((a) => a.id));
    return this.hydrogenBonds.some((hb) => atomIds.has(hb.oId) || atomIds.has(hb.hId));
  }

  getUsedValence(atomId) {
    let used = 0;
    for (const b of this.bonds) {
      if (b.aId === atomId || b.bId === atomId) {
        used += b.order;
      }
    }
    return used;
  }

  addBond(atomA, atomB, order = 1, kind = "covalent") {
    const exists = this.bonds.some(
      (b) => (b.aId === atomA.id && b.bId === atomB.id) || (b.aId === atomB.id && b.bId === atomA.id)
    );
    if (exists) return null;
    const restLength = Math.max(26, (atomA.radius + atomB.radius) * 0.98);
    if (kind === "ionic") {
      if (atomA.electronegativity <= atomB.electronegativity) {
        atomA.charge = 1;
        atomB.charge = -1;
      } else {
        atomA.charge = -1;
        atomB.charge = 1;
      }
    }
    const bond = {
      id: this.nextBondId++,
      aId: atomA.id,
      bId: atomB.id,
      order,
      kind,
      restLength
    };
    this.bonds.push(bond);
    this.rebuildMolecules();
    return bond;
  }

  applyHeatImpulse(x, y, radius = 95, boostK = 950) {
    for (const a of this.atoms) {
      const dx = a.x - x;
      const dy = a.y - y;
      const d = Math.hypot(dx, dy);
      if (d <= radius) {
        const falloff = 1 - d / radius;
        a.localTempBoost = Math.min(2400, a.localTempBoost + boostK * falloff);
        const kick = (140 * falloff) / Math.sqrt(a.mass);
        const ang = d > 1 ? Math.atan2(dy, dx) : Math.random() * Math.PI * 2;
        a.vx += Math.cos(ang) * kick;
        a.vy += Math.sin(ang) * kick;
      }
    }
  }

  computeEmpiricalFormula(atomList) {
    if (atomList.length === 1) return atomList[0].symbol;
    const counts = new Map();
    for (const a of atomList) {
      counts.set(a.symbol, (counts.get(a.symbol) || 0) + 1);
    }

    // Common recognizable formula orderings (match molecules.json keys cleanly)
    const keys = [...counts.keys()];
    const has = (sym) => counts.has(sym);

    // Special common inorganic / acid formulas so NH4Cl, NaOH, NaCl, HCl, H2SO4, H2CO3 match cleanly
    if (has("Na") && has("O") && has("H") && keys.length === 3 && counts.get("Na") === 1 && counts.get("O") === 1 && counts.get("H") === 1) {
      return "NaOH";
    }
    if (has("Na") && has("Cl") && keys.length === 2 && counts.get("Na") === 1 && counts.get("Cl") === 1) {
      return "NaCl";
    }
    if (has("K") && has("Cl") && keys.length === 2 && counts.get("K") === 1 && counts.get("Cl") === 1) {
      return "KCl";
    }
    if (has("Ca") && has("Cl") && keys.length === 2 && counts.get("Ca") === 1 && counts.get("Cl") === 2) {
      return "CaCl2";
    }
    if (has("Mg") && has("O") && keys.length === 2 && counts.get("Mg") === 1 && counts.get("O") === 1) {
      return "MgO";
    }
    if (has("Ca") && has("O") && keys.length === 2 && counts.get("Ca") === 1 && counts.get("O") === 1) {
      return "CaO";
    }
    if (has("Fe") && has("O") && keys.length === 2 && counts.get("Fe") === 1 && counts.get("O") === 1) {
      return "FeO";
    }
    if (has("N") && has("H") && has("Cl") && keys.length === 3 && counts.get("N") === 1 && counts.get("H") === 4 && counts.get("Cl") === 1) {
      return "NH4Cl";
    }
    if (has("H") && has("Cl") && keys.length === 2 && counts.get("H") === 1 && counts.get("Cl") === 1) {
      return "HCl";
    }
    if (has("H") && has("S") && has("O") && keys.length === 3 && counts.get("H") === 2 && counts.get("S") === 1 && counts.get("O") === 4) {
      return "H2SO4";
    }
    if (has("H") && has("C") && has("O") && keys.length === 3 && counts.get("H") === 2 && counts.get("C") === 1 && counts.get("O") === 3) {
      return "H2CO3";
    }
    if (has("O") && has("H") && keys.length === 2 && counts.get("O") === 1 && counts.get("H") === 1) {
      return "OH";
    }
    if (has("H") && has("O") && keys.length === 2 && counts.get("H") === 2 && counts.get("O") === 1) {
      return "H2O";
    }
    if (has("H") && has("O") && keys.length === 2 && counts.get("H") === 2 && counts.get("O") === 2) {
      return "H2O2";
    }
    if (has("N") && has("H") && keys.length === 2) {
      const h = counts.get("H");
      const n = counts.get("N");
      return `${n === 1 ? "N" : "N" + n}${h === 1 ? "H" : "H" + h}`;
    }
    if (has("S") && has("O") && keys.length === 2) {
      const s = counts.get("S");
      const o = counts.get("O");
      return `${s === 1 ? "S" : "S" + s}${o === 1 ? "O" : "O" + o}`;
    }
    if (has("H") && has("S") && keys.length === 2) {
      const h = counts.get("H");
      const s = counts.get("S");
      return `${h === 1 ? "H" : "H" + h}${s === 1 ? "S" : "S" + s}`;
    }

    // Standard Hill System: C first, H second (if C present), then alphabetical
    const ordered = [];
    if (counts.has("C")) {
      ordered.push("C");
      if (counts.has("H")) ordered.push("H");
    }
    for (const sym of keys.sort()) {
      if (!ordered.includes(sym)) ordered.push(sym);
    }

    return ordered.map((s) => (counts.get(s) === 1 ? s : `${s}${counts.get(s)}`)).join("");
  }

  rebuildMolecules() {
    const atomById = new Map(this.atoms.map((a) => [a.id, a]));
    const adj = new Map();
    for (const a of this.atoms) adj.set(a.id, []);
    for (const b of this.bonds) {
      if (adj.has(b.aId) && adj.has(b.bId)) {
        adj.get(b.aId).push({ otherId: b.bId, bond: b });
        adj.get(b.bId).push({ otherId: b.aId, bond: b });
      }
    }

    const visited = new Set();
    const molecules = new Map();
    let molIdCounter = 1;

    for (const a of this.atoms) {
      if (visited.has(a.id)) continue;
      const stack = [a.id];
      visited.add(a.id);
      const compAtoms = [];
      const compBondIds = new Set();
      const compBonds = [];

      while (stack.length) {
        const currId = stack.pop();
        const curr = atomById.get(currId);
        if (!curr) continue;
        compAtoms.push(curr);
        for (const edge of adj.get(currId) || []) {
          if (!compBondIds.has(edge.bond.id)) {
            compBondIds.add(edge.bond.id);
            compBonds.push(edge.bond);
          }
          if (!visited.has(edge.otherId)) {
            visited.add(edge.otherId);
            stack.push(edge.otherId);
          }
        }
      }

      const molId = molIdCounter++;
      let cx = 0;
      let cy = 0;
      for (const ca of compAtoms) {
        ca.moleculeId = molId;
        cx += ca.x;
        cy += ca.y;
      }
      cx /= compAtoms.length;
      cy /= compAtoms.length;

      const formula = this.computeEmpiricalFormula(compAtoms);
      molecules.set(molId, {
        id: molId,
        formula,
        atoms: compAtoms,
        bonds: compBonds,
        centerX: cx,
        centerY: cy
      });
    }

    this.molecules = molecules;
  }

  step(dt) {
    const clampedDt = Math.min(0.025, Math.max(0.004, dt));
    const atomById = new Map(this.atoms.map((a) => [a.id, a]));
    const bondedPairs = new Set();

    const hBondedIds = new Set();
    for (const hb of this.hydrogenBonds) {
      hBondedIds.add(hb.oId);
      hBondedIds.add(hb.hId);
    }

    // 1. Decay reaction cooldowns & local thermal boosts; apply temperature thermostat + gravity
    for (const a of this.atoms) {
      if (a.reactionCooldown > 0) a.reactionCooldown = Math.max(0, a.reactionCooldown - clampedDt);
      if (a.localTempBoost > 0) a.localTempBoost = Math.max(0, a.localTempBoost - 260 * clampedDt);

      if (this.gravityEnabled && a.id !== this.draggedAtomId) {
        a.vy += 260 * clampedDt;
      }

      if (a.id !== this.draggedAtomId) {
        const effTemp = Math.max(5, this.temperatureK + a.localTempBoost);
        const isFrozenLattice = effTemp <= 273.15 && hBondedIds.has(a.id);
        const rawTarget = Math.min(480, 24 * Math.sqrt(effTemp / Math.max(1, a.mass)));
        const targetSpd = isFrozenLattice ? rawTarget * 0.18 : rawTarget;
        const curSpd = Math.hypot(a.vx, a.vy);

        // Gentle thermostat pulls particles smoothly toward target kinetic speed
        if (curSpd > 0.01) {
          const desired = curSpd + (targetSpd - curSpd) * Math.min(1, (isFrozenLattice ? 6.0 : 2.8) * clampedDt);
          const scale = desired / curSpd;
          a.vx *= scale;
          a.vy *= scale;
        }
        // Subtle thermal Brownian jitter
        const jitter = Math.sqrt(effTemp) * (isFrozenLattice ? 0.22 : 0.65) * clampedDt;
        a.vx += (Math.random() - 0.5) * jitter;
        a.vy += (Math.random() - 0.5) * jitter;
      }
    }

    // 2. Bond Hooke's Law spring-damper forces
    const neighborsByAtom = new Map();
    for (const b of this.bonds) {
      const a = atomById.get(b.aId);
      const c = atomById.get(b.bId);
      if (!a || !c) continue;
      const pairKey = a.id < c.id ? `${a.id}_${c.id}` : `${c.id}_${a.id}`;
      bondedPairs.add(pairKey);

      if (!neighborsByAtom.has(a.id)) neighborsByAtom.set(a.id, []);
      if (!neighborsByAtom.has(c.id)) neighborsByAtom.set(c.id, []);
      neighborsByAtom.get(a.id).push(c);
      neighborsByAtom.get(c.id).push(a);

      const dx = c.x - a.x;
      const dy = c.y - a.y;
      const dist = Math.hypot(dx, dy) || 0.001;
      const nx = dx / dist;
      const ny = dy / dist;

      const stretch = dist - b.restLength;
      const relVx = c.vx - a.vx;
      const relVy = c.vy - a.vy;
      const damp = (relVx * nx + relVy * ny) * 18;
      const kSpring = b.kind === "ionic" ? 560 : 720;
      const force = kSpring * stretch + damp;

      const invA = a.id === this.draggedAtomId ? 0 : 1 / Math.max(2, a.mass * 0.45);
      const invC = c.id === this.draggedAtomId ? 0 : 1 / Math.max(2, c.mass * 0.45);
      const invSum = invA + invC || 1;

      if (a.id !== this.draggedAtomId) {
        a.vx += (nx * force * clampedDt * invA) / invSum;
        a.vy += (ny * force * clampedDt * invA) / invSum;
      }
      if (c.id !== this.draggedAtomId) {
        c.vx -= (nx * force * clampedDt * invC) / invSum;
        c.vy -= (ny * force * clampedDt * invC) / invSum;
      }
    }

    // 3. Angular repulsion between sibling bonded atoms (VSEPR-like 2D geometry)
    for (const [, sibs] of neighborsByAtom.entries()) {
      if (sibs.length < 2) continue;
      for (let i = 0; i < sibs.length; i++) {
        for (let j = i + 1; j < sibs.length; j++) {
          const s1 = sibs[i];
          const s2 = sibs[j];
          const dx = s2.x - s1.x;
          const dy = s2.y - s1.y;
          const d = Math.hypot(dx, dy) || 0.01;
          const minSep = (s1.radius + s2.radius) * 1.65;
          if (d < minSep) {
            const push = ((minSep - d) / minSep) * 280 * clampedDt;
            const nx = dx / d;
            const ny = dy / d;
            if (s1.id !== this.draggedAtomId) {
              s1.vx -= nx * push;
              s1.vy -= ny * push;
            }
            if (s2.id !== this.draggedAtomId) {
              s2.vx += nx * push;
              s2.vy += ny * push;
            }
          }
        }
      }
    }

    // 3b. Intermolecular Hydrogen Bonding for Water below 273.15 K (0 C)
    this.updateHydrogenBonds(clampedDt, atomById);

    // 4. Integrate positions & elastic container boundary bounces
    for (const a of this.atoms) {
      if (a.id === this.draggedAtomId) continue;
      a.x += a.vx * clampedDt;
      a.y += a.vy * clampedDt;

      const pad = a.radius + 4;
      if (a.x < pad) {
        a.x = pad;
        a.vx = Math.abs(a.vx) * 0.96;
      } else if (a.x > this.width - pad) {
        a.x = this.width - pad;
        a.vx = -Math.abs(a.vx) * 0.96;
      }

      if (a.y < pad) {
        a.y = pad;
        a.vy = Math.abs(a.vy) * 0.96;
      } else if (a.y > this.height - pad) {
        a.y = this.height - pad;
        a.vy = -Math.abs(a.vy) * (this.gravityEnabled ? 0.78 : 0.96);
      }
    }

    // 5. Spatial Hash Grid O(n) collision detection & elastic resolution
    const cellSize = 62;
    const grid = new Map();
    for (const a of this.atoms) {
      const gx = Math.floor(a.x / cellSize);
      const gy = Math.floor(a.y / cellSize);
      const key = `${gx}_${gy}`;
      if (!grid.has(key)) grid.set(key, []);
      grid.get(key).push(a);
    }

    this.collisionPairs.length = 0;
    const checked = new Set();

    for (const a of this.atoms) {
      const gx = Math.floor(a.x / cellSize);
      const gy = Math.floor(a.y / cellSize);

      for (let ox = -1; ox <= 1; ox++) {
        for (let oy = -1; oy <= 1; oy++) {
          const cell = grid.get(`${gx + ox}_${gy + oy}`);
          if (!cell) continue;
          for (const b of cell) {
            if (b.id <= a.id) continue;
            const pairKey = `${a.id}_${b.id}`;
            if (checked.has(pairKey)) continue;
            checked.add(pairKey);

            if (bondedPairs.has(pairKey)) continue;

            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const minDist = a.radius + b.radius + 3;
            const distSq = dx * dx + dy * dy;

            // Record close collision for reaction matching slightly before hard bounce
            if (distSq <= (minDist + 7) * (minDist + 7)) {
              this.collisionPairs.push([a, b]);
            }

            if (distSq < minDist * minDist && distSq > 0.0001) {
              const dist = Math.sqrt(distSq);
              const nx = dx / dist;
              const ny = dy / dist;
              const overlap = minDist - dist;

              const totalMass = a.mass + b.mass;
              if (a.id !== this.draggedAtomId) {
                a.x -= nx * overlap * (b.mass / totalMass);
                a.y -= ny * overlap * (b.mass / totalMass);
              }
              if (b.id !== this.draggedAtomId) {
                b.x += nx * overlap * (a.mass / totalMass);
                b.y += ny * overlap * (a.mass / totalMass);
              }

              const rvx = b.vx - a.vx;
              const rvy = b.vy - a.vy;
              const velAlongNormal = rvx * nx + rvy * ny;
              if (velAlongNormal < 0) {
                const restitution = 0.92;
                const j = (-(1 + restitution) * velAlongNormal) / (1 / a.mass + 1 / b.mass);
                if (a.id !== this.draggedAtomId) {
                  a.vx -= (j / a.mass) * nx;
                  a.vy -= (j / a.mass) * ny;
                }
                if (b.id !== this.draggedAtomId) {
                  b.vx += (j / b.mass) * nx;
                  b.vy += (j / b.mass) * ny;
                }
              }
            }
          }
        }
      }
    }

    // Update molecule centers
    for (const mol of this.molecules.values()) {
      let cx = 0;
      let cy = 0;
      for (const ma of mol.atoms) {
        cx += ma.x;
        cy += ma.y;
      }
      mol.centerX = cx / mol.atoms.length;
      mol.centerY = cy / mol.atoms.length;
    }
  }

  updateHydrogenBonds(dt, atomById) {
    // 1. Prune broken or melted hydrogen bonds (melt above 273.15 K / 0 C)
    const oCounts = new Map();
    const hCounts = new Map();
    const molPairs = new Set();
    const kept = [];

    for (const hb of this.hydrogenBonds) {
      const o = atomById.get(hb.oId);
      const h = atomById.get(hb.hId);
      if (!o || !h || o.moleculeId === h.moleculeId) continue;
      const mO = this.molecules.get(o.moleculeId);
      const mH = this.molecules.get(h.moleculeId);
      if (!mO || !mH || mO.formula !== "H2O" || mH.formula !== "H2O") continue;

      const effTemp = Math.max(
        this.temperatureK + o.localTempBoost,
        this.temperatureK + h.localTempBoost
      );
      if (effTemp > 273.15) continue;

      const d = Math.hypot(h.x - o.x, h.y - o.y);
      if (d > 98) continue;

      kept.push(hb);
      oCounts.set(o.id, (oCounts.get(o.id) || 0) + 1);
      hCounts.set(h.id, (hCounts.get(h.id) || 0) + 1);
      const pk = o.moleculeId < h.moleculeId ? `${o.moleculeId}_${h.moleculeId}` : `${h.moleculeId}_${o.moleculeId}`;
      molPairs.add(pk);
    }
    this.hydrogenBonds = kept;

    // 2. Form new O...H hydrogen bonds between cold H2O molecules (<= 273.15 K / 0 C)
    if (this.temperatureK <= 273.15) {
      const waters = [];
      for (const mol of this.molecules.values()) {
        if (mol.formula !== "H2O") continue;
        const oAtom = mol.atoms.find((a) => a.symbol === "O");
        const hAtoms = mol.atoms.filter((a) => a.symbol === "H");
        if (!oAtom || hAtoms.length !== 2) continue;
        const maxBoost = Math.max(oAtom.localTempBoost, hAtoms[0].localTempBoost, hAtoms[1].localTempBoost);
        if (this.temperatureK + maxBoost > 273.15) continue;
        waters.push({ mol, oAtom, hAtoms });
      }

      for (let i = 0; i < waters.length; i++) {
        const wA = waters[i];
        for (let j = i + 1; j < waters.length; j++) {
          const wB = waters[j];
          const pk = wA.mol.id < wB.mol.id ? `${wA.mol.id}_${wB.mol.id}` : `${wB.mol.id}_${wA.mol.id}`;
          if (molPairs.has(pk)) continue;

          // Check O(A)...H(B) or O(B)...H(A)
          let chosenO = null;
          let chosenH = null;
          let bestDist = 76;

          if ((oCounts.get(wA.oAtom.id) || 0) < 2) {
            for (const h of wB.hAtoms) {
              if ((hCounts.get(h.id) || 0) >= 1) continue;
              const d = Math.hypot(h.x - wA.oAtom.x, h.y - wA.oAtom.y);
              if (d < bestDist) {
                bestDist = d;
                chosenO = wA.oAtom;
                chosenH = h;
              }
            }
          }

          if ((oCounts.get(wB.oAtom.id) || 0) < 2) {
            for (const h of wA.hAtoms) {
              if ((hCounts.get(h.id) || 0) >= 1) continue;
              const d = Math.hypot(h.x - wB.oAtom.x, h.y - wB.oAtom.y);
              if (d < bestDist) {
                bestDist = d;
                chosenO = wB.oAtom;
                chosenH = h;
              }
            }
          }

          if (chosenO && chosenH) {
            this.hydrogenBonds.push({
              id: this.nextHBondId++,
              oId: chosenO.id,
              hId: chosenH.id,
              restLength: 42
            });
            oCounts.set(chosenO.id, (oCounts.get(chosenO.id) || 0) + 1);
            hCounts.set(chosenH.id, (hCounts.get(chosenH.id) || 0) + 1);
            molPairs.add(pk);
          }
        }
      }
    }

    // 3. Apply ice-lattice spring-damper forces & O-O crystal spacing
    for (const hb of this.hydrogenBonds) {
      const o = atomById.get(hb.oId);
      const h = atomById.get(hb.hId);
      if (!o || !h) continue;

      const dx = h.x - o.x;
      const dy = h.y - o.y;
      const dist = Math.hypot(dx, dy) || 0.01;
      const nx = dx / dist;
      const ny = dy / dist;

      const stretch = dist - hb.restLength;
      const relVx = h.vx - o.vx;
      const relVy = h.vy - o.vy;
      const damp = (relVx * nx + relVy * ny) * 14;
      const force = 220 * stretch + damp;

      if (o.id !== this.draggedAtomId) {
        o.vx += nx * force * dt * 0.25;
        o.vy += ny * force * dt * 0.25;
      }
      if (h.id !== this.draggedAtomId) {
        h.vx -= nx * force * dt * 0.9;
        h.vy -= ny * force * dt * 0.9;
      }

      // Keep parent oxygen atoms spaced cleanly so ice forms an open lattice
      const mH = this.molecules.get(h.moleculeId);
      const otherO = mH?.atoms.find((a) => a.symbol === "O");
      if (otherO && otherO.id !== o.id) {
        const odx = otherO.x - o.x;
        const ody = otherO.y - o.y;
        const od = Math.hypot(odx, ody) || 0.01;
        const minOO = 68;
        if (od < minOO) {
          const push = ((minOO - od) / minOO) * 260 * dt;
          const onx = odx / od;
          const ony = ody / od;
          if (o.id !== this.draggedAtomId) {
            o.vx -= onx * push;
            o.vy -= ony * push;
          }
          if (otherO.id !== this.draggedAtomId) {
            otherO.vx += onx * push;
            otherO.vy += ony * push;
          }
        }
      }
    }
  }
}
