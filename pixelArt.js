// 2D Pixel Art Arena, Hero Sprites, Projectiles & Particles (low-res 240x110 canvas)
(function () {
  const W = 240;
  const H = 110;
  const FLOOR_Y = 86;

  // Compact 12x14 pixel sprites ('.' = transparent)
  const SPRITES = {
    mage: [
      '....bbbb....',
      '...bbbbbb...',
      '..bbbbbbbb..',
      '...ssssss...',
      '...skssks...',
      '...ssssss...',
      '..bbbbbbbb..',
      '.bb.bbbb.bb.',
      '.b..bbbb..b.',
      '....bbbb....',
      '....b..b....',
      '....b..b....',
      '...dd..dd...',
      '............'
    ],
    archer: [
      '....gggg....',
      '...gggggg...',
      '..ggssssgg..',
      '...skssks...',
      '...ssssss...',
      '..gggggggg..',
      '.gg.gggg.gg.',
      '.g..gggg..g.',
      '....gggg....',
      '....d..d....',
      '....d..d....',
      '...dd..dd...',
      '............',
      '............'
    ],
    knight: [
      '...mmmmmm...',
      '..mmmmmmmm..',
      '..mmkkkkmm..',
      '..mmmmmmmm..',
      '...ssssss...',
      '..mmmmmmmm..',
      '.mm.mmmm.mm.',
      '.m..mmmm..m.',
      '....mmmm....',
      '....m..m....',
      '....m..m....',
      '...dd..dd...',
      '............',
      '............'
    ],
    shadow: [
      '...pppppp...',
      '..pppppppp..',
      '..ppkkkppp..',
      '..ppkyykpp..',
      '...pppppp...',
      '..pppppppp..',
      '.pp.pppp.pp.',
      '.p..pppp..p.',
      '....pppp....',
      '....p..p....',
      '....p..p....',
      '...kk..kk...',
      '............',
      '............'
    ]
  };

  const PALETTES = {
    b: '#3b82f6', // mage blue
    g: '#22c55e', // archer green
    m: '#94a3b8', // knight steel
    p: '#9333ea', // shadow purple
    s: '#fcd34d', // skin/gold
    k: '#0f172a', // dark outline/eyes
    y: '#f43f5e', // glowing eyes
    d: '#475569'  // boots
  };

  const HERO_COLORS = {
    mage: '#38bdf8',
    archer: '#4ade80',
    knight: '#fbbf24',
    shadow: '#c084fc'
  };

  class PixelArena {
    constructor(canvas) {
      this.canvas = canvas;
      this.canvas.width = W;
      this.canvas.height = H;
      this.ctx = canvas.getContext('2d');
      this.ctx.imageSmoothingEnabled = false;

      this.left = { hero: 'mage', state: 'idle', timer: 0, shield: 0 };
      this.right = { hero: 'shadow', state: 'idle', timer: 0, shield: 0 };
      this.projectiles = [];
      this.particles = [];
      this.texts = [];
      this.stars = Array.from({ length: 24 }, (_, i) => ({
        x: (i * 37 + 11) % W,
        y: (i * 19 + 7) % 52,
        p: i % 3
      }));
      this.tick = 0;
      this._loop();
    }

    setHeroes(leftHero, rightHero) {
      if (SPRITES[leftHero]) this.left.hero = leftHero;
      if (SPRITES[rightHero]) this.right.hero = rightHero;
    }

    triggerState(side, state, durationMs = 450) {
      const target = side === 'left' ? this.left : this.right;
      target.state = state;
      target.timer = durationMs;
      if (state === 'shield') {
        target.shield = durationMs;
      }
    }

    spawnProjectile(fromSide, hero, onImpact) {
      const startX = fromSide === 'left' ? 56 : W - 56;
      const targetX = fromSide === 'left' ? W - 52 : 52;
      const color = HERO_COLORS[hero] || '#fbbf24';
      this.projectiles.push({
        x: startX,
        y: FLOOR_Y - 18,
        targetX,
        dir: fromSide === 'left' ? 1 : -1,
        speed: 3.4,
        color,
        hero,
        onImpact
      });
    }

    spawnBurst(x, y, color, count = 10) {
      for (let i = 0; i < count; i++) {
        this.particles.push({
          x,
          y,
          vx: (Math.random() - 0.5) * 2.8,
          vy: (Math.random() - 0.8) * 2.5,
          life: 22 + Math.floor(Math.random() * 14),
          color
        });
      }
    }

    spawnText(x, y, text, color) {
      this.texts.push({ x, y, text, color, life: 42 });
    }

    _drawBg() {
      const ctx = this.ctx;
      // Sky
      ctx.fillStyle = '#0b1021';
      ctx.fillRect(0, 0, W, FLOOR_Y);

      // Stars
      for (const s of this.stars) {
        const blink = ((this.tick >> 4) + s.p) % 4 === 0;
        ctx.fillStyle = blink ? '#94a3b8' : '#334155';
        ctx.fillRect(s.x, s.y, 1, 1);
      }

      // Pixel Moon
      ctx.fillStyle = '#fef08a';
      ctx.fillRect(194, 12, 12, 12);
      ctx.fillStyle = '#0b1021';
      ctx.fillRect(199, 12, 7, 7);

      // Distant castle silhouettes
      ctx.fillStyle = '#151e36';
      ctx.fillRect(10, 44, 24, 42);
      ctx.fillRect(8, 40, 6, 4);
      ctx.fillRect(20, 40, 6, 4);
      ctx.fillRect(30, 40, 6, 4);

      ctx.fillRect(W - 34, 44, 24, 42);
      ctx.fillRect(W - 36, 40, 6, 4);
      ctx.fillRect(W - 24, 40, 6, 4);
      ctx.fillRect(W - 14, 40, 6, 4);

      // Torches
      const flame = (this.tick >> 2) % 2;
      for (const tx of [22, W - 24]) {
        ctx.fillStyle = '#78350f';
        ctx.fillRect(tx, 60, 2, 7);
        ctx.fillStyle = '#f97316';
        ctx.fillRect(tx - 1, 56 - flame, 4, 4);
        ctx.fillStyle = '#fde047';
        ctx.fillRect(tx, 57 - flame, 2, 2);
      }

      // Stone floor
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(0, FLOOR_Y, W, H - FLOOR_Y);
      ctx.fillStyle = '#334155';
      ctx.fillRect(0, FLOOR_Y, W, 2);
      for (let x = 0; x < W; x += 16) {
        ctx.fillRect(x, FLOOR_Y + 8, 12, 1);
        ctx.fillRect(x + 8, FLOOR_Y + 16, 12, 1);
      }
    }

    _drawFighter(side, fighter) {
      const ctx = this.ctx;
      const sprite = SPRITES[fighter.hero] || SPRITES.mage;
      const scale = 2;
      const w = 12 * scale;
      const h = 14 * scale;

      let x = side === 'left' ? 32 : W - 32 - w;
      let y = FLOOR_Y - h;

      // Shadow on floor
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.fillRect(x + 2, FLOOR_Y - 1, w - 4, 3);

      // Animation offsets
      if (fighter.state === 'idle') {
        y += Math.floor(Math.sin(this.tick * 0.1) * 1.2);
      } else if (fighter.state === 'attack') {
        x += side === 'left' ? 6 : -6;
      } else if (fighter.state === 'hit') {
        x += side === 'left' ? -4 : 4;
      } else if (fighter.state === 'ko') {
        y += 10;
      }

      const flashWhite = fighter.state === 'hit' && (this.tick % 4 < 2);

      for (let row = 0; row < sprite.length; row++) {
        const line = sprite[row];
        for (let col = 0; col < line.length; col++) {
          const ch = line[col];
          if (ch === '.') continue;
          ctx.fillStyle = flashWhite ? '#ffffff' : (PALETTES[ch] || '#fff');
          const drawCol = side === 'left' ? col : (line.length - 1 - col);
          ctx.fillRect(x + drawCol * scale, y + row * scale, scale, scale);
        }
      }

      // Weapon pixel accent
      if (fighter.state !== 'ko') {
        const wx = side === 'left' ? x + w + 1 : x - 3;
        ctx.fillStyle = HERO_COLORS[fighter.hero] || '#fbbf24';
        ctx.fillRect(wx, y + 10, 2, 12);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(wx, y + 8, 2, 2);
      }

      // Pixel shield
      if (fighter.shield > 0) {
        const sx = side === 'left' ? x + w + 4 : x - 7;
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(sx, y + 2, 3, h - 4);
        ctx.fillStyle = '#bae6fd';
        ctx.fillRect(sx + 1, y + 4, 1, h - 8);
      }
    }

    _updateAndDraw() {
      const ctx = this.ctx;
      this.tick++;

      // Update fighter timers (~16ms per frame)
      for (const f of [this.left, this.right]) {
        if (f.timer > 0) {
          f.timer -= 16;
          if (f.timer <= 0 && f.state !== 'ko') f.state = 'idle';
        }
        if (f.shield > 0) f.shield -= 16;
      }

      this._drawBg();
      this._drawFighter('left', this.left);
      this._drawFighter('right', this.right);

      // Projectiles
      for (let i = this.projectiles.length - 1; i >= 0; i--) {
        const p = this.projectiles[i];
        p.x += p.dir * p.speed;
        // Trail
        ctx.fillStyle = 'rgba(255,255,255,0.45)';
        ctx.fillRect(Math.round(p.x - p.dir * 5), p.y + 1, 4, 2);
        // Core
        ctx.fillStyle = p.color;
        ctx.fillRect(Math.round(p.x), p.y, 6, 4);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(Math.round(p.x + (p.dir > 0 ? 3 : 1)), p.y + 1, 2, 2);

        const hit = p.dir > 0 ? p.x >= p.targetX : p.x <= p.targetX;
        if (hit) {
          this.spawnBurst(p.targetX, p.y + 2, p.color, 12);
          this.projectiles.splice(i, 1);
          if (p.onImpact) p.onImpact();
        }
      }

      // Particles
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const pt = this.particles[i];
        pt.x += pt.vx;
        pt.y += pt.vy;
        pt.vy += 0.12;
        pt.life--;
        ctx.fillStyle = pt.color;
        ctx.fillRect(Math.round(pt.x), Math.round(pt.y), 2, 2);
        if (pt.life <= 0) this.particles.splice(i, 1);
      }

      // Floating damage texts
      ctx.font = 'bold 8px monospace';
      ctx.textAlign = 'center';
      for (let i = this.texts.length - 1; i >= 0; i--) {
        const t = this.texts[i];
        t.y -= 0.35;
        t.life--;
        ctx.fillStyle = '#000000';
        ctx.fillText(t.text, Math.round(t.x) + 1, Math.round(t.y) + 1);
        ctx.fillStyle = t.color;
        ctx.fillText(t.text, Math.round(t.x), Math.round(t.y));
        if (t.life <= 0) this.texts.splice(i, 1);
      }
    }

    _loop() {
      this._updateAndDraw();
      requestAnimationFrame(() => this._loop());
    }
  }

  window.PixelArena = PixelArena;
})();
