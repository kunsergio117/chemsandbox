/**
 * 2D Canvas Visual Effects Manager for ChemSandbox 2D.
 * Handles shockwave rings, exothermic sparks, endothermic frost pulls,
 * bond-creation flashes, and floating reaction callout pills.
 */
export class VFXManager {
  constructor() {
    this.rings = [];
    this.particles = [];
    this.bondFlashes = [];
    this.callouts = [];
  }

  clear() {
    this.rings.length = 0;
    this.particles.length = 0;
    this.bondFlashes.length = 0;
    this.callouts.length = 0;
  }

  emitReaction(x, y, { color = "#F97316", type = "exothermic", label = "" } = {}) {
    const isExo = type === "exothermic";

    this.rings.push({
      x,
      y,
      radius: isExo ? 10 : 62,
      targetRadius: isExo ? 88 : 8,
      color,
      alpha: 0.9,
      life: 0,
      duration: 0.55
    });

    const count = isExo ? 22 : 14;
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35;
      const speed = isExo ? 75 + Math.random() * 145 : -(45 + Math.random() * 65);
      const startDist = isExo ? 4 : 44 + Math.random() * 20;
      this.particles.push({
        x: x + Math.cos(ang) * startDist,
        y: y + Math.sin(ang) * startDist,
        vx: Math.cos(ang) * speed,
        vy: Math.sin(ang) * speed,
        size: 1.8 + Math.random() * 2.8,
        color: isExo ? (i % 3 === 0 ? "#FEF08A" : color) : "#67E8F9",
        life: 0,
        duration: 0.45 + Math.random() * 0.35
      });
    }

    if (label) {
      this.callouts.push({
        x,
        y: y - 16,
        text: label,
        color: isExo ? "#FDBA74" : "#67E8F9",
        life: 0,
        duration: 1.35
      });
    }
  }

  emitSpark(x, y) {
    this.rings.push({
      x,
      y,
      radius: 8,
      targetRadius: 72,
      color: "#FBBF24",
      alpha: 0.95,
      life: 0,
      duration: 0.35
    });
    for (let i = 0; i < 14; i++) {
      const ang = Math.random() * Math.PI * 2;
      const speed = 90 + Math.random() * 160;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * speed,
        vy: Math.sin(ang) * speed,
        size: 1.8 + Math.random() * 2.4,
        color: i % 2 === 0 ? "#FEF08A" : "#F97316",
        life: 0,
        duration: 0.3 + Math.random() * 0.25
      });
    }
  }

  emitBondSnap(x1, y1, x2, y2, color = "#E0F2FE") {
    this.bondFlashes.push({
      x1,
      y1,
      x2,
      y2,
      color,
      life: 0,
      duration: 0.32
    });
  }

  update(dt) {
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life += dt;
      if (r.life >= r.duration) {
        this.rings.splice(i, 1);
      }
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.96;
      p.vy *= 0.96;
      if (p.life >= p.duration) {
        this.particles.splice(i, 1);
      }
    }

    for (let i = this.bondFlashes.length - 1; i >= 0; i--) {
      const b = this.bondFlashes[i];
      b.life += dt;
      if (b.life >= b.duration) {
        this.bondFlashes.splice(i, 1);
      }
    }

    for (let i = this.callouts.length - 1; i >= 0; i--) {
      const c = this.callouts[i];
      c.life += dt;
      c.y -= 28 * dt;
      if (c.life >= c.duration) {
        this.callouts.splice(i, 1);
      }
    }
  }

  render(ctx) {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";

    for (const r of this.rings) {
      const t = r.life / r.duration;
      const rad = r.radius + (r.targetRadius - r.radius) * (1 - Math.pow(1 - t, 2));
      ctx.globalAlpha = Math.max(0, (1 - t) * r.alpha);
      ctx.strokeStyle = r.color;
      ctx.lineWidth = 3 * (1 - t) + 0.8;
      ctx.beginPath();
      ctx.arc(r.x, r.y, Math.max(2, rad), 0, Math.PI * 2);
      ctx.stroke();
    }

    for (const p of this.particles) {
      const t = p.life / p.duration;
      ctx.globalAlpha = Math.max(0, 1 - t);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (1 - t * 0.4), 0, Math.PI * 2);
      ctx.fill();
    }

    for (const b of this.bondFlashes) {
      const t = b.life / b.duration;
      ctx.globalAlpha = Math.max(0, 1 - t);
      ctx.strokeStyle = b.color;
      ctx.lineWidth = 6 * (1 - t);
      ctx.beginPath();
      ctx.moveTo(b.x1, b.y1);
      ctx.lineTo(b.x2, b.y2);
      ctx.stroke();
    }

    ctx.restore();

    // Floating reaction callouts rendered in normal alpha composite for crisp legibility
    ctx.save();
    ctx.font = "600 12px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    for (const c of this.callouts) {
      const t = c.life / c.duration;
      const alpha = t < 0.15 ? t / 0.15 : Math.max(0, 1 - (t - 0.15) / 0.85);
      ctx.globalAlpha = alpha;
      const padX = 10;
      const w = ctx.measureText(c.text).width + padX * 2;
      const h = 24;

      ctx.fillStyle = "rgba(15, 23, 42, 0.9)";
      ctx.strokeStyle = c.color;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(c.x - w / 2, c.y - h / 2, w, h, 999);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#F8FAFC";
      ctx.fillText(c.text, c.x, c.y + 0.5);
    }

    ctx.restore();
  }
}
