// Autonomous Pixel Duel Engine (works inside Free4Talk via postMessage OR offline vs Bot)
(function () {
  const MAX_HP = 100;
  const BASE_DMG = 20;
  const BLOCK_WINDOW_MS = 950;

  // Minimal 8-bit chiptune SFX (auto-muted when F4T DISPLAY_MODE === 'MINIMIZED')
  class PixelAudio {
    constructor() {
      this.ctx = null;
      this.muted = false;
      this.minimized = false;
    }

    _beep(freq, dur, type = 'square', vol = 0.08) {
      if (this.muted || this.minimized) return;
      try {
        if (!this.ctx) {
          const AC = window.AudioContext || window.webkitAudioContext;
          if (AC) this.ctx = new AC();
        }
        if (!this.ctx) return;
        if (this.ctx.state === 'suspended') this.ctx.resume();
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, this.ctx.currentTime);
        gain.gain.setValueAtTime(vol, this.ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + dur);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start();
        osc.stop(this.ctx.currentTime + dur);
      } catch (e) {}
    }

    cast() { this._beep(520, 0.11, 'square'); setTimeout(() => this._beep(760, 0.1, 'square'), 50); }
    hit() { this._beep(140, 0.16, 'sawtooth', 0.1); }
    block() { this._beep(360, 0.1, 'triangle'); setTimeout(() => this._beep(540, 0.12, 'triangle'), 60); }
    wrong() { this._beep(170, 0.18, 'sawtooth', 0.07); }
    win() { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => this._beep(f, 0.14, 'square'), i * 90)); }
  }

  const audio = new PixelAudio();
  let arena = null;
  let botTimer = null;
  let qTimeout = null;
  let flightTimer = null;

  const state = {
    mode: 'LOBBY', // LOBBY | FIGHT | END
    offline: !window.F4TBridge.inF4T,
    myHero: 'mage',
    oppHero: 'shadow',
    oppId: 'bot',
    hp: { left: MAX_HP, right: MAX_HP },
    wins: { left: 0, right: 0 },
    round: 1,
    currentQ: null,
    qStartAt: 0,
    answered: { left: false, right: false },
    firstHit: null // { side, dmg, mult }
  };

  const $ = (id) => document.getElementById(id);

  function shuffleQuestion(raw) {
    const indices = raw.o.map((_, i) => i);
    for (let i = indices.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [indices[i], indices[j]] = [indices[j], indices[i]];
    }
    return {
      p: raw.p,
      o: indices.map((i) => raw.o[i]),
      c: indices.indexOf(raw.c)
    };
  }

  function updateHUD() {
    $('hp-left-fill').style.width = `${Math.max(0, state.hp.left)}%`;
    $('hp-right-fill').style.width = `${Math.max(0, state.hp.right)}%`;
    $('hp-left-text').textContent = `${Math.max(0, state.hp.left)} HP`;
    $('hp-right-text').textContent = `${Math.max(0, state.hp.right)} HP`;
    $('score-text').textContent = `R${state.round} • ${state.wins.left} : ${state.wins.right}`;
  }

  function renderProfileFrames() {
    const bridge = window.F4TBridge;
    if (bridge.inF4T) {
      $('left-name-slot').innerHTML = `<iframe class="f4t-name" src="${bridge.profileUrl('name', bridge.me.id)}" sandbox="allow-scripts allow-same-origin"></iframe>`;
      if (state.oppId && state.oppId !== 'bot') {
        $('right-name-slot').innerHTML = `<iframe class="f4t-name" src="${bridge.profileUrl('name', state.oppId)}" sandbox="allow-scripts allow-same-origin"></iframe>`;
      } else {
        $('right-name-slot').textContent = 'WAITING...';
      }
    } else {
      $('left-name-slot').textContent = 'YOU (LOCAL)';
      $('right-name-slot').textContent = 'PIXEL BOT';
    }
  }

  function renderLobby() {
    const bridge = window.F4TBridge;
    const guests = bridge.participants.filter((p) => p.id !== bridge.me.id);
    const statusEl = $('lobby-status');
    const startBtn = $('btn-start-match');

    if (!bridge.inF4T) {
      statusEl.textContent = 'Offline Preview Mode (vs Pixel Bot)';
      startBtn.disabled = false;
      startBtn.textContent = 'START BOT DUEL';
      return;
    }

    if (guests.length === 0) {
      statusEl.textContent = `Connected (${bridge.me.role}). Waiting for another player in the room to open the app...`;
      startBtn.disabled = !bridge.isOwner();
      startBtn.textContent = bridge.isOwner() ? 'PRACTICE VS BOT' : 'WAITING FOR OWNER...';
      state.oppId = 'bot';
    } else {
      state.oppId = guests[0].id;
      statusEl.textContent = `Players in app: ${bridge.participants.length}. Opponent ready!`;
      startBtn.disabled = !bridge.isOwner();
      startBtn.textContent = bridge.isOwner() ? 'START 1v1 DUEL' : 'WAITING FOR OWNER...';
    }
    renderProfileFrames();
  }

  function showQuestion(q) {
    clearTimeout(botTimer);
    clearTimeout(qTimeout);
    clearTimeout(flightTimer);

    state.currentQ = q;
    state.qStartAt = Date.now();
    state.answered = { left: false, right: false };
    state.firstHit = null;

    $('q-prompt').textContent = q.p;
    const box = $('q-options');
    box.innerHTML = '';

    q.o.forEach((opt, idx) => {
      const btn = document.createElement('button');
      btn.className = 'opt-btn';
      btn.textContent = opt;
      btn.onclick = () => submitLocalAnswer(idx, btn);
      box.appendChild(btn);
    });

    // Bot AI when playing solo/practice
    if (state.oppId === 'bot' && (state.offline || window.F4TBridge.isOwner())) {
      const delay = 2200 + Math.random() * 2400;
      botTimer = setTimeout(() => {
        if (state.mode !== 'FIGHT' || state.answered.right) return;
        const botCorrect = Math.random() < 0.72;
        const pick = botCorrect ? q.c : (q.c + 1) % q.o.length;
        handleAnswer('right', pick, delay);
      }, delay);
    }

    // Question timeout
    if (state.offline || window.F4TBridge.isOwner()) {
      qTimeout = setTimeout(() => {
        if (state.mode === 'FIGHT' && !state.firstHit) {
          nextQuestion();
        }
      }, 12000);
    }
  }

  function submitLocalAnswer(idx, btn) {
    if (state.mode !== 'FIGHT' || state.answered.left) return;
    const elapsed = Date.now() - state.qStartAt;
    const buttons = document.querySelectorAll('.opt-btn');
    buttons.forEach((b) => (b.disabled = true));

    if (window.F4TBridge.inF4T && !window.F4TBridge.isOwner()) {
      state.answered.left = true;
      btn.classList.add('selected');
      window.F4TBridge.send(
        window.F4TBridge.participants.find((p) => p.role === 'OWNER')?.id,
        { type: 'ANS', idx, elapsed },
        'TCP'
      );
      return;
    }

    handleAnswer('left', idx, elapsed);
  }

  function handleAnswer(side, idx, elapsedMs) {
    if (state.answered[side] || !state.currentQ) return;
    state.answered[side] = true;
    const isCorrect = idx === state.currentQ.c;

    // Visual feedback for local player
    if (side === 'left') {
      const btns = document.querySelectorAll('.opt-btn');
      if (btns[idx]) btns[idx].classList.add(isCorrect ? 'correct' : 'wrong');
      if (!isCorrect && btns[state.currentQ.c]) btns[state.currentQ.c].classList.add('correct');
      if (!isCorrect) audio.wrong();
    }

    if (!isCorrect) {
      if (state.answered.left && state.answered.right && !state.firstHit) {
        setTimeout(() => nextQuestion(), 900);
      }
      return;
    }

    // Correct answer!
    if (!state.firstHit) {
      const mult = Math.max(1.0, 2.0 - elapsedMs / 5000);
      const dmg = Math.round(BASE_DMG * mult);
      state.firstHit = { side, dmg };
      launchAttack(side, dmg, false);

      if (window.F4TBridge.inF4T && window.F4TBridge.isOwner()) {
        window.F4TBridge.broadcast({
          type: 'EVT',
          kind: 'CAST',
          caster: side === 'left' ? 'OWNER' : 'GUEST',
          dmg,
          correctIdx: state.currentQ.c
        });
      }

      flightTimer = setTimeout(() => finishQuestionCycle(), BLOCK_WINDOW_MS);
    } else if (state.firstHit.side !== side) {
      // Opponent blocked during projectile flight!
      const blockedDmg = Math.max(4, Math.round(state.firstHit.dmg * 0.25));
      state.firstHit.dmg = blockedDmg;
      state.firstHit.blocked = true;
      arena.triggerState(side, 'shield', 800);
      audio.block();

      if (window.F4TBridge.inF4T && window.F4TBridge.isOwner()) {
        window.F4TBridge.broadcast({
          type: 'EVT',
          kind: 'BLOCK',
          blocker: side === 'left' ? 'OWNER' : 'GUEST',
          dmg: blockedDmg
        });
      }
    }
  }

  function launchAttack(casterSide, dmg) {
    const targetSide = casterSide === 'left' ? 'right' : 'left';
    const hero = casterSide === 'left' ? state.myHero : state.oppHero;
    arena.triggerState(casterSide, 'attack', 380);
    audio.cast();

    arena.spawnProjectile(casterSide, hero, () => {
      const finalDmg = state.firstHit ? state.firstHit.dmg : dmg;
      const wasBlocked = state.firstHit && state.firstHit.blocked;
      state.hp[targetSide] = Math.max(0, state.hp[targetSide] - finalDmg);
      arena.triggerState(targetSide, state.hp[targetSide] <= 0 ? 'ko' : 'hit', 420);
      arena.spawnText(
        targetSide === 'left' ? 44 : 196,
        52,
        wasBlocked ? `BLOCK -${finalDmg}` : `-${finalDmg}`,
        wasBlocked ? '#38bdf8' : '#f43f5e'
      );
      audio.hit();
      updateHUD();
    });
  }

  function finishQuestionCycle() {
    if (state.mode !== 'FIGHT') return;
    if (state.hp.left <= 0 || state.hp.right <= 0) {
      const roundWinner = state.hp.left > 0 ? 'left' : 'right';
      state.wins[roundWinner]++;
      updateHUD();

      if (state.wins.left >= 2 || state.wins.right >= 2) {
        endMatch(roundWinner === 'left');
        return;
      }

      state.round++;
      state.hp = { left: MAX_HP, right: MAX_HP };
      arena.left.state = 'idle';
      arena.right.state = 'idle';
      updateHUD();
    }
    setTimeout(() => nextQuestion(), 650);
  }

  function nextQuestion() {
    if (state.mode !== 'FIGHT') return;
    if (window.F4TBridge.inF4T && !window.F4TBridge.isOwner()) return;
    const raw = window.F4T_QUESTIONS[Math.floor(Math.random() * window.F4T_QUESTIONS.length)];
    const q = shuffleQuestion(raw);
    showQuestion(q);

    if (window.F4TBridge.inF4T && window.F4TBridge.isOwner()) {
      // Do not send 'c' (correct answer) in advance
      window.F4TBridge.broadcast({
        type: 'Q',
        p: q.p,
        o: q.o,
        round: state.round,
        hp: state.hp,
        wins: state.wins
      });
    }
  }

  function startMatch() {
    state.mode = 'FIGHT';
    state.hp = { left: MAX_HP, right: MAX_HP };
    state.wins = { left: 0, right: 0 };
    state.round = 1;
    arena.left.state = 'idle';
    arena.right.state = 'idle';
    arena.setHeroes(state.myHero, state.oppHero);

    $('lobby-panel').classList.add('hidden');
    $('result-panel').classList.add('hidden');
    $('duel-panel').classList.remove('hidden');
    updateHUD();
    renderProfileFrames();

    if (window.F4TBridge.inF4T && window.F4TBridge.isOwner()) {
      window.F4TBridge.broadcast({
        type: 'START',
        ownerHero: state.myHero,
        guestHero: state.oppHero
      });
    }
    nextQuestion();
  }

  function endMatch(localWon) {
    state.mode = 'END';
    clearTimeout(botTimer);
    clearTimeout(qTimeout);
    clearTimeout(flightTimer);
    $('duel-panel').classList.add('hidden');
    $('result-panel').classList.remove('hidden');
    $('result-title').textContent = localWon ? 'VICTORY!' : 'DEFEAT!';
    if (localWon) audio.win();
  }

  function init() {
    arena = new window.PixelArena($('arena-canvas'));

    document.querySelectorAll('.hero-chip').forEach((btn) => {
      btn.onclick = () => {
        document.querySelectorAll('.hero-chip').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        state.myHero = btn.dataset.hero;
        arena.setHeroes(state.myHero, state.oppHero);
        if (window.F4TBridge.inF4T) {
          window.F4TBridge.broadcast({ type: 'HERO', hero: state.myHero }, 'UDP');
        }
      };
    });

    $('btn-start-match').onclick = startMatch;
    $('btn-rematch').onclick = () => {
      $('result-panel').classList.add('hidden');
      $('lobby-panel').classList.remove('hidden');
      state.mode = 'LOBBY';
      renderLobby();
    };
    $('btn-mute').onclick = () => {
      audio.muted = !audio.muted;
      $('btn-mute').textContent = audio.muted ? 'SFX: OFF' : 'SFX: ON';
    };

    const bridge = window.F4TBridge;
    bridge.on('ready', renderLobby);
    bridge.on('participants', renderLobby);
    bridge.on('displayMode', (mode) => {
      audio.minimized = mode === 'MINIMIZED';
    });

    bridge.on('message', ({ from, data }) => {
      if (!data || typeof data !== 'object') return;
      if (data.type === 'HERO') {
        state.oppHero = data.hero;
        arena.setHeroes(state.myHero, state.oppHero);
      } else if (data.type === 'START' && !bridge.isOwner()) {
        state.oppId = from;
        state.oppHero = data.ownerHero || 'mage';
        state.mode = 'FIGHT';
        state.hp = { left: MAX_HP, right: MAX_HP };
        state.wins = { left: 0, right: 0 };
        state.round = 1;
        arena.setHeroes(state.myHero, state.oppHero);
        $('lobby-panel').classList.add('hidden');
        $('result-panel').classList.add('hidden');
        $('duel-panel').classList.remove('hidden');
        updateHUD();
        renderProfileFrames();
      } else if (data.type === 'Q' && !bridge.isOwner()) {
        state.round = data.round;
        state.hp = { left: data.hp.right, right: data.hp.left };
        state.wins = { left: data.wins.right, right: data.wins.left };
        updateHUD();
        showQuestion({ p: data.p, o: data.o, c: -1 });
      } else if (data.type === 'ANS' && bridge.isOwner()) {
        handleAnswer('right', data.idx, data.elapsed);
      } else if (data.type === 'EVT' && !bridge.isOwner()) {
        if (data.kind === 'CAST') {
          const casterSide = data.caster === 'OWNER' ? 'right' : 'left';
          state.firstHit = { side: casterSide, dmg: data.dmg };
          launchAttack(casterSide, data.dmg);
          const btns = document.querySelectorAll('.opt-btn');
          if (btns[data.correctIdx]) btns[data.correctIdx].classList.add('correct');
          setTimeout(() => {
            if (state.hp.left <= 0 || state.hp.right <= 0) {
              const won = state.hp.left > 0;
              state.wins[won ? 'left' : 'right']++;
              if (state.wins.left >= 2 || state.wins.right >= 2) endMatch(won);
            }
          }, BLOCK_WINDOW_MS + 150);
        } else if (data.kind === 'BLOCK') {
          const blockerSide = data.blocker === 'OWNER' ? 'right' : 'left';
          if (state.firstHit) {
            state.firstHit.dmg = data.dmg;
            state.firstHit.blocked = true;
          }
          arena.triggerState(blockerSide, 'shield', 800);
          audio.block();
        }
      }
    });
  }

  window.addEventListener('DOMContentLoaded', init);
})();
