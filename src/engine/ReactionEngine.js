/**
 * Chemical Reaction Matching & Free-Play Valence Bonding Engine.
 * Matches colliding molecule pairs against curated reactions.json (respecting
 * temperature + local spark excitation) and supports thermal decomposition + fallback bonding.
 */
export class ReactionEngine {
  constructor({ world, vfx, reactions, onReaction = null, onDiscovery = null }) {
    this.world = world;
    this.vfx = vfx;
    this.reactions = reactions;
    this.onReaction = onReaction;
    this.onDiscovery = onDiscovery;
    this.freePlayEnabled = true;

    this.pairReactions = [];
    this.decompReactions = [];
    for (const r of reactions) {
      if (r.reactants.length === 2) {
        this.pairReactions.push(r);
      } else if (r.reactants.length === 1) {
        this.decompReactions.push(r);
      }
    }
  }

  effectiveTempForMolecule(mol) {
    let maxBoost = 0;
    for (const a of mol.atoms) {
      if (a.localTempBoost > maxBoost) maxBoost = a.localTempBoost;
    }
    return this.world.temperatureK + maxBoost;
  }

  moleculeReady(mol) {
    return mol.atoms.every((a) => a.reactionCooldown <= 0);
  }

  findMatchingPairReaction(formulaA, formulaB, effTemp) {
    for (const r of this.pairReactions) {
      const [r1, r2] = r.reactants;
      const matches =
        (r1 === formulaA && r2 === formulaB) || (r1 === formulaB && r2 === formulaA);
      if (!matches) continue;
      if (effTemp < (r.minTempK || 0)) continue;
      if (r.maxTempK !== undefined && effTemp > r.maxTempK) continue;
      return r;
    }
    return null;
  }

  findMatchingDecomp(formula, effTemp) {
    for (const r of this.decompReactions) {
      if (r.reactants[0] !== formula) continue;
      if (effTemp < (r.minTempK || 0)) continue;
      return r;
    }
    return null;
  }

  formatFormulaDisplay(formula) {
    const def = this.world.moleculeMap.get(formula);
    return def ? def.display : formula;
  }

  step() {
    const consumedMoleculeIds = new Set();

    // 1. Check 2-body molecular collisions
    for (const [atomA, atomB] of this.world.collisionPairs) {
      if (atomA.moleculeId === atomB.moleculeId) continue;
      if (consumedMoleculeIds.has(atomA.moleculeId) || consumedMoleculeIds.has(atomB.moleculeId)) {
        continue;
      }

      const molA = this.world.molecules.get(atomA.moleculeId);
      const molB = this.world.molecules.get(atomB.moleculeId);
      if (!molA || !molB) continue;
      if (!this.moleculeReady(molA) || !this.moleculeReady(molB)) continue;

      const effTemp = Math.max(
        this.effectiveTempForMolecule(molA),
        this.effectiveTempForMolecule(molB)
      );
      const rxn = this.findMatchingPairReaction(molA.formula, molB.formula, effTemp);

      if (rxn) {
        consumedMoleculeIds.add(molA.id);
        consumedMoleculeIds.add(molB.id);
        this.executeReaction(rxn, [molA, molB]);
        continue;
      }

      // 2. Fallback Free-Play Valence Bonding for custom atom experiments
      if (this.freePlayEnabled && this.tryFreePlayBond(atomA, atomB, molA, molB, effTemp)) {
        consumedMoleculeIds.add(molA.id);
        consumedMoleculeIds.add(molB.id);
      }
    }

    // 3. Check 1-body thermal decompositions (at high temperatures)
    if (this.decompReactions.length) {
      const molSnapshot = [...this.world.molecules.values()];
      for (const mol of molSnapshot) {
        if (consumedMoleculeIds.has(mol.id)) continue;
        if (!this.moleculeReady(mol)) continue;
        const effTemp = this.effectiveTempForMolecule(mol);
        const rxn = this.findMatchingDecomp(mol.formula, effTemp);
        if (rxn && Math.random() < 0.08) {
          consumedMoleculeIds.add(mol.id);
          this.executeReaction(rxn, [mol]);
        }
      }
    }
  }

  executeReaction(rxn, reactantMols) {
    let totalMass = 0;
    let cx = 0;
    let cy = 0;
    let px = 0;
    let py = 0;
    const rmIds = [];

    for (const mol of reactantMols) {
      for (const a of mol.atoms) {
        rmIds.push(a.id);
        totalMass += a.mass;
        cx += a.x * a.mass;
        cy += a.y * a.mass;
        px += a.vx * a.mass;
        py += a.vy * a.mass;
      }
    }
    cx /= totalMass || 1;
    cy /= totalMass || 1;
    const avgVx = px / (totalMass || 1);
    const avgVy = py / (totalMass || 1);

    this.world.removeAtomsAndBonds(rmIds);

    const nProd = rxn.products.length;
    const boost = rxn.enthalpyBoost || 1.2;
    const isExo = rxn.type === "exothermic";

    rxn.products.forEach((prodFormula, idx) => {
      const ang = (Math.PI * 2 * idx) / Math.max(1, nProd) + Math.random() * 0.5;
      const sep = nProd > 1 ? 26 : 0;
      const eject = nProd > 1 ? 75 * boost : 25 * boost;
      const spawned = this.world.spawnMolecule(
        prodFormula,
        cx + Math.cos(ang) * sep,
        cy + Math.sin(ang) * sep,
        null,
        {
          vx: avgVx + Math.cos(ang) * eject,
          vy: avgVy + Math.sin(ang) * eject,
          localTempBoost: isExo ? 420 : 0,
          reactionCooldown: 0.55
        }
      );

      if (spawned.length && this.onDiscovery) {
        this.onDiscovery(prodFormula);
      }
    });

    const prodText = rxn.products.map((p) => this.formatFormulaDisplay(p)).join(" + ");
    const tag = isExo ? `+ Energy • ${prodText}` : `- Heat • ${prodText}`;
    this.vfx.emitReaction(cx, cy, {
      color: rxn.vfxColor || "#F97316",
      type: rxn.type,
      label: tag
    });

    if (this.onReaction) {
      this.onReaction(rxn);
    }
  }

  tryFreePlayBond(atomA, atomB, molA, molB, effTemp) {
    // Only bond when both atoms have open valence slots and aren't inert (valence 0)
    if (atomA.maxValence === 0 || atomB.maxValence === 0) return false;
    // Keep free-play clusters reasonable in size
    if (molA.atoms.length + molB.atoms.length > 7) return false;
    // Do not bond saturated noble/stable molecules like H2O, CO2, CH4, NaCl, NH3, HCl unless hot radical
    const protectedStable = new Set([
      "H2O", "CO2", "CH4", "NH3", "NaCl", "KCl", "HCl", "NaOH", "MgO", "CaO", "CaCl2", "H2SO4", "NH4Cl", "N2", "O2", "H2", "Cl2"
    ]);
    if (protectedStable.has(molA.formula) || protectedStable.has(molB.formula)) return false;

    const freeA = atomA.maxValence - this.world.getUsedValence(atomA.id);
    const freeB = atomB.maxValence - this.world.getUsedValence(atomB.id);
    if (freeA <= 0 || freeB <= 0) return false;

    // Require sufficient kinetic energy for non-radical bonding
    if (effTemp < 260 && (molA.atoms.length > 1 || molB.atoms.length > 1)) return false;

    const enDiff = Math.abs(atomA.electronegativity - atomB.electronegativity);
    const kind = enDiff >= 1.7 ? "ionic" : "covalent";
    const order = kind === "covalent" && freeA >= 2 && freeB >= 2 && molA.atoms.length === 1 && molB.atoms.length === 1 ? 2 : 1;

    const bond = this.world.addBond(atomA, atomB, order, kind);
    if (!bond) return false;

    atomA.reactionCooldown = 0.5;
    atomB.reactionCooldown = 0.5;
    this.vfx.emitBondSnap(atomA.x, atomA.y, atomB.x, atomB.y, kind === "ionic" ? "#FACC15" : "#BAE6FD");

    const mergedMol = this.world.molecules.get(atomA.moleculeId);
    if (mergedMol && this.onDiscovery) {
      this.onDiscovery(mergedMol.formula);
    }
    return true;
  }
}
