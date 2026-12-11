/* ==========================================================================
   ContractWarzone · Valorant Pixel-Tactical UI & Mechanics Enhancer
   作者：yuan · 许可：MIT（见仓库根目录 LICENSE，引用或转载请保留本署名）
   ========================================================================== */
(function () {
  "use strict";

  const PIXEL_KEY = "cw_pixel_art";
  const DYN_XHAIR_KEY = "cw_dyn_xhair";

  window.__CW_PIXEL_ART = localStorage.getItem(PIXEL_KEY) !== "0";
  window.__CW_DYN_XHAIR = localStorage.getItem(DYN_XHAIR_KEY) !== "0";

  function getSkipBuyState(g) {
    if (g && typeof g.getBuyReadyInfo === "function") return g.getBuyReadyInfo();
    const m = g && g.match;
    const ok = !!(g && g.state === "playing" && m && m.mode !== "range" && m.state === "buy" && !g.isNetMatch && !g.fromLobby);
    return { canSkip: ok, isOnline: false, myReady: false, readyCount: 0, totalHumans: 1 };
  }

  function skipBuyPhase() {
    const g = window.__game;
    if (!g) return false;
    if (typeof g.requestBuyReady === "function") return g.requestBuyReady();
    const st = getSkipBuyState(g);
    if (!st.canSkip) return false;
    if (g.hud && g.hud.buyOpen) g.hud.toggleBuy(false);
    g.match.timer = 0.01;
    return true;
  }

  function syncSkipButtonDOM(btn, st) {
    if (!btn) return;
    btn.classList.toggle("hidden", !st.canSkip);
    if (!st.canSkip) return;
    btn.classList.toggle("is-ready", !!st.myReady);
    const label =
      st.isOnline && st.totalHumans > 1
        ? st.myReady
          ? `✓ 已准备 (${st.readyCount}/${st.totalHumans}) · 等待全员 <small>N</small>`
          : `准备提前开战 (${st.readyCount}/${st.totalHumans}) <small>N</small>`
        : `跳过买枪 · 立即开战 <small>N</small>`;
    if (btn._lastHtml !== label) {
      btn._lastHtml = label;
      btn.innerHTML = label;
    }
  }

  // 角色分类颜色与像素特征
  const ROLE_META = {
    决斗: { en: "DUELIST", color: "#ff4655", visor: "#ffd27a" },
    先锋: { en: "INITIATOR", color: "#4cc9f0", visor: "#00f5d4" },
    控场: { en: "CONTROLLER", color: "#9d4edd", visor: "#c77dff" },
    哨卫: { en: "SENTINEL", color: "#00f5d4", visor: "#ffffff" },
  };

  function hashStr(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  // 生成 12x12 像素风特工头像 SVG（shape-rendering="crispEdges"）
  function makePixelAgentSVG(id, role, baseColor) {
    const meta = ROLE_META[role] || ROLE_META["决斗"];
    const c = baseColor || meta.color;
    const v = meta.visor;
    const h = hashStr(id || "agent");
    const hasHood = role === "控场" || (h & 3) === 0;
    const hasGoggles = role === "先锋" || (h & 4) !== 0;
    const hair = (h & 8) !== 0 ? "#1b2632" : "#e2e8f0";

    const rects = [];
    const px = (x, y, w, ht, fill) =>
      rects.push(`<rect x="${x}" y="${y}" width="${w}" height="${ht}" fill="${fill}"/>`);

    // 轮廓 / 兜帽 / 头发
    if (hasHood) {
      px(3, 1, 6, 1, c);
      px(2, 2, 8, 5, c);
      px(3, 2, 6, 5, "#151f2b");
    } else {
      px(3, 1, 6, 2, hair);
      px(2, 2, 8, 2, hair);
    }

    // 头部皮肤
    px(3, 3, 6, 4, "#f1c7a6");
    px(4, 6, 4, 1, "#d9a582");

    // 护目镜 / 战术目镜 / 眼睛
    if (hasGoggles) {
      px(3, 4, 6, 1, "#111922");
      px(3, 4, 2, 1, v);
      px(7, 4, 2, 1, v);
    } else {
      px(4, 4, 1, 1, "#111922");
      px(7, 4, 1, 1, "#111922");
      px(3, 4, 1, 1, v);
      px(8, 4, 1, 1, v);
    }

    // 面罩 / 领口
    if (role === "控场" || role === "哨卫") {
      px(3, 6, 6, 1, "#1c2a38");
    }

    // 肩甲与战术夹克
    px(2, 7, 8, 4, "#182430");
    px(3, 7, 6, 4, c);
    px(5, 7, 2, 4, "#101822");
    px(1, 8, 2, 3, "#243444");
    px(9, 8, 2, 3, "#243444");
    // 胸口能量徽记
    px(5, 8, 2, 1, v);

    return `<svg viewBox="0 0 12 12" shape-rendering="crispEdges" aria-hidden="true">${rects.join("")}</svg>`;
  }

  // 解析卡片上的特工角色与颜色
  function enhanceAgentSelect() {
    const grid = document.getElementById("agentGrid");
    const detail = document.getElementById("agentDetail");
    if (!grid || !detail) return;

    // 注入职能筛选栏
    let tabs = document.getElementById("roleTabs");
    if (!tabs) {
      tabs = document.createElement("div");
      tabs.id = "roleTabs";
      tabs.className = "role-tabs";
      const roles = [
        { k: "all", label: "全部特工" },
        { k: "决斗", label: "决斗 DUELIST" },
        { k: "先锋", label: "先锋 INITIATOR" },
        { k: "控场", label: "控场 CONTROLLER" },
        { k: "哨卫", label: "哨卫 SENTINEL" },
      ];
      tabs.innerHTML = roles
        .map((r, idx) => `<button type="button" class="role-tab ${idx === 0 ? "on" : ""}" data-role="${r.k}">${r.label}</button>`)
        .join("");
      grid.parentNode.insertBefore(tabs, grid);

      tabs.addEventListener("click", (ev) => {
        const btn = ev.target.closest(".role-tab");
        if (!btn) return;
        const role = btn.dataset.role;
        for (const t of tabs.children) t.classList.toggle("on", t === btn);
        for (const card of grid.children) {
          const ro = card.querySelector(".ro")?.textContent?.trim() || "";
          card.style.display = role === "all" || ro === role ? "" : "none";
        }
      });
    }

    // 给特工卡片加上像素头像
    const decorateCards = () => {
      for (const card of grid.children) {
        if (card.querySelector(".ag-px")) continue;
        const id = card.dataset.id || "";
        const ro = card.querySelector(".ro")?.textContent?.trim() || "决斗";
        const sw = card.querySelector(".sw");
        const colorMatch = sw && sw.style.background ? sw.style.background : "";
        const wrap = document.createElement("div");
        wrap.className = "ag-px";
        wrap.innerHTML = makePixelAgentSVG(id, ro, colorMatch || undefined);
        card.appendChild(wrap);
      }
    };

    const decorateDetail = () => {
      const h2 = detail.querySelector("h2");
      if (!h2 || detail.querySelector(".detail-head")) return;
      const small = h2.querySelector("small");
      const smallTxt = small ? small.textContent : "";
      const role = smallTxt.split("·").pop()?.trim() || "决斗";
      const activeCard = grid.querySelector(".agcard.on");
      const id = activeCard ? activeCard.dataset.id : "jett";
      const color = h2.style.color || "";

      const head = document.createElement("div");
      head.className = "detail-head";
      const av = document.createElement("div");
      av.className = "detail-avatar";
      av.innerHTML = makePixelAgentSVG(id, role, color);
      head.appendChild(av);

      const titleWrap = document.createElement("div");
      h2.parentNode.insertBefore(head, h2);
      titleWrap.appendChild(h2);
      head.appendChild(titleWrap);
    };

    const moGrid = new MutationObserver(decorateCards);
    moGrid.observe(grid, { childList: true });
    decorateCards();

    const moDetail = new MutationObserver(decorateDetail);
    moDetail.observe(detail, { childList: true });
    decorateDetail();
  }

  // 增强购买菜单：经济计算 + 武器属性条
  function enhanceBuyMenu() {
    const bm = document.getElementById("buyMenu");
    if (!bm) return;
    let patching = false;

    const apply = () => {
      if (patching || bm.classList.contains("hidden")) return;
      patching = true;
      try {
        const g = window.__game;
        const m = g && g.match;
        const p = m && m.player;

        // 经济状态条 + 单人快速结束买枪按钮
        if (m && p) {
          const head = bm.querySelector(".bm-head");
          let strip = bm.querySelector(".bm-eco-strip");
          if (head && !strip) {
            const streak = Math.min(2, (m.lossStreak && m.lossStreak[p.squad]) || 0);
            const nextMin = Math.min(9000, p.credits + 1900 + streak * 500);
            const ecoState =
              p.credits >= 3900 ? "全起局 FULL BUY" : p.credits >= 2000 ? "半起 / 强起 FORCE" : "经济局 ECO";
            strip = document.createElement("div");
            strip.className = "bm-eco-strip";
            strip.innerHTML = `
              <span>当前资金 <b>¤ ${p.credits}</b></span>
              <span>下回合保底 <b>¤ ${nextMin}</b></span>
              <span>战败补贴 <b>+¤ ${1900 + streak * 500}</b></span>
              <span class="eco-tag">${ecoState}</span>
              <button type="button" class="bm-skip-btn hidden" id="bmSkipBuy">跳过买枪 · 立即开战 <small>N</small></button>
            `;
            const skipBtn = strip.querySelector("#bmSkipBuy");
            if (skipBtn) {
              skipBtn.addEventListener("mousedown", (ev) => ev.stopPropagation());
              skipBtn.addEventListener("click", (ev) => {
                ev.stopPropagation();
                skipBuyPhase();
              });
            }
            head.insertAdjacentElement("afterend", strip);
          }
          const skipBtn = strip && strip.querySelector("#bmSkipBuy");
          syncSkipButtonDOM(skipBtn, getSkipBuyState(g));
        }

        // 武器卡片属性条
        for (const card of bm.querySelectorAll('.card[data-kind="weapon"]')) {
          if (card.querySelector(".bm-bars")) continue;
          const st = card.querySelector(".st");
          if (!st) continue;
          const nums = st.querySelectorAll("b");
          const dmg = Math.min(100, Math.round(((parseFloat(nums[0]?.textContent) || 40) / 255) * 100));
          const rpm = Math.min(100, Math.round(((parseFloat(nums[1]?.textContent) || 5) / 16) * 100));
          const bars = document.createElement("div");
          bars.className = "bm-bars";
          bars.innerHTML = `<div class="bm-bar" title="威力"><i style="width:${dmg}%"></i></div><div class="bm-bar" title="射速"><i style="width:${rpm}%"></i></div>`;
          card.appendChild(bars);
        }
      } finally {
        patching = false;
      }
    };

    const mo = new MutationObserver(apply);
    mo.observe(bm, { childList: true, attributes: true, attributeFilter: ["class"] });
  }

  // 绑定主菜单「联机大厅」与大厅「单机模式」切换，以及像素设置项
  function bindModeAndSettings() {
    const btnLobby = document.getElementById("btnOnlineLobby");
    if (btnLobby) {
      btnLobby.addEventListener("click", () => {
        const g = window.__game;
        const l = window.__lobby;
        if (g && g.hud) g.hud.showScreen(null);
        if (l) l.show();
      });
    }

    // 在联机大厅里注入「单机 5v5 / 训练场」快捷按钮，方便无服务器时直接游玩
    const lobbyEl = document.getElementById("lobby");
    if (lobbyEl) {
      const injectOfflineBtn = () => {
        const actions = lobbyEl.querySelector(".lb-actions, .lb-foot, .lb-card");
        if (!actions || lobbyEl.querySelector("#btnOfflineMode")) return;
        const b = document.createElement("button");
        b.id = "btnOfflineMode";
        b.type = "button";
        b.className = "lb-btn ghost";
        b.style.cssText = "margin-top:8px;width:100%;border-color:rgba(0,245,212,0.5);color:#00f5d4;";
        b.textContent = "进入单机主菜单（5V5 人机 / 训练场）";
        b.addEventListener("click", () => {
          window.__lobby && window.__lobby.hide();
          window.__game && window.__game.hud && window.__game.hud.showScreen("menu");
        });
        actions.appendChild(b);
      };
      const mo = new MutationObserver(injectOfflineBtn);
      mo.observe(lobbyEl, { childList: true, subtree: true });
    }

    // 像素画风 & 动态准星设置开关
    const sPx = document.getElementById("sPixelArt");
    const sDx = document.getElementById("sDynXhair");
    if (sPx) {
      sPx.checked = window.__CW_PIXEL_ART;
      sPx.addEventListener("change", () => {
        window.__CW_PIXEL_ART = sPx.checked;
        localStorage.setItem(PIXEL_KEY, sPx.checked ? "1" : "0");
        const g = window.__game;
        if (g && g.hud) g.hud.toast(sPx.checked ? "已开启像素战术画风（新加载地图生效）" : "已切换为平滑画风", 2);
      });
    }
    if (sDx) {
      sDx.checked = window.__CW_DYN_XHAIR;
      sDx.addEventListener("change", () => {
        window.__CW_DYN_XHAIR = sDx.checked;
        localStorage.setItem(DYN_XHAIR_KEY, sDx.checked ? "1" : "0");
      });
    }

    // 本地直接打开时默认展示主菜单（保留联机入口）
    const waitBoot = setInterval(() => {
      if (window.__game && window.__game.hud && window.__lobby) {
        clearInterval(waitBoot);
        const isLocal = location.hostname === "127.0.0.1" || location.hostname === "localhost" || location.protocol === "file:";
        if (isLocal && !location.search.includes("lobby=1")) {
          window.__lobby.hide();
          window.__game.hud.showScreen("menu");
        }
      }
    }, 60);
  }

  // 单人买枪阶段快捷键与 HUD 按钮
  function setupSkipBuyControls() {
    const hud = document.getElementById("hud");
    let hudBtn = document.getElementById("skipBuyHud");
    if (hud && !hudBtn) {
      hudBtn = document.createElement("button");
      hudBtn.type = "button";
      hudBtn.id = "skipBuyHud";
      hudBtn.className = "hidden";
      hudBtn.innerHTML = '跳过买枪 · 立即开战 <small>N</small>';
      hudBtn.addEventListener("mousedown", (ev) => ev.stopPropagation());
      hudBtn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        skipBuyPhase();
      });
      hud.appendChild(hudBtn);
    }

    window.addEventListener("keydown", (e) => {
      if (e.code !== "KeyN" || e.repeat) return;
      const el = document.activeElement;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable)) return;
      if (skipBuyPhase()) e.preventDefault();
    });
    return hudBtn;
  }

  // 每帧轻量同步 HUD 进度条、赛点提示、动态准星扩散
  function startHudSync() {
    const hpBar = document.getElementById("hpBar");
    const shBar = document.getElementById("shBar");
    const ammoBar = document.getElementById("ammoBar");
    const mpBadge = document.getElementById("matchPointBadge");
    const xhair = document.getElementById("crosshair");
    const skipHudBtn = setupSkipBuyControls();
    let baseGap = null;

    function tick() {
      requestAnimationFrame(tick);
      const g = window.__game;
      const m = g && g.match;
      const p = m && m.player;
      const buySt = getSkipBuyState(g);
      syncSkipButtonDOM(skipHudBtn, buySt);
      syncSkipButtonDOM(document.getElementById("bmSkipBuy"), buySt);
      if (!m || !p || g.state !== "playing") {
        if (mpBadge) mpBadge.classList.add("hidden");
        return;
      }

      if (hpBar) hpBar.style.width = `${Math.max(0, Math.min(100, p.hp || 0))}%`;
      if (shBar) shBar.style.width = `${Math.max(0, Math.min(100, ((p.shield || 0) / 50) * 100))}%`;

      const w = p.weapon && p.weapon();
      if (ammoBar && w && w.def && w.def.mag) {
        ammoBar.style.width = `${Math.max(0, Math.min(100, (w.ammo / w.def.mag) * 100))}%`;
      } else if (ammoBar) {
        ammoBar.style.width = "100%";
      }

      // 赛点检测
      if (mpBadge && m.score && m.roundsToWin) {
        const a = m.score[0] === m.roundsToWin - 1;
        const e = m.score[1] === m.roundsToWin - 1;
        if (a || e) {
          mpBadge.textContent = a && e ? "决胜局 · FINAL ROUND" : a ? "赛点 · MATCH POINT" : "敌方赛点 · ENEMY MATCH POINT";
          mpBadge.classList.remove("hidden");
        } else {
          mpBadge.classList.add("hidden");
        }
      }

      // 动态准星移动扩散
      if (xhair && window.__CW_DYN_XHAIR && g.settings && g.settings.xhair) {
        if (baseGap === null || g.settings.xhair.gap !== baseGap) {
          baseGap = g.settings.xhair.gap;
        }
        const speed = p.vel ? Math.hypot(p.vel.x, p.vel.z) : 0;
        const air = p.grounded === false ? 8 : 0;
        const moveErr = speed > 3.9 ? Math.min(9, (speed - 3.9) * 3.2) : 0;
        xhair.style.setProperty("--g", `${(baseGap + moveErr + air).toFixed(1)}px`);
      }
    }
    requestAnimationFrame(tick);
  }

  window.addEventListener("DOMContentLoaded", () => {
    enhanceAgentSelect();
    enhanceBuyMenu();
    bindModeAndSettings();
    startHudSync();
  });
})();
