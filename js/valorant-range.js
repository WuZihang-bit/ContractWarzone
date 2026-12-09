/* ==========================================================================
   ContractWarzone · Valorant Practice Range Module
   作者：yuan · 许可：MIT（见仓库根目录 LICENSE，引用或转载请保留本署名）
   Supports: 自由靶场 (F1), 50击杀 (F2), 100击杀 (F3), 30秒速射 (F4), 实战对枪 (F5)
   Toggles:  移动靶横移 (F6), 重甲150/无甲100 (F7), 无限弹药技能 (F8)
   ========================================================================== */
(function () {
  "use strict";

  const MODES = [
    { id: "free", key: "F1", label: "自由靶场" },
    { id: "elim50", key: "F2", label: "50击杀挑战" },
    { id: "elim100", key: "F3", label: "100击杀挑战" },
    { id: "speed30", key: "F4", label: "30秒速射" },
    { id: "combat", key: "F5", label: "实战对枪" },
  ];

  const state = {
    active: false,
    mode: "free",
    strafe: false,
    armor: true,
    inf: true,
    gallery: null,
    kills: 0,
    shots: 0,
    hits: 0,
    headshots: 0,
    timer: 0,
    challengeState: "idle", // idle | ready | running | done
    spawnedCount: 0,
    activeBotIdx: 0,
    nextSpawnT: 0,
    lastHit: "待命",
    game: null,
    panel: null,
    _keysBound: false,
    _lastUiTick: 0,
  };

  function dirFromYaw(yaw) {
    return { x: -Math.sin(yaw), z: -Math.cos(yaw) };
  }

  function rightFromYaw(yaw) {
    return { x: Math.cos(yaw), z: -Math.sin(yaw) };
  }

  function isLineClear(physics, px, py, pz, tx, ty, tz) {
    const dx = tx - px;
    const dz = tz - pz;
    const dist = Math.hypot(dx, dz);
    if (dist < 2.5) return false;
    const inv = 1 / dist;
    const eyeY = py + 1.55;
    // Check chest and head height lines of sight
    for (const targetY of [ty + 1.05, ty + 1.58]) {
      const dy = (targetY - eyeY) * inv;
      const len = Math.hypot(dx, targetY - eyeY, dz);
      const hit = physics.raycast(px, eyeY, pz, dx * inv, dy, dz * inv, len, true);
      if (hit) return false;
    }
    return true;
  }

  function scanSlotsFromOrigin(physics, px, py, pz, yaw) {
    const fwd = dirFromYaw(yaw);
    const right = rightFromYaw(yaw);
    const slots = [];
    for (let d = 7.5; d <= 21.5; d += 2.2) {
      for (let lat = -8.0; lat <= 8.0; lat += 2.0) {
        const tx = px + fwd.x * d + right.x * lat;
        const tz = pz + fwd.z * d + right.z * lat;
        const gy = physics.groundHeight(tx, tz, py + 0.8, 0.38);
        if (!Number.isFinite(gy) || Math.abs(gy - py) > 0.65) continue;
        if (isLineClear(physics, px, py, pz, tx, gy, tz)) {
          slots.push({ x: tx, z: tz, y: gy });
        }
      }
    }
    return slots;
  }

  function computeGallery(game) {
    const physics = game.physics;
    const match = game.match;
    const player = match && match.player;
    const curMap = game.settings && game.settings.map;

    // Fast curated courtyard for Ascent (wide open attacker spawn courtyard)
    if (curMap === "ascent") {
      const px = -19.5;
      const pz = 53.5;
      const py = physics.groundHeight(px, pz, 2.0, 0.38) || 0;
      const slots = [];
      for (let z = 38.0; z <= 47.5; z += 1.9) {
        for (let x = -27.5; x <= -11.5; x += 2.0) {
          const gy = physics.groundHeight(x, z, py + 0.8, 0.38);
          if (!Number.isFinite(gy) || Math.abs(gy - py) > 0.65) continue;
          if (isLineClear(physics, px, py, pz, x, gy, z)) {
            slots.push({ x, z, y: gy });
          }
        }
      }
      if (slots.length >= 6) {
        return { px, pz, py, yaw: 0, slots };
      }
    }

    // General gallery finder across all 12 maps
    const candidates = [];
    if (player) candidates.push({ x: player.pos.x, z: player.pos.z });
    const world = game.world;
    if (world && Array.isArray(world.zones)) {
      for (const z of world.zones) {
        if (!z || !z.rect) continue;
        const [x0, z0, x1, z1] = z.rect;
        const cx = (x0 + x1) * 0.5;
        const cz = (z0 + z1) * 0.5;
        candidates.push({ x: cx, z: cz });
        candidates.push({ x: x0 + 2, z: cz });
        candidates.push({ x: x1 - 2, z: cz });
        candidates.push({ x: cx, z: z0 + 2 });
        candidates.push({ x: cx, z: z1 - 2 });
      }
    }

    let best = null;
    const yaws = [0, Math.PI * 0.5, Math.PI, -Math.PI * 0.5];
    for (const c of candidates) {
      const py = physics.groundHeight(c.x, c.z, 2.0, 0.38);
      if (!Number.isFinite(py) || py < -5) continue;
      for (const yaw of yaws) {
        const slots = scanSlotsFromOrigin(physics, c.x, py, c.z, yaw);
        if (!best || slots.length > best.slots.length) {
          best = { px: c.x, pz: c.z, py, yaw, slots };
        }
        if (best.slots.length >= 28) return best;
      }
    }

    if (best && best.slots.length >= 1) return best;

    // Last-resort fallback directly in front of player spawn
    const fx = player ? player.pos.x : 0;
    const fz = player ? player.pos.z : 18;
    const slots = [];
    for (let i = -2; i <= 3; i++) {
      slots.push({ x: fx + i * 2.4, z: fz - 10, y: 0 });
    }
    return { px: fx, pz: fz, py: 0, yaw: 0, slots };
  }

  function getTargetBots(match) {
    if (!match) return [];
    return match.actors.filter((a) => a !== match.player && a.team !== match.playerTeam);
  }

  function hideBot(bot) {
    if (!bot) return;
    bot.alive = false;
    bot.hp = 0;
    bot.shield = 0;
    bot.pos.y = -50;
    if (bot.char) {
      bot.char.setHidden(true);
      bot.char.setOutline(false);
    }
  }

  function spawnTarget(bot, avoidOthers = true) {
    const g = state.gallery;
    const match = state.game && state.game.match;
    if (!bot || !g || !g.slots.length) return;

    const others = avoidOthers && match ? getTargetBots(match).filter((b) => b !== bot && b.alive) : [];
    let chosen = g.slots[Math.floor(Math.random() * g.slots.length)];

    for (let attempt = 0; attempt < 24; attempt++) {
      const cand = g.slots[Math.floor(Math.random() * g.slots.length)];
      const tooClose = others.some((o) => Math.hypot(o.pos.x - cand.x, o.pos.z - cand.z) < 1.6);
      if (!tooClose) {
        chosen = cand;
        break;
      }
    }

    bot.spawn(chosen.x, chosen.z, g.yaw + Math.PI);
    bot.hp = 100;
    bot.shield = state.armor ? 50 : 0;
    bot.strafeDir = Math.random() < 0.5 ? 1 : -1;
    bot.strafeOrigin = { x: chosen.x, z: chosen.z };
    bot.popTimer = 1.35;
    bot._rT = 0;

    if (state.mode === "combat") {
      bot.slots[0] = null;
      bot.slots[1] = null;
      bot.give(Math.random() < 0.5 ? "vandal" : "phantom");
      bot.cur = 0;
      if (bot.bot && bot.bot.reset) bot.bot.reset();
    } else {
      bot.slots[0] = null;
      bot.give("classic");
      bot.cur = 1;
    }

    if (bot.char) {
      bot.char.setHidden(false);
      bot.char.setOutline(true);
      bot.syncChar(0.016);
    }
  }

  function resetStats(challengeState = "ready") {
    state.kills = 0;
    state.shots = 0;
    state.hits = 0;
    state.headshots = 0;
    state.timer = 0;
    state.challengeState = challengeState;
    state.spawnedCount = 0;
    state.nextSpawnT = 0;
    state.lastHit = "待命";
  }

  function setupPlayerLoadout(game) {
    const match = game.match;
    const p = match && match.player;
    if (!p || !state.gallery) return;
    p.spawn(state.gallery.px, state.gallery.pz, state.gallery.yaw);
    p.slots[0] = null;
    p.slots[1] = null;
    p.give("vandal");
    p.give("sheriff");
    p.cur = 0;
    p.char.setGun("vandal", game.skinFor("vandal"));
    if (game.player && game.player.refreshViewModel) game.player.refreshViewModel(true);
    p.hp = 100;
    p.shield = 50;
    p.credits = 9000;
    p.ult = p.ultMax;
    if (game.player) game.player.camY = p.eyeY();
  }

  function ensurePanel(game) {
    const hud = document.getElementById("hud");
    if (!hud) return null;
    let panel = document.getElementById("rangePanel");
    if (!panel) {
      panel = document.createElement("div");
      panel.id = "rangePanel";
      panel.className = "range-panel hidden";
      panel.innerHTML = `
        <div class="rp-modes">
          ${MODES.map((m) => `<button type="button" class="rp-btn" data-mode="${m.id}"><span>${m.label}</span><small>${m.key}</small></button>`).join("")}
        </div>
        <div class="rp-toggles">
          <button type="button" class="rp-tog" id="rpStrafe">移动靶: 静止 <small>F6</small></button>
          <button type="button" class="rp-tog on" id="rpArmor">靶甲: 150重甲 <small>F7</small></button>
          <button type="button" class="rp-tog on" id="rpInf">无限续航: 开 <small>F8</small></button>
        </div>
        <div class="rp-stats">
          <div class="rp-stat"><span class="k">击杀</span><b class="num" id="rpKills">0</b></div>
          <div class="rp-stat"><span class="k">用时</span><b class="num" id="rpTime">0.00s</b></div>
          <div class="rp-stat"><span class="k">爆头率</span><b class="num" id="rpHs">0%</b></div>
          <div class="rp-stat wide"><span class="k">最近命中</span><b id="rpHit">待命</b></div>
        </div>
      `;
      hud.appendChild(panel);

      panel.addEventListener("mousedown", (e) => e.stopPropagation());
      panel.addEventListener("click", (e) => {
        e.stopPropagation();
        const modeBtn = e.target.closest("[data-mode]");
        if (modeBtn) {
          setMode(modeBtn.dataset.mode);
          return;
        }
        if (e.target.closest("#rpStrafe")) toggleStrafe();
        else if (e.target.closest("#rpArmor")) toggleArmor();
        else if (e.target.closest("#rpInf")) toggleInf();
      });
    }
    state.panel = panel;
    return panel;
  }

  function renderPanel() {
    const p = state.panel;
    if (!p) return;
    const isRange = !!(state.game && state.game.state === "playing" && state.game.match && state.game.match.mode === "range");
    p.classList.toggle("hidden", !isRange);
    if (!isRange) return;

    for (const b of p.querySelectorAll("[data-mode]")) {
      b.classList.toggle("on", b.dataset.mode === state.mode);
    }

    const sBtn = document.getElementById("rpStrafe");
    const aBtn = document.getElementById("rpArmor");
    const iBtn = document.getElementById("rpInf");
    if (sBtn) {
      sBtn.classList.toggle("on", state.strafe);
      sBtn.innerHTML = `移动靶: ${state.strafe ? "横移" : "静止"} <small>F6</small>`;
    }
    if (aBtn) {
      aBtn.classList.toggle("on", state.armor);
      aBtn.innerHTML = `靶甲: ${state.armor ? "150重甲" : "100无甲"} <small>F7</small>`;
    }
    if (iBtn) {
      iBtn.classList.toggle("on", state.inf);
      iBtn.innerHTML = `无限续航: ${state.inf ? "开" : "关"} <small>F8</small>`;
    }

    const kEl = document.getElementById("rpKills");
    const tEl = document.getElementById("rpTime");
    const hEl = document.getElementById("rpHs");
    const lEl = document.getElementById("rpHit");

    if (kEl) {
      if (state.mode === "elim50") kEl.textContent = `${state.kills} / 50`;
      else if (state.mode === "elim100") kEl.textContent = `${state.kills} / 100`;
      else if (state.mode === "speed30") kEl.textContent = `${state.kills} / 30`;
      else kEl.textContent = String(state.kills);
    }
    if (tEl) tEl.textContent = `${state.timer.toFixed(2)}s`;
    if (hEl) {
      const pct = state.hits > 0 ? Math.round((state.headshots / state.hits) * 100) : 0;
      hEl.textContent = `${pct}%`;
    }
    if (lEl) lEl.textContent = state.lastHit;
  }

  function setMode(mode) {
    const game = state.game;
    const match = game && game.match;
    if (!game || !match || match.mode !== "range") return;

    state.mode = mode;
    const bots = getTargetBots(match);

    if (mode === "free") {
      resetStats("running");
      for (const b of bots) spawnTarget(b, true);
      game.hud.announce("自由靶场", "6 个目标同时刷新 · 按 B 自由换枪 · F1-F8 切换模式", "info");
    } else if (mode === "elim50" || mode === "elim100") {
      const target = mode === "elim50" ? 50 : 100;
      resetStats("ready");
      bots.forEach((b, idx) => (idx === 0 ? spawnTarget(b, false) : hideBot(b)));
      state.activeBotIdx = 0;
      game.hud.announce(`${target} 击杀计时`, "击杀第一个靶子后开始计时", "info");
    } else if (mode === "speed30") {
      resetStats("running");
      state.spawnedCount = 1;
      bots.forEach((b, idx) => (idx === 0 ? spawnTarget(b, false) : hideBot(b)));
      state.activeBotIdx = 0;
      game.hud.announce("30 秒极限速射", "共 30 个瞬时靶，每个停留 1.35 秒", "info");
    } else if (mode === "combat") {
      resetStats("running");
      for (const b of bots) spawnTarget(b, true);
      if (match.player && !match.player.hasSpike) match.player.giveSpike();
      game.hud.announce("实战对枪模式", "机器人会还击 · 支持练习拆装包（按 F 装包）", "atk");
    }
    renderPanel();
  }

  function toggleStrafe() {
    state.strafe = !state.strafe;
    if (state.game && state.game.hud) {
      state.game.hud.toast(`移动靶已切换为：${state.strafe ? "左右横移" : "静止靶"}`, 1.4);
    }
    renderPanel();
  }

  function toggleArmor() {
    state.armor = !state.armor;
    const match = state.game && state.game.match;
    if (match) {
      for (const b of getTargetBots(match)) {
        if (b.alive) b.shield = state.armor ? 50 : 0;
      }
    }
    if (state.game && state.game.hud) {
      state.game.hud.toast(`靶标护甲已切换为：${state.armor ? "150 生命（含重甲）" : "100 生命（无甲）"}`, 1.4);
    }
    renderPanel();
  }

  function toggleInf() {
    state.inf = !state.inf;
    if (state.game && state.game.hud) {
      state.game.hud.toast(`无限弹药与技能：${state.inf ? "开启" : "关闭"}`, 1.4);
    }
    renderPanel();
  }

  function bindKeys() {
    if (state._keysBound) return;
    state._keysBound = true;
    window.addEventListener("keydown", (e) => {
      const g = state.game;
      if (!g || g.state !== "playing" || !g.match || g.match.mode !== "range") return;
      const map = {
        F1: () => setMode("free"),
        F2: () => setMode("elim50"),
        F3: () => setMode("elim100"),
        F4: () => setMode("speed30"),
        F5: () => setMode("combat"),
        F6: toggleStrafe,
        F7: toggleArmor,
        F8: toggleInf,
      };
      if (map[e.code]) {
        e.preventDefault();
        map[e.code]();
      }
    });
  }

  function init(game) {
    state.game = game;
    state.active = true;
    state.gallery = computeGallery(game);
    ensurePanel(game);
    bindKeys();
    setupPlayerLoadout(game);
    setMode("free");
  }

  function tick(dt, game) {
    if (!game || !game.match || game.match.mode !== "range") {
      if (state.panel) state.panel.classList.add("hidden");
      return;
    }
    state.game = game;
    const match = game.match;
    const player = match.player;
    const bots = getTargetBots(match);
    const g = state.gallery;

    if (state.panel && state.panel.classList.contains("hidden")) renderPanel();

    // Infinite ammo, credits, abilities, and health (outside combat)
    if (player && state.inf) {
      player.credits = 9000;
      if (state.mode !== "combat") {
        player.hp = 100;
        player.shield = 50;
      }
      const w = player.weapon();
      if (w && w.def && !w.def.melee && !w.def.spike) {
        w.reserve = w.def.reserve;
      }
      player.ult = player.ultMax;
      for (const k of ["c", "q", "e"]) {
        const st = player.abilityState[k];
        if (st) {
          st.charges = Math.max(st.charges, 1);
          st.cd = 0;
          st.recharge = 0;
        }
      }
    }

    if (state.mode === "combat") {
      for (const b of game.bots) b.update(dt);
      for (const b of bots) {
        if (!b.alive) {
          b._rT = (b._rT || 0) + dt;
          if (b._rT > 2.0) spawnTarget(b, true);
        }
      }
      if (player && !player.alive) {
        player._respawnRangeT = (player._respawnRangeT || 0) + dt;
        if (player._respawnRangeT > 1.5) {
          player._respawnRangeT = 0;
          setupPlayerLoadout(game);
          if (game.player && game.player.onRevive) game.player.onRevive();
        }
      }
    } else {
      // Target gallery modes: free / elim50 / elim100 / speed30
      if (state.challengeState === "running") {
        state.timer += dt;
      }

      if (state.mode === "free") {
        for (const b of bots) {
          if (!b.alive) {
            b._rT = (b._rT || 0) + dt;
            if (b._rT > 0.42) spawnTarget(b, true);
          }
        }
      } else if (state.mode === "speed30" && state.challengeState === "running") {
        const active = bots[state.activeBotIdx];
        if (active && active.alive) {
          active.popTimer -= dt;
          if (active.popTimer <= 0) {
            hideBot(active);
            state.nextSpawnT = 0.22;
          }
        } else if (state.nextSpawnT > 0) {
          state.nextSpawnT -= dt;
          if (state.nextSpawnT <= 0) {
            if (state.spawnedCount >= 30) {
              state.challengeState = "done";
              const pct = state.hits > 0 ? Math.round((state.headshots / state.hits) * 100) : 0;
              game.audio.play("match_win", { vol: 0.8 });
              game.hud.announce("速射挑战完成", `命中 ${state.kills} / 30 · 爆头率 ${pct}%`, "win");
            } else {
              state.spawnedCount++;
              spawnTarget(bots[state.activeBotIdx], false);
            }
          }
        }
      }

      // Face player and apply optional lateral strafe
      const right = g ? rightFromYaw(g.yaw) : { x: 1, z: 0 };
      for (const b of bots) {
        if (!b.alive) {
          b.syncChar(dt);
          continue;
        }
        if (player) {
          b.yaw = Math.atan2(-(player.pos.x - b.pos.x), -(player.pos.z - b.pos.z));
        }
        if (state.strafe) {
          const speed = 3.4;
          b.vel.x = right.x * speed * (b.strafeDir || 1);
          b.vel.z = right.z * speed * (b.strafeDir || 1);
          b.vel.y -= 18 * dt;
          game.physics.moveActor(b, dt);
          if (b.strafeOrigin) {
            const off = (b.pos.x - b.strafeOrigin.x) * right.x + (b.pos.z - b.strafeOrigin.z) * right.z;
            if (Math.abs(off) > 2.2) {
              b.strafeDir = -(b.strafeDir || 1);
            }
          }
        } else {
          b.vel.x = 0;
          b.vel.z = 0;
          b.move(dt);
        }
        b.syncChar(dt);
      }
    }

    state._lastUiTick += dt;
    if (state._lastUiTick >= 0.08) {
      state._lastUiTick = 0;
      renderPanel();
    }
  }

  function onShot(game, actor) {
    if (!game || !game.match || game.match.mode !== "range" || !actor.isPlayer) return;
    state.shots++;
  }

  function onDamage(victim, attacker, dmg, info) {
    if (!attacker || !attacker.isPlayer || victim === attacker) return;
    state.hits++;
    if (info && info.head) state.headshots++;
    const dist = info && info.dist ? info.dist.toFixed(1) : Math.hypot(victim.pos.x - attacker.pos.x, victim.pos.z - attacker.pos.z).toFixed(1);
    const kind = info && info.head ? "爆头" : "命中";
    state.lastHit = `${dist}m · ${kind} ${Math.round(dmg)}`;
    renderPanel();
  }

  function onKill(victim, attacker, info) {
    const game = state.game;
    const match = game && game.match;
    if (!game || !match || match.mode !== "range") return;
    if (!attacker || !attacker.isPlayer || victim === attacker) return;

    state.kills++;
    const w = attacker.weapon();
    if (state.inf && w && w.def && !w.def.melee && (state.mode === "elim50" || state.mode === "elim100" || state.mode === "speed30")) {
      w.ammo = w.def.mag;
    }

    const bots = getTargetBots(match);
    if (state.mode === "elim50" || state.mode === "elim100") {
      const target = state.mode === "elim50" ? 50 : 100;
      if (state.challengeState === "ready") {
        state.challengeState = "running";
        state.timer = 0;
      }
      if (state.kills >= target) {
        state.challengeState = "done";
        hideBot(victim);
        const pct = state.hits > 0 ? Math.round((state.headshots / state.hits) * 100) : 0;
        game.audio.play("match_win", { vol: 0.85 });
        game.hud.announce(`${target} 击杀完成！`, `用时 ${state.timer.toFixed(2)}s · 爆头率 ${pct}%`, "win");
      } else {
        spawnTarget(bots[state.activeBotIdx], false);
      }
    } else if (state.mode === "speed30" && state.challengeState === "running") {
      hideBot(victim);
      state.nextSpawnT = 0.2;
    }
    renderPanel();
  }

  window.__CW_RANGE = {
    init,
    tick,
    onShot,
    onDamage,
    onKill,
    setMode,
    toggleStrafe,
    toggleArmor,
    toggleInf,
    getState: () => state,
  };
})();
