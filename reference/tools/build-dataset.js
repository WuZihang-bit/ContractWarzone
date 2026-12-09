// 把 extract-data.js 导出的原始数据整理成干净、可直接使用的数据集：
//   weapons.json / agents.json / maps/<id>.json + maps/index.json / protocol.json
// 以及每张地图的俯视示意图（SVG）。
// 本脚本只做数据变换，不执行任何被解析文件中的代码。
//
// 用法: node build-dataset.js <原始数据目录> <输出目录>
const fs = require("fs");
const path = require("path");

const [, , dataDir, outDir] = process.argv;
if (!dataDir || !outDir) {
  console.error("用法: node build-dataset.js <原始数据目录> <输出目录>");
  process.exit(1);
}
const load = (file) => JSON.parse(fs.readFileSync(path.join(dataDir, file), "utf8"));
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isPlaceholder = (v) => isObj(v) && Object.keys(v).some((k) => k.startsWith("$"));

// ---------------------------------------------------------------- 颜色
const COLOR_KEYS = new Set([
  "zenith", "mid", "horizon", "ground", "sun", "cloudA", "cloudB", "color", "wall", "wallA", "wallB", "wallC", "wallSite", "wallCT",
  "accent", "accentA", "accentB", "accentC", "spawnFloor", "floor", "floorDark", "siteFloor", "floorTint", "tint",
  "sky", "trim", "cap", "ceiling", "beam", "glass", "frame", "roof", "siteFloorColor",
]);
const toHex = (n) => "#" + n.toString(16).padStart(6, "0").toUpperCase();
function colorize(v, key = "") {
  if (Array.isArray(v)) return key === "palette" || key === "accents" ? v.map((c) => (Number.isInteger(c) ? toHex(c) : c)) : v.map((x) => colorize(x));
  if (!isObj(v)) return v;
  const out = {};
  for (const [k, x] of Object.entries(v)) {
    if (COLOR_KEYS.has(k) && Number.isInteger(x) && x >= 0 && x <= 0xffffff) out[k] = toHex(x);
    else if ((k === "palette" || k === "accents") && Array.isArray(x)) out[k] = x.map((c) => (Number.isInteger(c) ? toHex(c) : c));
    else out[k] = colorize(x, k);
  }
  return out;
}

// ---------------------------------------------------------------- 武器
function buildWeapons() {
  const vars = load("weapons-raw.json");
  const by = Object.fromEntries(vars.map((v) => [v.name, v.value]));
  const table = by.un;
  const spreadProfiles = {
    rifle: by.mf, smg: by.W2, sidearm: by.gf, sniper: by.r0, shotgun: by.xf, lmg: by.q2,
  };
  const profileOf = (spread) => Object.keys(spreadProfiles).find((k) => JSON.stringify(spreadProfiles[k]) === JSON.stringify(spread)) || null;
    const round = (x, n = 3) => Math.round(x * 10 ** n) / 10 ** n;
    // 购买菜单上显示的穿透等级文案
    const PEN_LABEL = ["无", "低", "中", "高"];

  const decorate = (w, group) => {
    const { spread, recoil, ...rest } = w;
    const profile = profileOf(spread);
    const interval = 60 / w.rpm;
    return {
      ...rest,
      group,
      penetrationLabel: PEN_LABEL[w.pen] ?? null,
      spread: { profile, ...spread },
      recoil: {
        vertical: recoil.rv.map((x) => round(x, 4)), horizontal: recoil.rh.map((x) => round(x, 4)),
        v: recoil.v, h: recoil.h, n: recoil.n, seed: recoil.seed,
      },
      derived: {
        fireIntervalSec: round(interval, 4),
        bodyDps: round(w.dmg[1] * w.rpm / 60, 1),
        headDps: round(w.dmg[0] * w.rpm / 60, 1),
        bodyShotsToKill100: w.dmg[1] > 0 ? Math.ceil(100 / w.dmg[1]) : null,
        headShotsToKill100: w.dmg[0] > 0 ? Math.ceil(100 / w.dmg[0]) : null,
      },
    };
  };

  const weapons = [];
  for (const cls of ["sidearm", "smg", "shotgun", "rifle", "sniper", "lmg"]) {
    for (const id of by.l0[cls]) weapons.push(decorate(table[id], "buyable"));
  }
  for (const id of ["headhunter", "knives", "rocket", "fury", "tourdeforce"]) weapons.push(decorate(table[id], "ability"));
  weapons.push(decorate(table.knife, "melee"));
  weapons.push(decorate(table.spike, "objective"));

  return {
    _meta: {
      source: "契约战域·联机版 dist/online.js 武器表（行 23370–23998）",
      notes: [
        "dmg = [爆头, 身体, 腿部]；falloff = [[距离阈值(米), 爆头, 身体, 腿], ...]，取距离 ≥ 阈值的最后一段；无 falloff 表示无距离衰减",
        "rpm = 每分钟射速；rpmMax = 机枪持续射击时升到的最高射速",
        "speed = 持该武器时的移动速度（米/秒）",
        "spread 单位为度：stand/walk/run/jump 按移动状态取值，crouchMul 为下蹲倍率，spray/sprayMax 为连射累积散布及其上限，unscoped 为狙击不开镜散布",
        "recoil 由原算法按种子生成：前 2 发垂直为 v*0.35，第 3–9 发为 v*(0.75+随机*0.35)，之后 v*0.18；水平前 4 发为 h*0.15*(随机-0.5)，之后为正弦摆动",
        "pen = 穿透等级（0–3），决定能穿透的墙厚上限（0 / 0.8 / 1.5 / 3 米）和最多可穿的墙数（等于等级，最多 3 面）；penMul = 每穿一面墙后的伤害倍率",
        "ads = 开镜：zoom 倍率（zoom2 为第二档）、spreadMul 散布倍率、rpmMul 射速倍率、moveMul 移速倍率、scope 是否显示狙击镜",
        "derived 为本数据集推算的派生值，原表中不存在",
      ],
    },
    spreadProfiles,
    categories: by.l0,
    armor: Object.values(by.Fs),
    weapons,
  };
}

// ---------------------------------------------------------------- 特工
const AGENT_ORDER = [
  "jett", "phoenix", "raze", "sage", "killjoy", "sova", "omen", "brimstone",
  "reyna", "viper", "cypher", "skye", "kayo", "fade", "chamber", "breach", "yoru", "astra", "neon", "harbor", "gekko", "deadlock",
  "iso", "clove", "vyse", "tejo", "waylay", "veto", "miks", "hush",
];
function buildAgents() {
  const vars = load("agents-raw.json");
  const list = Array.isArray(vars) ? vars : vars.vars || [];
  const found = new Map();
  const consider = (v) => {
    if (isObj(v) && typeof v.id === "string" && isObj(v.abilities)) found.set(v.id, v);
  };
  for (const { value } of list) {
    consider(value);
    if (isObj(value)) Object.values(value).forEach(consider);
    if (Array.isArray(value)) value.forEach(consider);
  }
  const agents = AGENT_ORDER.filter((id) => found.has(id)).map((id) => found.get(id));
  const missing = AGENT_ORDER.filter((id) => !found.has(id));
  const extra = [...found.keys()].filter((id) => !AGENT_ORDER.includes(id));
  return {
    _meta: {
      source: "契约战域·联机版 dist/online.js 特工数据（行 19612–30288）",
      notes: [
        "键位：c = 基本技能，q = 付费技能，e = 招牌技能，x = 大招",
        "cost = 每个充能的购买价格；max = 最多可持有的充能数；ult = 大招所需点数",
        "free / freeMax = 免费招牌技能每回合的充能数；killRefresh = 每击杀多少人刷新一次充能",
        "cast = 施放方式，pv / pvRange / pvRadius = 预览（放置预览）的类型与范围",
      ],
    },
    count: agents.length,
    missing,
    extra,
    agents,
  };
}

// ---------------------------------------------------------------- 地图
// 复算本作对布局数据的后处理：给每个区域矩形贴上调色板
function postProcess(raw, pal, opts = {}) {
  const floors = {
    spawn: { floor: "cobble", tint: pal.spawnFloor, wall: pal.wall, accent: pal.accent },
    ct: { floor: "stone", tint: pal.floorDark, wall: pal.wallCT, accent: pal.accent },
    a: { floor: "stone", tint: pal.floor, wall: pal.wallA, accent: pal.accentA },
    b: { floor: "stone", tint: pal.floor, wall: pal.wallB, accent: pal.accentB },
    c: { floor: "stone", tint: pal.floor, wall: pal.wallC ?? pal.wallA, accent: pal.accentC ?? pal.accentA },
    site: { floor: "stone", tint: pal.siteFloor, wall: pal.wallSite, accent: pal.accent },
    mid: { floor: "cobble", tint: pal.floor, wall: pal.wall, accent: pal.accent },
    ...(opts.pal || {}),
  };
  const accents = { A: pal.accentA, B: pal.accentB, C: pal.accentC ?? pal.accentA };
  const sites = raw.sites || {};
  const names = opts.names || {};
  const siteOf = (rect) => {
    const cx = (rect[0] + rect[2]) / 2, cz = (rect[1] + rect[3]) / 2;
    for (const key of Object.keys(sites)) {
      const r = sites[key].rect;
      if (cx >= r[0] && cx <= r[2] && cz >= r[1] && cz <= r[3]) return key;
    }
    return null;
  };
  const zones = raw.zones.map((h) => {
    const p = floors[h.pal] || floors.mid;
    const letter = (h.id.split("_")[0] || "").toUpperCase();
    const accent = h.pal === "site" && accents[letter] !== undefined ? accents[letter] : p.accent;
    const z = { id: h.id, name: names[h.id] || h.name, pal: h.pal, rect: h.rect, floor: p.floor, floorTint: p.tint, wall: p.wall, accent };
    if (h.roof) z.roof = true;
    if (h.windows === false) z.windows = false;
    if (h.pal === "site") {
      const g = siteOf(h.rect) || (sites[letter] ? letter : null);
      if (g) z.site = g;
    }
    return z;
  });
  for (const key of Object.keys(sites)) {
    const [cx, cz] = sites[key].center;
    const z = zones.find((q) => cx >= q.rect[0] && cx < q.rect[2] && cz >= q.rect[1] && cz < q.rect[3]);
    if (z) z.site = key;
  }
  if (opts.entryNames && raw.tactics && raw.tactics.entries) {
    for (const key of Object.keys(opts.entryNames)) {
      const list = raw.tactics.entries[key];
      if (list) list.forEach((entry, i) => { if (opts.entryNames[key][i]) entry.name = opts.entryNames[key][i]; });
    }
  }
  const siteWalls = raw.siteWalls && raw.siteWalls.length ? raw.siteWalls : Object.keys(sites).map((key) => {
    const [x0, z0, x1] = sites[key].rect, [cx, cz] = sites[key].center;
    return cx > 28 ? { key, x: x1 - 0.03, y: 4.6, z: cz, rotY: -Math.PI / 2, size: 3.2 }
      : cx < -28 ? { key, x: x0 + 0.03, y: 4.6, z: cz, rotY: Math.PI / 2, size: 3.2 }
        : { key, x: cx, y: 4.6, z: z0 + 0.03, rotY: 0, size: 3.2 };
  });
  return { zones, sites, spawns: raw.spawns, tactics: raw.tactics, smoke: raw.smoke, siteWalls };
}

// 复算本作加载地图时对 AI 战术点的吸附：把落在不可行走格上的点挪到最近的可达格中心
function snapTactics(map, stats) {
  const { OX, OZ, MW, MH } = map.bounds;
  const grid = new Int16Array(MW * MH).fill(-1);
  map.zones.forEach((z, idx) => {
    const [x0, z0, x1, z1] = z.rect;
    for (let r = z0 - OZ; r < z1 - OZ; r++) for (let c = x0 - OX; c < x1 - OX; c++) if (c >= 0 && r >= 0 && c < MW && r < MH) grid[r * MW + c] = idx;
  });
  const idxOf = (x, z) => {
    const c = Math.floor(x - OX), r = Math.floor(z - OZ);
    return c < 0 || r < 0 || c >= MW || r >= MH ? -1 : r * MW + c;
  };
  const reach = new Uint8Array(MW * MH);
  const start = map.spawns && map.spawns.atk && map.spawns.atk[0];
  const s0 = start ? idxOf(start[0], start[1]) : -1;
  if (s0 >= 0 && grid[s0] >= 0) {
    const queue = [s0];
    reach[s0] = 1;
    for (let qi = 0; qi < queue.length; qi++) {
      const cur = queue[qi], c = cur % MW, r = (cur / MW) | 0;
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nc = c + dc, nr = r + dr;
        if (nc < 0 || nr < 0 || nc >= MW || nr >= MH) continue;
        const ni = nr * MW + nc;
        if (grid[ni] >= 0 && !reach[ni]) { reach[ni] = 1; queue.push(ni); }
      }
    }
  }
  const inSite = (x, z) => Object.values(map.sites || {}).some((s) => { const r = s.rect; return x >= r[0] && x <= r[2] && z >= r[1] && z <= r[3]; });
  const ok = (idx, avoidSite) => idx >= 0 && reach[idx] === 1 && !(avoidSite && inSite((idx % MW) + OX, ((idx / MW) | 0) + OZ));
  let snapped = 0;
  const snap = (pt, avoidSite) => {
    if (!Array.isArray(pt) || pt.length < 2) return pt;
    if (ok(idxOf(pt[0], pt[1]), avoidSite)) return pt;
    const c0 = Math.floor(pt[0] - OX), r0 = Math.floor(pt[1] - OZ);
    let best = null, bestD = Infinity;
    for (let ring = 1; ring <= 24 && !best; ring++) {
      for (let dr = -ring; dr <= ring; dr++) for (let dc = -ring; dc <= ring; dc++) {
        if (Math.max(Math.abs(dc), Math.abs(dr)) !== ring) continue;
        const c = c0 + dc, r = r0 + dr;
        if (c < 0 || r < 0 || c >= MW || r >= MH) continue;
        const idx = r * MW + c;
        if (!ok(idx, avoidSite)) continue;
        const d = Math.hypot(dc, dr);
        if (d < bestD) { bestD = d; best = [c + OX + 0.5, r + OZ + 0.5]; }
      }
    }
    if (!best) return pt;
    stats.snapped.push({ from: pt, to: best });
    snapped++;
    return best;
  };
  const t = map.tactics;
  if (t) {
    for (const key of Object.keys(map.sites || {})) {
      for (const h of (t.holds && t.holds[key]) || []) h.p = snap(h.p, false);
      for (const e of (t.entries && t.entries[key]) || []) { e.p = snap(e.p, false); e.via = snap(e.via, true); }
      if (t.staging && t.staging[key]) t.staging[key] = t.staging[key].map((p) => snap(p, true));
      if (t.plantSpots && t.plantSpots[key]) t.plantSpots[key] = t.plantSpots[key].map((p) => snap(p, false));
      if (t.retakeWatch && t.retakeWatch[key]) t.retakeWatch[key] = t.retakeWatch[key].map((p) => snap(p, false));
    }
    if (t.holds && t.holds.MID) for (const h of t.holds.MID) h.p = snap(h.p, false);
  }
  const sm = map.smoke;
  if (sm) for (const side of ["def", "atk"]) for (const key of Object.keys(sm[side] || {})) sm[side][key] = sm[side][key].map((p) => snap(p, false));
  return snapped;
}

const inRect = (x, z, r) => x >= r[0] && x < r[2] && z >= r[1] && z < r[3];

// ---------------------------------------------------------------- 地图主题
// 每张地图的主题 = 默认主题（行 38195 的 _x）+ 地图自身覆盖项的深合并（本作 yx()）
function buildThemeDefault() {
  const file = path.join(dataDir, "theme-default-raw.json");
  if (!fs.existsSync(file)) return null;
  const by = Object.fromEntries(load("theme-default-raw.json").map((v) => [v.name, v.value]));
  const theme = by._x;
  // vm.sun 是太阳灯的强度而不是颜色，换个不会被当成颜色处理的键名
  theme.vm = { ...theme.vm, sunIntensity: theme.vm.sun };
  delete theme.vm.sun;
  return colorize(theme);
}
function mergeTheme(base, over) {
  const out = {};
  for (const k of Object.keys(base)) {
    const a = base[k], b = over ? over[k] : undefined;
    out[k] = isObj(a) && isObj(b) ? mergeTheme(a, b) : b !== undefined ? b : a;
  }
  for (const k of Object.keys(over || {})) if (!(k in out)) out[k] = over[k];
  return out;
}
const dropPlaceholders = (v) => {
  if (Array.isArray(v)) return v.filter((x) => !isPlaceholder(x)).map(dropPlaceholders);
  if (!isObj(v)) return v;
  return Object.fromEntries(Object.entries(v).filter(([, x]) => !isPlaceholder(x)).map(([k, x]) => [k, dropPlaceholders(x)]));
};

// ---------------------------------------------------------------- 地图道具
// 道具构建器（行 30300–30548）。签名取自源码；中文名是我按几何形状与材质读出来的，不是本作里的叫法。
// foot 把构建器的实参换算成会挡人 / 挡子弹的碰撞盒（rect = [x0, z0, x1, z1]，bottom / top 为高度）
const boxFoot = (x0, z0, x1, z1, bottom, top) => [{ rect: [Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1)], bottom, top }];
const PROP_BUILDERS = {
  io: { label: "木箱", params: ["x", "z", "size=1.3", "y0=0", "color"], foot: (a) => { const [x, z, n = 1.3, y0 = 0] = a; return boxFoot(x - n / 2, z - n / 2, x + n / 2, z + n / 2, y0, y0 + n); }, note: "正方体木箱；可以被子弹穿透" },
  ao: { label: "木桶", params: ["x", "z", "color"], foot: (a) => boxFoot(a[0] - 0.4, a[1] - 0.4, a[0] + 0.4, a[1] + 0.4, 0, 1.05), note: "圆柱木桶 + 两道铁箍" },
  Ln: { label: "石柱", params: ["x", "z", "size=1.4", "height=墙高", "color"], foot: (a) => { const [x, z, n = 1.4, h = 7.5] = a; return boxFoot(x - n / 2, z - n / 2, x + n / 2, z + n / 2, 0, h); }, note: "带基座与柱头的方形石柱；高度取墙高时是一根顶到墙顶的柱子" },
  su: { label: "矮台", params: ["x0", "z0", "x1", "z1", "height=1.2", "color"], foot: (a) => boxFoot(a[0], a[1], a[2], a[3], 0, a[4] ?? 1.2), note: "灰泥台 + 石台面" },
  Hi: { label: "棚摊", params: ["x", "z", "width=3.4", "depth=1.7", "color"], foot: (a) => { const [x, z, w = 3.4, d = 1.7] = a; return boxFoot(x - w / 2, z - d / 2, x + w / 2, z + d / 2, 0, 1.05); }, note: "市集摊位：柜台 + 四根立柱 + 遮阳棚 + 货物；只有高 1.05 米的柜台挡人挡子弹" },
  ps: { label: "喷泉", params: ["x", "z", "radius=2.6"], foot: (a) => { const [x, z, n = 2.6] = a; return boxFoot(x - n, z - n, x + n, z + n, 0, 0.7); }, note: "石砌圆形水池 + 中央石柱，池沿高 0.7 米" },
  A0: { label: "金属货柜", params: ["x0", "z0", "x1", "z1", "height=2.5"], foot: (a) => boxFoot(a[0], a[1], a[2], a[3], 0.25, a[4] ?? 2.5), note: "带警示灯与面板的金属柜体，底面离地 0.25 米" },
  fs: { label: "金属箱", params: ["x0", "z0", "x1", "z1", "height=2.6", "color", "y0=0"], foot: (a) => boxFoot(a[0], a[1], a[2], a[3], a[6] ?? 0, (a[6] ?? 0) + (a[4] ?? 2.6)), note: "带包边的金属箱体" },
  us: { label: "吊塔", params: ["x0", "z0", "x1", "z1", "height=18", "color", "dir=1"], foot: (a) => { const [x0, z0, x1, z1, h = 18] = a; const s = 0.9; return [[x0, z0], [x1 - s, z0], [x0, z1 - s], [x1 - s, z1 - s]].map(([x, z]) => boxFoot(x, z, x + s, z + s, 0, h)[0]); }, note: "装卸吊车：四根立柱 + 顶台 + 驾驶室 + 吊臂 + 吊钩；只有立柱挡人挡子弹" },
  Fg: { label: "石堆", params: ["x", "z", "radius=2", "height=1.1", "collide=true"], foot: (a) => (a[4] === false ? [] : boxFoot(a[0] - (a[2] ?? 2) * 0.8, a[1] - (a[2] ?? 2) * 0.8, a[0] + (a[2] ?? 2) * 0.8, a[1] + (a[2] ?? 2) * 0.8, 0, a[3] ?? 1.1)), note: "圆锥形碎石堆 + 旁边一块小石" },
  Hg: { label: "水池", params: ["x0", "z0", "x1", "z1", "y=0.04"], foot: () => [], note: "贴地的玻璃水面，不挡人" },
  Gg: { label: "纪念碑", params: ["x", "z", "size=1.6"], foot: (a) => { const [x, z, n = 1.6] = a; return boxFoot(x - n, z - n, x + n, z + n, 0, 2.4); }, note: "石基座 + 灰泥碑身 + 顶饰" },
  Qt: { label: "吊灯", params: ["x", "y", "z"], foot: () => [], note: "挂在空中的小灯，不挡人" },
  Vg: { label: "长木台", params: ["x", "z", "width=6.5", "depth=2.2"], foot: (a) => { const [x, z, w = 6.5, d = 2.2] = a; return boxFoot(x - w / 2, z - d / 2, x + w / 2, z + d / 2, 0, 1.15); }, note: "宽大的木台，两侧各带一条长凳" },
  Wg: { label: "长椅", params: ["x", "z", "rotated=false"], foot: (a) => { const [x, z, rot] = a; const w = rot ? 1.7 : 3.4, d = rot ? 3.4 : 1.7; return boxFoot(x - w / 2, z - d / 2, x + w / 2, z + d / 2, 0, 1.45); }, note: "带腿的长椅；rotated 为真时长边沿 Z 方向" },
  so: { label: "路灯", params: ["x", "z", "height=3.6", "color", "collide=true"], foot: (a) => (a[4] === false ? [] : boxFoot(a[0] - 0.6, a[1] - 0.6, a[0] + 0.6, a[1] + 0.6, 0, 0.5)), note: "石灯座 + 灯罩；灯座高 0.5 米" },
  S0: { label: "门架", params: ["x", "z", "span=6", "height=6.5", "color"], foot: (a) => { const [x, z, n = 6, h = 6.5] = a; return [-1, 1].map((o) => { const l = x + o * (n / 2 - 0.42); return boxFoot(l - 0.42, z - 0.42, l + 0.42, z + 0.42, 0, h)[0]; }); }, note: "两根立柱 + 顶梁 + 灯；只有立柱挡人挡子弹" },
  It: { label: "长木箱", params: ["x", "z", "width=2.2", "color"], foot: (a) => { const [x, z, n = 2.2] = a; return boxFoot(x - n / 2, z - 0.6, x + n / 2, z + 0.6, 0, 1); }, note: "进深 1.2 米的长条木箱，高 1 米" },
  E0: { label: "石阶", params: ["x", "z", "size=3.4", "color", "y0=0"], foot: (a) => { const [x, z, n = 3.4, , y0 = 0] = a; return boxFoot(x - n / 2, z - n / 2, x + n / 2, z + n / 2, y0, y0 + n / 2.6); }, note: "三层圆形石阶；只有最下层挡人挡子弹" },
  ro: { label: "水渠", params: ["x0", "z0", "x1", "z1", "color", "y=0.045"], foot: () => [], note: "贴地玻璃水面 + 两条石沿，不挡人" },
  T0: { label: "发光标牌", params: ["x", "y", "z", "width=3.2", "height=1.1", "color", "axis=z"], foot: () => [], note: "挂在墙上的发光板，不挡人" },
  qg: { label: "棕榈树", params: ["x", "z", "height=8"], foot: () => [], note: "树干 + 两层树冠，不挡人" },
  box: { label: "自定义方块", params: ["材质", "x0", "y0", "z0", "x1", "y1", "z1", "color", "{collide, surf, pen}"], foot: (a) => ((a[8] || {}).collide === false ? [] : boxFoot(a[1], a[3], a[4], a[6], Math.min(a[2], a[5]), Math.max(a[2], a[5]))), note: "直接调用构建器的方块接口" },
  cyl: { label: "自定义圆柱", params: ["材质", "x", "y", "z", "rBottom", "rTop", "height", "color", "{collide, surf, pen}"], foot: (a) => { if ((a[8] || {}).collide === false) return []; const p = Math.max(a[4], a[5]) * 0.86; return boxFoot(a[1] - p, a[3] - p, a[1] + p, a[3] + p, a[2], a[2] + a[6]); }, note: "直接调用构建器的圆柱接口；碰撞盒按最大半径 × 0.86 取方" },
};
const round3 = (x) => Math.round(x * 1e3) / 1e3;
function buildProps(raw) {
  const items = raw.placed.map((p) => {
    const def = PROP_BUILDERS[p.builder] || {};
    let footprints = [];
    try {
      footprints = def.foot ? def.foot(p.args) : [];
    } catch {
      footprints = [];
    }
    return {
      builder: p.builder, label: def.label || p.builder, args: p.args,
      footprints: footprints.map((f) => ({ rect: f.rect.map(round3), bottom: round3(f.bottom), top: round3(f.top) })),
      origin: p.origin, line: p.line,
    };
  });
  const byBuilder = {};
  for (const it of items) byBuilder[it.builder] = (byBuilder[it.builder] || 0) + 1;
  return {
    _meta: {
      source: `地图对象的 props 方法（行 ${raw.propsLines.join("–")}）；通用散布器 tn() 在行 30743–30778`,
      notes: [
        "args = 传给道具构建器的实参（未补默认值），构建器的签名见 maps/prop-builders.json；颜色为 0xRRGGBB 整数",
        "footprints = 挡人 / 挡子弹的碰撞盒，由构建器实参换算得到；为空表示纯装饰",
        "origin = scatter 为通用散布器按种子生成，explicit 为地图手写摆放",
        "只有通过可行走检查的摆放才会出现在这里（与游戏内一致）",
      ],
    },
    count: items.length,
    solidCount: items.filter((it) => it.footprints.length).length,
    byBuilder,
    scatter: raw.scatter || null,
    items,
  };
}

function buildMaps() {
  const post = load("map-postprocess-raw.json").callSites;
  const registry = load("maps-registry-raw.json");
  // 道具摆放（extract-props.js 的输出，需要先用本脚本生成一次区域数据）与默认主题
  const hasProps = fs.existsSync(path.join(dataDir, "props-raw.json"));
  const propsRaw = hasProps ? Object.fromEntries(load("props-raw.json").maps.map((m) => [m.id, m])) : null;
  const themeDefault = buildThemeDefault();
  if (!propsRaw) console.warn("  ! 没有 props-raw.json（先运行 extract-props.js），地图不含道具摆放");
  if (!themeDefault) console.warn("  ! 没有 theme-default-raw.json，地图主题只含地图自身的覆盖项");
  const out = [];
  for (const site of post) {
    const raw = site.args[0].value, pal = site.args[1].value, opts = site.args[2] || {};
    const regVar = registry.find((r) => r.value.id === raw.meta.map);
    if (!regVar) { console.warn(`  ! 未找到 ${raw.meta.map} 的注册对象`); continue; }
    const reg = regVar.value;
    const pp = postProcess(raw, pal, opts);
    const stats = { snapped: [] };
    const snapped = snapTactics({ bounds: reg.bounds, zones: pp.zones, spawns: pp.spawns, sites: pp.sites, tactics: pp.tactics, smoke: pp.smoke }, stats);

    const groups = new Map();
    for (const z of pp.zones) {
      let g = groups.get(z.id);
      if (!g) { g = { id: z.id, name: z.name, pal: z.pal, site: undefined, floor: z.floor, floorTint: z.floorTint, wall: z.wall, accent: z.accent, roof: undefined, windows: undefined, rects: [] }; groups.set(z.id, g); }
      g.rects.push(z.rect);
      if (z.site) g.site = z.site;
      if (z.roof) g.roof = true;
      if (z.windows === false) g.windows = false;
    }
    for (const g of groups.values()) {
      const xs0 = Math.min(...g.rects.map((r) => r[0])), zs0 = Math.min(...g.rects.map((r) => r[1]));
      const xs1 = Math.max(...g.rects.map((r) => r[2])), zs1 = Math.max(...g.rects.map((r) => r[3]));
      g.bbox = [xs0, zs0, xs1, zs1];
      g.area = g.rects.reduce((s, r) => s + (r[2] - r[0]) * (r[3] - r[1]), 0);
    }
    const ctx = raw.meta;
    // 传送点 / 单向滑索：原数据里写的是"某区域中心"，这里按同一规则解析成坐标
    //（取该区域 id 下面积最大的矩形，返回其中心）
    const zoneCenter = (zoneId) => {
      let best = null, bestArea = -1;
      for (const z of pp.zones) {
        if (z.id !== zoneId) continue;
        const area = (z.rect[2] - z.rect[0]) * (z.rect[3] - z.rect[1]);
        if (area > bestArea) { bestArea = area; best = z.rect; }
      }
      return best ? [(best[0] + best[2]) / 2, (best[1] + best[3]) / 2] : null;
    };
    const zoneIdOf = (v) => { const m = /\((["'])([^"']+)\1\)/.exec((v && v.$call) || ""); return m ? m[2] : null; };
    const teleporters = (Array.isArray(reg.teleporters) ? reg.teleporters : []).map((tp) => {
      const fromId = zoneIdOf(tp.from), toId = zoneIdOf(tp.to);
      return { name: tp.name, radius: tp.r, fromZone: fromId, toZone: toId, from: zoneCenter(fromId), to: zoneCenter(toId) };
    });
    const overrides = dropPlaceholders(colorize(reg.theme));
    const map = {
      id: reg.id, name: reg.name, en: reg.en, desc: reg.desc,
      source: { layoutVar: site.args[0].$var, paletteVar: site.args[1].$var, registryVar: regVar.name, registryLine: regVar.line },
      bounds: reg.bounds, wallHeight: reg.wallH, wallThickness: reg.wallT,
      theme: themeDefault ? mergeTheme(themeDefault, overrides) : overrides,
      themeOverrides: overrides,
      conversion: {
        note: "本作把官方地图俯视图栅格化成 1 格 = 1 米的可行走矩形集合，以下是转换工具留下的元数据",
        rotationSteps: ctx.rot, cellPixels: ctx.cellPx, gridWidth: ctx.gw, gridHeight: ctx.gh,
        offsetX: ctx.i0, offsetZ: ctx.j0, walkableCells: ctx.walkable, rectCount: ctx.rects, droppedRegions: ctx.dropped,
        siteReport: ctx.report,
      },
      stats: {
        zoneRects: pp.zones.length, zoneGroups: groups.size,
        siteKeys: Object.keys(pp.sites), tacticsPointsSnapped: snapped, teleporters: teleporters.length,
      },
      sites: pp.sites,
      spawns: pp.spawns,
      forced: raw.forced,
      zones: pp.zones,
      zoneGroups: [...groups.values()],
      tactics: pp.tactics,
      smoke: pp.smoke,
      teleporters,
      siteWalls: pp.siteWalls.map((w) => ({ ...w, rotY: Math.round(w.rotY * 1e6) / 1e6 })),
    };
    if (propsRaw && propsRaw[reg.id]) map.props = buildProps(propsRaw[reg.id]);
    out.push(map);
  }
  return out;
}

// ---------------------------------------------------------------- 俯视示意图
const PAL_FILL = { spawn: "#5fd068", ct: "#4aa3ff", a: "#f2a93b", b: "#c07cf0", c: "#3fd6c8", site: "#ff4655", mid: "#9aa7b4" };
const escapeXml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
function renderSvg(map, { tactics = false } = {}) {
  const S = 6, M = 56, TOP = 64;
  const { OX, OZ, MW, MH } = map.bounds;
  const W = MW * S + M * 2, H = MH * S + TOP + M;
  const X = (x) => M + (x - OX) * S, Y = (z) => TOP + (z - OZ) * S;
  const parts = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="'Microsoft YaHei','PingFang SC','Noto Sans SC','Segoe UI',sans-serif">`);
  parts.push(`<rect width="${W}" height="${H}" fill="#0b1219"/>`);
  parts.push(`<text x="${M}" y="38" fill="#eef3f7" font-size="24" font-weight="700">${escapeXml(map.name)} <tspan fill="#8b97a5" font-size="16" letter-spacing="3">${map.en}</tspan></text>`);
  const props = map.props && map.props.solidCount ? map.props : null;
  parts.push(`<text x="${W - M}" y="38" fill="#8b97a5" font-size="13" text-anchor="end">${map.stats.zoneGroups} 个区域 · ${map.stats.zoneRects} 个矩形 · 可行走 ${map.conversion.walkableCells} 格 · 包点 ${map.stats.siteKeys.join("/")}${props ? ` · 道具 ${props.count} 件` : ""}${tactics ? " · 叠加 AI 战术点" : ""}</text>`);
  for (let g = -80; g <= 80; g += 20) parts.push(`<line x1="${X(g)}" y1="${Y(OZ)}" x2="${X(g)}" y2="${Y(OZ + MH)}" stroke="#ffffff" stroke-opacity="0.05"/>`);
  for (let g = -80; g <= 80; g += 20) parts.push(`<line x1="${X(OX)}" y1="${Y(g)}" x2="${X(OX + MW)}" y2="${Y(g)}" stroke="#ffffff" stroke-opacity="0.05"/>`);
  parts.push(`<rect x="${X(OX)}" y="${Y(OZ)}" width="${MW * S}" height="${MH * S}" fill="none" stroke="#ff4655" stroke-opacity="0.5"/>`);
  for (const z of map.zones) parts.push(`<rect x="${X(z.rect[0])}" y="${Y(z.rect[1])}" width="${(z.rect[2] - z.rect[0]) * S}" height="${(z.rect[3] - z.rect[1]) * S}" fill="${PAL_FILL[z.pal] || PAL_FILL.mid}" fill-opacity="${z.pal === "site" ? 0.42 : 0.3}"/>`);
  for (const g of map.zoneGroups) {
    const [x0, z0, x1, z1] = g.bbox;
    parts.push(`<rect x="${X(x0)}" y="${Y(z0)}" width="${(x1 - x0) * S}" height="${(z1 - z0) * S}" fill="none" stroke="#ffffff" stroke-opacity="0.16"/>`);
  }
  // 道具 / 掩体的碰撞范围：深色小块
  for (const it of (props ? props.items : [])) for (const f of it.footprints) parts.push(`<rect x="${X(f.rect[0])}" y="${Y(f.rect[1])}" width="${(f.rect[2] - f.rect[0]) * S}" height="${(f.rect[3] - f.rect[1]) * S}" fill="#05090d" stroke="#7d8f9d" stroke-width="0.8"/>`);
  for (const [key, s] of Object.entries(map.sites)) {
    parts.push(`<rect x="${X(s.rect[0])}" y="${Y(s.rect[1])}" width="${(s.rect[2] - s.rect[0]) * S}" height="${(s.rect[3] - s.rect[1]) * S}" fill="none" stroke="#ff4655" stroke-width="2.5" stroke-dasharray="8 5"/>`);
    parts.push(`<text x="${X(s.center[0])}" y="${Y(s.center[1]) + 16}" fill="#ffffff" font-size="52" font-weight="900" text-anchor="middle" fill-opacity="0.85">${key}</text>`);
  }
  const dot = (p, color, r = 4.5) => parts.push(`<circle cx="${X(p[0])}" cy="${Y(p[1])}" r="${r}" fill="${color}" stroke="#0b1219" stroke-width="1.2"/>`);
  for (const p of map.spawns.atk) dot(p, "#5fd068");
  for (const p of map.spawns.def) dot(p, "#4aa3ff");
  // 传送点 / 单向滑索：带箭头的弧线
  for (const tp of map.teleporters || []) {
    if (!tp.from || !tp.to) continue;
    const [x1, y1] = [X(tp.from[0]), Y(tp.from[1])], [x2, y2] = [X(tp.to[0]), Y(tp.to[1])];
    const mx = (x1 + x2) / 2 - (y2 - y1) * 0.18, my = (y1 + y2) / 2 + (x2 - x1) * 0.18;
    parts.push(`<path d="M ${x1} ${y1} Q ${mx} ${my} ${x2} ${y2}" fill="none" stroke="#00e5ff" stroke-width="2.5" stroke-dasharray="7 4"/>`);
    const ang = Math.atan2(y2 - my, x2 - mx);
    parts.push(`<path d="M ${x2} ${y2} l ${-11 * Math.cos(ang - 0.4)} ${-11 * Math.sin(ang - 0.4)} l ${-4 * Math.cos(ang + 1.2)} ${-4 * Math.sin(ang + 1.2)} z" fill="#00e5ff"/>`);
    for (const [px, py] of [[x1, y1], [x2, y2]]) parts.push(`<circle cx="${px}" cy="${py}" r="6" fill="none" stroke="#00e5ff" stroke-width="2"/>`);
    parts.push(`<text x="${mx}" y="${my - 6}" fill="#00e5ff" font-size="10" font-weight="700" text-anchor="middle" paint-order="stroke" stroke="#0b1219" stroke-width="3">${escapeXml(tp.name)}</text>`);
  }
  // 区域标注：大区域直接写名字，小区域写编号并在图例中列出
  const small = [];
  const sorted = [...map.zoneGroups].sort((a, b) => b.area - a.area);
  for (const g of sorted) {
    const short = g.name.replace(/（.*?）/g, "").replace(/\(.*?\)/g, "").trim();
    const [x0, z0, x1, z1] = g.bbox;
    const w = (x1 - x0) * S, h = (z1 - z0) * S;
    const cx = X((x0 + x1) / 2), cz = Y((z0 + z1) / 2);
    if (g.area >= 34 && w >= 46 && h >= 16) {
      const size = Math.max(10, Math.min(15, Math.round(Math.sqrt(w * h) / 5.2)));
      parts.push(`<text x="${cx}" y="${cz + size * 0.36}" fill="#ffffff" font-size="${size}" font-weight="600" text-anchor="middle" paint-order="stroke" stroke="#0b1219" stroke-width="3">${escapeXml(short)}</text>`);
    } else {
      small.push(g);
      const n = small.length;
      parts.push(`<circle cx="${cx}" cy="${cz}" r="8" fill="#0b1219" stroke="#ffd27a"/><text x="${cx}" y="${cz + 3.6}" fill="#ffd27a" font-size="10" font-weight="700" text-anchor="middle">${n}</text>`);
    }
  }
  if (tactics && map.tactics) {
    const mark = (p, color, label) => { parts.push(`<rect x="${X(p[0]) - 4}" y="${Y(p[1]) - 4}" width="8" height="8" fill="${color}" transform="rotate(45 ${X(p[0])} ${Y(p[1])})"/>`); if (label) parts.push(`<text x="${X(p[0]) + 6}" y="${Y(p[1]) - 5}" fill="${color}" font-size="9">${escapeXml(label)}</text>`); };
    for (const [key, list] of Object.entries(map.tactics.holds || {})) for (const h of list) { mark(h.p, "#4aa3ff", ""); parts.push(`<line x1="${X(h.p[0])}" y1="${Y(h.p[1])}" x2="${X(h.look[0])}" y2="${Y(h.look[1])}" stroke="#4aa3ff" stroke-width="1" stroke-opacity="0.6"/>`); }
    for (const [key, list] of Object.entries(map.tactics.entries || {})) for (const e of list) { mark(e.p, "#ff9d3b", e.name); parts.push(`<circle cx="${X(e.via[0])}" cy="${Y(e.via[1])}" r="4" fill="none" stroke="#ff9d3b"/>`); }
    for (const [key, list] of Object.entries(map.tactics.staging || {})) for (const p of list) mark(p, "#ffd27a", "");
    for (const [key, list] of Object.entries(map.tactics.plantSpots || {})) for (const p of list) mark(p, "#ff4655", "下包");
    for (const [key, list] of Object.entries(map.tactics.retakeWatch || {})) for (const p of list) mark(p, "#9d7bff", "");
    for (const [side, bySite] of Object.entries(map.smoke || {})) for (const [key, list] of Object.entries(bySite)) for (const p of list) parts.push(`<circle cx="${X(p[0])}" cy="${Y(p[1])}" r="9" fill="none" stroke="#c0c8d0" stroke-dasharray="3 3"/>`);
  }
  // 图例
  const ly = TOP + 10;
  const legend = [["spawn", "进攻方出生点"], ["ct", "防守方出生点"], ["a", "A 区"], ["b", "B 区"], ["c", "C 区"], ["site", "包点"], ["mid", "中路/其它"]];
  legend.forEach(([k, label], i) => {
    parts.push(`<rect x="14" y="${ly + i * 22}" width="14" height="14" fill="${PAL_FILL[k]}" fill-opacity="0.75"/>`);
    parts.push(`<text x="34" y="${ly + i * 22 + 11}" fill="#dfe7ee" font-size="12">${label}</text>`);
  });
  let rows = legend.length;
  if (props) {
    const y = ly + rows * 22;
    parts.push(`<rect x="14" y="${y}" width="14" height="14" fill="#05090d" stroke="#7d8f9d"/>`);
    parts.push(`<text x="34" y="${y + 11}" fill="#dfe7ee" font-size="12">道具 / 掩体的碰撞范围（${props.solidCount} 件）</text>`);
    rows++;
  }
  if (small.length) {
    const sy = ly + rows * 22 + 22;
    parts.push(`<text x="14" y="${sy}" fill="#ffd27a" font-size="12" font-weight="700">小区域</text>`);
    small.forEach((g, i) => parts.push(`<text x="34" y="${sy + (i + 1) * 18}" fill="#c9d3dc" font-size="11">${i + 1} ${escapeXml(g.name)}</text>`));
  }
  if (tactics) {
    const ty = ly + rows * 22 + (small.length ? 40 + small.length * 18 : 0) + 10;
    [["#4aa3ff", "守点位置与朝向"], ["#ff9d3b", "进攻入口（○ 为途经点）"], ["#ffd27a", "进攻集结点"], ["#ff4655", "下包点"], ["#9d7bff", "回防架点"], ["#c0c8d0", "AI 烟雾落点"]].forEach(([c, label], i) => {
      parts.push(`<rect x="16" y="${ty + i * 22 + 2}" width="10" height="10" fill="${c}" transform="rotate(45 21 ${ty + i * 22 + 7})"/>`);
      parts.push(`<text x="34" y="${ty + i * 22 + 11}" fill="#c9d3dc" font-size="12">${label}</text>`);
    });
  }
  parts.push("</svg>");
  return parts.join("\n");
}

// ---------------------------------------------------------------- 协议常量
function buildProtocol() {
  const vars = load("maps-raw.json");
  const by = Object.fromEntries(vars.map((v) => [v.name, v.value]));
  return {
    _meta: { source: "联机版状态同步用的紧凑数组字段索引（行 38260–38341）与房间/事件名", notes: ["索引值即数组下标"] },
    roomOps: by.aa, gameEvents: by.ri, actorStateFields: by.je, matchStateFields: by.dn, statusEffects: by.vu,
    mapOrder: by.W0, defaultMap: by.So, roundsToWinOptions: by.yu, teamNames: by.Eo, teamSize: by.Pl,
  };
}

// ---------------------------------------------------------------- 规则常量
// 以下数值均直接取自源码（行号见 _meta），是各数据表字段被"如何使用"的规则
function buildRules() {
  return {
    _meta: {
      source: "对局类（行 51537–52105）、角色类（51232–51477）、开火与命中（24023–24053、51478–51536、52559–52734）、玩家输入与相机（52199–52448）、AI（52735–52740、52766–53496）、设置默认值（43744–43805）、画质档位（39897–40199、40212–40622）",
      notes: ["单位：秒、米、金币、度。标注 null 的项表示本作代码中不存在。"],
    },
    match: {
      teamSize: 5,
      offlineRoster: "玩家 + 4 名队友人机，对 5 名敌方人机；人机特工从其余特工中随机抽取",
      startCredits: 800,
      creditCap: 9000,
      roundsToWinOptions: [4, 7, 13],
      sideSwapAtRound: "先赢 N 回合的设置下，在第 N 回合开始时双方换边",
      onSideSwap: "金币重置为 800、武器重置为经典手枪、护甲清零、连败计数清零",
      buyPhaseSeconds: 25,
      roundSeconds: 100,
      postRoundSeconds: 5.5,
      states: ["idle", "buy", "live", "planted", "post", "ended"],
      stateFlow: "idle → buy（买枪阶段，出生点屏障升起）→ live（战斗阶段）→ 下包后 planted → post（结算展示）→ 下一回合的 buy；任一方先达到获胜回合数后进入 ended",
      roundStartReset: "每回合开始：所有技能充能清零（只有免费招牌技能回到初始充能数，买来没用的充能作废）、弹匣与备弹补满、场上的技能效果全部清除",
      buyPhaseBarriers: "买枪阶段出生点屏障实体化并挡子弹，阶段结束时落下",
      roundIncome: { win: 3000, lose: 1900, lossStreakStep: 500, lossStreakCountedMax: 2, attackerPlantBonus: 300, note: "回合收入在下一回合开始时结算；首回合与换边后的第一回合不发" },
      killRewardCredits: null,
      killRewardNote: "购买菜单底部写有「击败敌人 +200」，但代码中没有任何击杀加钱的逻辑——本作自身的不一致",
      survivedKeepsWeapons: "回合结束时存活则保留武器与护甲；阵亡则下回合只剩经典手枪且护甲为 0",
      buyRules: {
        when: "仅买枪阶段且角色存活",
        weapon: "替换同槽位武器（手枪槽 / 主武器槽）；若被替换的枪是本回合买的则全额退款",
        armor: "轻型 25 护甲 400 / 重型 50 护甲 1000；已达到该护甲值则不可买；同回合升级会退回差价",
        ability: "大招与免费招牌技能不可购买；按单个充能计费；充能满时不可买",
        sell: "只能退回本回合购买的武器 / 护甲 / 技能，全额退款",
      },
      ultPoints: { perKill: 1, perDeath: 1, perPlant: 1, perDefuse: 0, requiredPerAgent: "见 agents.json 各特工 x.ult（7 / 8 / 9）", carry: "点数跨回合保留，换边不重置" },
      assists: "对被击杀者造成过 ≥ 40 伤害的队友记 1 次助攻",
    },
    spike: {
      carrier: "每回合随机一名进攻方携带",
      states: ["carried", "planted", "dropped", "defused", "exploded"],
      plantSeconds: 4,
      plantRequires: "回合处于 live 状态、携带者存活且站在包点矩形内；被定身或离开包点会中断",
      timerSeconds: 45,
      defuseSeconds: 7,
      defuseRange: { horizontal: 1.7, vertical: 1.5 },
      defuseInterrupt: "中断后进度归零，需从头拆；拆到 3.5 秒时只有一次高音提示，不是检查点",
      defuserLimit: "同一时刻只能有一人在拆",
      pickupRange: 1.3,
      drop: "携带者阵亡时爆能器掉在其位置，进攻方靠近 1.3 米内自动拾取",
      explosion: { radius: 30, damage: "400 × (1 − 距离/30) + 20，走普通伤害结算（护甲吸收 66%）", winner: "atk" },
      beep: "间隔 max(0.13, 0.12 + 0.9 × 剩余时间/45) 秒；剩余不足 10 秒改用高音",
      roundEnd: {
        attackersAllDead: "未下包 → 防守方胜；已下包 → 不结束，防守方仍需拆除",
        defendersAllDead: "进攻方胜（已下包时立即判定，不必等爆炸）",
        timeUp: "未下包 → 防守方胜",
      },
      matchEnd: "任一方先达到获胜回合数即结束；没有加时与平局处理",
    },
    actor: {
      radius: 0.38, heightStanding: 1.8, heightCrouched: 1.25, eyeBelowTop: 0.18, crouchLerpRatePerSec: 7,
      hp: 100, shieldMax: 50, gravity: 18, stepUpHeight: 0.45, fallDeathY: -30,
      jumpVelocity: 6.3, jumpVelocityWhenSlowed: 4.2, rootedCannotJump: true,
      jumpDerived: "推算值：跳跃高度 = 初速² ÷ (2 × 重力) ≈ 1.1 米，滞空约 0.7 秒",
      armorAbsorbShare: 0.66,
      armorFormula: "吸收量 = min(护甲, 伤害 × 0.66)；生命扣除 = 伤害 − 吸收量",
      vulnerableMultiplier: 2,
      damageOnlyInStates: ["live", "planted", "post"],
      slots: ["主武器", "手枪", "近战", "爆能器"],
    },
    movement: {
      baseSpeed: "取自所持武器的 speed 字段（默认 5.73 米/秒）",
      multipliers: { crouch: 0.44, walk: 0.57, slowStatus: 0.5, stimStatus: 1.1, ads: "武器的 ads.moveMul" },
      adsMoveMulAppliesWhen: "开镜进度 > 0.5",
      footstep: { minSpeed: 3.9, distancePerStep: 2.25, noiseRadius: 15, note: "静步（×0.57）与下蹲（×0.44）时速度低于 3.9，不发出脚步声" },
      damping: "所有平滑都走同一个与帧率无关的阻尼函数 dt(cur, target, k, dtime) = cur + (target − cur) × (1 − e^(−k × dtime))",
      playerVelocity: "玩家的水平速度用阻尼逼近目标速度：输入方向与当前速度相反时 k = 34，有输入时 k = 21，没有输入时 k = 24；差值小于 0.05 米/秒时直接吸附到目标值",
      botVelocity: "人机的水平速度同样用阻尼逼近，k = 12（停下时 14）",
      overrides: "冲刺（dash）与定身（root）直接改写水平速度，不走阻尼",
    },
    input: {
      mouse: {
        left: "开火；施放已选中的技能；手持爆能器时在包点内按住安装",
        right: "开镜（冥驹两档：1 倍 → 2 倍 → 收起）；近战重击；经典手枪三连发；取消已选中的技能",
        wheel: "在已有的武器间循环",
      },
      keys: {
        "W A S D / 方向键": "移动（斜向归一化）",
        Shift: "静步",
        "Ctrl / V": "下蹲",
        Space: "跳跃（被定身时不能跳）",
        "1 / 2 / 3 / 4": "主武器 / 手枪 / 近战 / 爆能器",
        R: "换弹",
        Y: "检视武器",
        G: "丢掉主武器或手枪（落在身前 0.9 米）",
        F: "按住：安装 / 拆除爆能器；点按：拾取脚边的武器",
        B: "购买菜单",
        Tab: "计分板（按住显示）",
        Escape: "暂停 / 继续",
        C: "基本技能",
        Q: "付费技能",
        E: "招牌技能",
        X: "大招",
        Enter: "联机大厅里发送聊天消息",
      },
      abilityKeys: "cast = fire 的技能按键后进入待发状态，左键施放并显示放置预览；再按同一个键或右键取消。其它技能按键即施放。被标记为 freeCast 的技能（已放置装置的回收等）按键直接施放",
      pickupRules: "正在安装 / 拆除、当前能下包或能拆包时不拾取",
      preFireBuffer: { semiAuto: 0.18, burst: 0.2, note: "按下开火后这段时间内只要武器恢复可开火就会开火" },
      pointerLock: "进入对局时请求鼠标指针锁定（优先未加工的原始输入），失败自动重试 4 次（间隔 0.26 秒）；按 Esc 或切出页面会解锁并暂停",
      sensitivity: "每像素转角 = 设置灵敏度 × 0.07 度 × 开镜系数；开镜系数 = 1 + (开镜灵敏度设置 − 1) × 当前武器的开镜进度",
      pitchLimitRad: 1.5,
      recoilControl: "开火后 0.1 秒内向下移动鼠标会直接抵消垂直后坐，实现压枪；停火 0.1 秒后后坐以 k = 10 回正",
      drone: "操控无人机时：WASD 平移、空格上升、Ctrl 下降、鼠标转向、C 或右键召回",
    },
    camera: {
      viewModel: "第一人称武器模型放在独立场景里，不在主相机的近裁剪面内",
      adsFov: "开镜时视场角 = 2 × atan(tan(基础视场角 ÷ 2) ÷ 倍率)，以 k = 22 平滑过渡",
      eyeHeight: "相机高度取眼高，下蹲与落地时以 k = 40 平滑",
      viewBob: "开启视角摆动时：相位速度 5 + 水平速度 × 1.4，幅度 0.008 × min(1, 速度 ÷ 5.4) 米",
      landingDip: "落地时相机下沉 0.045 米，以每秒 5 的速度恢复",
      kick: "开火与受击各有俯仰 / 翻滚冲击（k = 20 / 14）；开火与受击的俯仰冲击会计入瞄准方向",
      rotation: "相机旋转 = 俯仰 + 后坐俯仰 + 冲击俯仰，偏航 + 后坐偏航，翻滚 = 冲击翻滚（YXZ 顺序）",
      spectate: "阵亡后镜头在死亡处停留 1.6 秒（缓慢升高并看向击杀者），之后切换到存活队友的第一人称视角，左键切换队友",
    },
    abilities: {
      keys: { c: "基本技能（可购买充能）", q: "付费技能（可购买充能）", e: "招牌技能（每回合免费补充）", x: "大招（点数够了才能用）" },
      cast: "cast = fire 的技能先待发再左键施放；没有 cast 字段的技能按键即施放",
      previews: { ground: "地面圆形范围（pvRange 为施放距离，pvRadius 为半径）", point: "指向一个点（pvRange 为施放距离）", wall: "沿一面墙放置", wire: "沿一条绳线放置" },
      statusEffects: ["flash", "near", "slow", "vuln", "stim", "root", "heal", "reveal", "suppress"],
      skyMap: "幽影的黑瘴、布雷姆的空投烟幕这类烟雾技能会打开俯视的战术地图，玩家选点后按 E 确认施放",
      implementation: "每个技能是一段专门的实现代码（行 19612–30288），数据里只有名称、价格、充能、施放方式与描述文本",
    },
    weaponHandling: {
      equipTimeFactor: "切枪后需经过 equip × 0.85 才能开火",
      reload: "换弹期间不能开火；切枪会打断换弹；弹匣打空且还有备弹时 0.25 秒后自动换弹",
      adsTransitionSeconds: 0.16,
      adsAllowedWhen: "武器有开镜定义、未在换弹、切枪时间已过 80%、未在安装爆能器",
      lmgHeat: "每发 +0.08（上限 1.2），停火后每秒 −0.5；射速 = rpm + (rpmMax − rpm) × min(1, heat)，约 12.5 发升到最高",
      burst: "经典手枪右键三连发，射速取 burstRpm",
      stimFireRateMul: 1.1,
    },
    spread: {
      unit: "度（圆锥半角），弹着点在盘内均匀分布",
      speedRatio: "r = 水平速度 ÷ 所持武器 speed",
      formula: "r ≤ 0.02 取 stand；0.02 < r ≤ 0.57 在 stand 与 walk 间线性插值；r > 0.57 在 walk 与 run 间插值（上限 1）；离地取 jump",
      modifiers: ["下蹲进度 > 0.5 时乘 crouchMul", "开镜进度 > 0.5 时乘 ads.spreadMul", "狙击枪未开镜（开镜进度 < 0.6）时散布不低于 unscoped × r", "连射时再加 min(sprayMax, 弹序 × spray)"],
      shotgun: "霰弹枪每颗弹丸在 (散布 + cone) 的圆锥内随机",
      recoilRecovery: "停火超过 0.12 秒后，弹序每秒回落 (弹序 × 9 + 14)",
      recoilAim: "武器的后坐力模式 rv / rh 逐发累加到视角的俯仰 / 偏航上（经 recoil.p / recoil.y 参与瞄准方向）",
    },
    hitboxes: {
      note: "高度随下蹲等比缩放（系数 = 当前身高 / 1.8）",
      head: { shape: "球", radius: 0.185, centerYStanding: 1.64 },
      body: { shape: "圆柱", radius: 0.3, yStanding: [0.74, 1.47] },
      legs: { shape: "圆柱", radius: 0.25, yStanding: [0, 0.74] },
      maxRange: 150,
    },
    penetration: {
      maxThicknessByPenLevel: [0, 0.8, 1.5, 3],
      maxWallsByPenLevel: "能穿透的墙数等于武器的穿透等级（1 级 1 面、2 级 2 面、3 级 3 面）",
      rules: ["每穿一面墙伤害乘以武器的 penMul", "碰撞盒自身的 pen 字段为 0 时完全不能被穿透", "穿出后剩余射程必须大于 0.5 米", "打到角色即停止，不能穿人", "距离衰减按实际飞行路径（含穿墙段）计算"],
    },
    falloff: "取距离 ≥ 阈值的最后一段；无 falloff 表的武器没有距离衰减",
    melee: { light: { damage: 50, range: 2.4, intervalSeconds: 0.4 }, heavy: { damage: 75, range: 2.7, intervalSeconds: 0.95 }, backstabMultiplier: 2, coneDot: 0.55 },
    noise: { footstep: 15, shot: 48, silencedShot: 22, plant: 60, note: "AI 听到的半径 = 噪声半径 × 该难度的 hear 系数" },
    rangeMode: {
      entry: "训练场",
      credits: 9000, timer: Infinity,
      respawnSeconds: { player: 3, bot: 4 },
      respawnWeaponPool: ["vandal", "phantom", "spectre", "sheriff", "operator", "bulldog"],
      note: "玩家固定在 (0, 18) 复活；敌人分布在 13 个固定点并不断刷新",
    },
    bot: {
      difficulty: {
        easy: { label: "简单", reactSeconds: 0.6, aimErrorDeg: 4.4, errorDecayPerSec: 1, headshotChance: 0.04, turnRadPerSec: 4, hearMul: 0.55, burstMul: 0.6 },
        normal: { label: "普通", reactSeconds: 0.36, aimErrorDeg: 2.7, errorDecayPerSec: 1.8, headshotChance: 0.14, turnRadPerSec: 6.5, hearMul: 0.8, burstMul: 0.8 },
        hard: { label: "困难", reactSeconds: 0.23, aimErrorDeg: 1.7, errorDecayPerSec: 2.8, headshotChance: 0.27, turnRadPerSec: 9, hearMul: 1, burstMul: 1 },
        brutal: { label: "无畏", reactSeconds: 0.14, aimErrorDeg: 1, errorDecayPerSec: 4.2, headshotChance: 0.4, turnRadPerSec: 12, hearMul: 1, burstMul: 1 },
      },
      perception: {
        maxRange: 130,
        inView: "正前方夹角 < 60°；或 30 米内 < 110°；或 6 米内任意方向；或 45 米内正在快速移动（> 3.2 米/秒）；或被揭露 / 全队近期目击 / 刚打中自己 / 刚在附近开枪",
        lineOfSight: "到头部或胸口的射线不被墙阻挡，且不被烟雾遮挡",
        teamKnowledge: "同一队的人机共享敌人最后目击位置",
        onHurt: "反应时间缩短为正常的 45%",
        blind: "自己被致盲且剩余超过 0.25 秒时看不到任何东西",
        extras: "以下情况即使不在视野内也当作可见：目标被揭露；全队 1.5 秒内目击过；2.5 秒内打中过自己；目标在 3 秒内听到的声响位置 7 米以内",
      },
      thinkRates: {
        perceiveSeconds: [0.11, 0.16], decideSeconds: [0.35, 0.5], abilitiesSeconds: [0.7, 1.6],
        note: "每个人机独立计时并带随机抖动；移动、转向、瞄准、开火与爆能器处理每帧执行",
      },
      aim: "误差幅度 → aimErr × (0.34 + 目标速度 × 0.05 + 自身速度 × 0.08 + 距离 × 0.014) × (1 − 0.4 × 跟踪进度)，以 errDecay 速率收敛",
      fire: "需等反应时间结束且瞄准误差角小于阈值（> 32 米 0.05 弧度，> 16 米 0.09，更近 0.16）；步枪 / 机枪在 15 米外打 2–4 发点射再停 0.2–0.42 秒",
      roundPlan: {
        site: "每回合随机选进攻包点，35% 概率换到与上回合不同的点",
        execDelaySeconds: [4, 20],
        defenderAssignment: { twoSites: ["A", "A", "B", "MID"], twoSitesFiveBots: ["A", "A", "B", "B", "MID"], threeSites: "A / B / C 各一人，其余在 MID 与包点间交替" },
        rotation: "8 秒内全队在某包点 30 米内目击 ≥ 3 名敌人即判定为进攻方向，2–6 秒后转点",
      },
      buyPriority: ["operator", "odin", "vandal", "phantom", "outlaw", "guardian", "bulldog", "judge", "ares", "spectre", "stinger", "marshal", "bucky"],
      buyLogic: "没有主武器时在买得起的前 4 把里按 1/(名次+1) 加权随机；第 3 回合之后若金币 < 2000 且战绩 < 2 杀/死，30% 概率省钱；有主武器且 ≥ 1600 时把手枪换成正义，否则 ≥ 800 买正义 / ≥ 500 买鬼魅；护甲 ≥ 1000 买重型、≥ 400 买轻型；技能在金币 ≥ 价格 + 150 且没有充能时 90% 概率各买一个",
    },
    defaults: {
      localStorageKey: "valor_web_settings_v1",
      settings: { sens: 0.5, adsSens: 1, fov: 71, volume: 0.7, resScale: 100, shadow: "medium", fxLevel: "medium", fpsCap: 0, dynRes: true, targetFps: 60, outline: true, postFx: "high", autoQuality: true, immersive: true, difficulty: "normal", map: "ascent", roundsToWin: 7, crosshair: { color: "#00ffcc", size: 7, gap: 3, thick: 2, dot: false, outline: true }, showFps: false, bob: true },
      crosshairColor: "#00ffcc",
    },
    storage: {
      "valor_web_settings_v1": "设置",
      "valor_web_skins_v1": "已拥有 / 选用的武器皮肤",
      "valor.nick": "联机昵称",
      "valor.server": "联机服务器地址（也可用网址参数 server 指定）",
    },
    skins: {
      count: 18,
      rarities: ["普通", "稀有", "史诗", "传说", "至臻"],
      byRarity: { 普通: 1, 稀有: 3, 史诗: 5, 传说: 6, 至臻: 2 },
      patternStyles: 18,
      note: "皮肤 = 三种颜色 + 粗糙度 / 金属度 + 一种花纹样式（着色器）+ 边缘光 / 发光；定义在行 47663 起，未导出",
    },
    graphics: {
      renderer: "WebGL2；ACES 色调映射；输出 sRGB；开启后期时画布本身不抗锯齿，改在离屏目标里做 MSAA",
      lights: {
        mainScene: "半球光 + 一盏带阴影的方向光（太阳）；颜色与强度取自地图主题，没有第二盏带阴影的光源",
        sun: { intensityDefault: 2.6, shadowBoxHalfSize: 48, shadowNear: 1, shadowFar: 220, bias: -0.0006, normalBias: 0.05, note: "阴影只覆盖玩家周围 96 × 96 米的范围" },
        environment: "用天空着色器烘焙一张 PMREM 环境贴图作为场景的环境反射，强度 0.5；烘焙成功时半球光强度 × 0.62、曝光 × 0.95",
        viewModel: "第一人称武器的独立场景：独立相机（视场 62°，近 0.01，远 10）+ 半球光 + 方向光 + 房间环境贴图（强度 0.6）",
        fog: "线性雾，颜色与起止距离取自地图主题",
      },
      staticGeometry: "地图的静态几何按材质分桶、再按空间格子合并成少量大网格（一个桶的三角形总数不超过 4000 时整桶合并成一个网格，否则每格一个），以此压低绘制次数",
      fxLevel: { values: ["low", "medium", "high"], particleScale: { low: 0.5, medium: 1, high: 1.5 }, note: "特效等级，控制粒子特效的规模" },
      outline: "人物描边开关：敌人可见时显示描边；被揭露的敌人隔墙也显示",
      firstRunPresets: { 0: "软件渲染 / 移动 GPU：后期关、阴影关、特效低、分辨率 75%、描边关", 1: "Intel 核显：后期低、阴影低、特效中、分辨率 90%" },
      camera: { fovDefault: 71, menuFov: 55, near: 0.06, far: 600 },
      shadowLevels: { off: null, low: { mapSize: 1024, updateEveryFrames: 2 }, medium: { mapSize: 2048, updateEveryFrames: 1 }, high: { mapSize: 4096, updateEveryFrames: 1 } },
      shadow: "单张太阳方向光阴影贴图，跟随玩家移动并对齐纹素；帧时间均值 > 29 毫秒时强制至少每 2 帧才更新",
      postLevels: { lite: { msaa: 4, ao: false, bloomLevels: 0, sharpen: 0, grain: 0, vignette: 0, bloom: 0 }, low: { msaa: 2, ao: false, bloomLevels: 4, sharpen: 0, grain: 0, vignette: 0.3, bloom: 0.24 }, high: { msaa: 4, ao: true, bloomLevels: 5, sharpen: 0.32, grain: 0.02, vignette: 0.32, bloom: 0.24 } },
      autoQuality: {
        windowSeconds: 0.8,
        downWhenBelow: "目标帧率 × 0.85（低于 × 0.6 时一次降两档）；每次降档后 2 个窗口内不再降档",
        upWhenAbove: "目标帧率 × 0.97 连续 needGood 个窗口（初始 10）；每次升档后 6 个窗口内不再升档",
        antiOscillation: "升档后 8 个窗口内又掉帧的话，needGood 翻倍（最多 120），之后要连续更久的好帧率才会再升档",
        levels: ["用户设置", "后期降为低", "后期低 + 阴影低", "后期关", "后期关 + 阴影低", "后期关 + 阴影关"],
      },
      dynamicResolution: {
        windowSeconds: 0.6, minScale: 0.5, maxScale: 1, step: 0.1,
        downWhenBelow: "目标 × 0.88 时 × 0.92（低于 × 0.6 时 × 0.82）",
        upWhenAbove: "目标 × 0.98 连续 5 个窗口后 × 1.08",
        lock: "每次调整后 6 个窗口内不再调整；如果一次降档紧跟在升档之后，12 个窗口内不再升",
      },
      gpuTiers: { 0: "软件渲染 / 移动 GPU：首次运行直接用最低档", 1: "Intel 核显：中档", 2: "其它" },
      frameCap: "默认不限；设置后按累积时间跳帧",
    },
    newerBuild: {
      capturedAt: "2026-12-08 21:29（本地时间）；本数据集其余内容基于同日 17:53 的构建",
      note: "线上版本在导出期间更新过一次。两版按语法单元对比，差异只有下面几处（另有两千多处是压缩器重新分配变量名）；武器、特工、地图、道具、协议的数据表没有变化",
      readableSource: "raw/game.zh.latest.js",
      changes: [
        "地图边界：取全部区域矩形的外接矩形，向外扩 0.5 米，在四周加 2 米厚、40 米高的隐形石墙（行 41939–41960）",
        "卡墙脱身：角色存活且位置超出外接矩形 1.5 米以上时，或出生时，自动找空位——先把位置夹回外接矩形内 0.6 米处，再由近及远（半径 6 米、16 米、24 米，步长 0.4 米，优先可行走的格子）找一个不被碰撞盒挡住的位置（行 51470–51474、51517–51534）",
        "物理新增两个查询：blockedAt 判断一个圆是否与实心碰撞盒相交（只算离地 0.45 米以上）；findFree 螺旋向外找最近的空位（行 40734–40762）",
        "自动画质暂停：视野角变化超过 0.4 度后 1.5 秒内、以及开镜期间，暂停自动画质和动态分辨率的判定（行 40450–40462、40515–40518、54355–54359）",
        "自动画质防抖加强：每次降档后 needGood 乘 1.6，上限从 120 提高到 300（行 40472–40477）",
        "动态分辨率防抖加强：一次降档紧跟在升档之后时，禁升时长逐次翻倍（12 → 24 → 48 …最多 400 个窗口），并把当前分辨率记为上限；连续 200 次判定稳定后上限每次放宽 0.1，到 1 为止解除（行 40528–40546）",
      ],
    },
  };
}

// ---------------------------------------------------------------- 主流程
fs.mkdirSync(path.join(outDir, "maps"), { recursive: true });
fs.mkdirSync(path.join(outDir, "overviews"), { recursive: true });
const write = (name, data) => fs.writeFileSync(path.join(outDir, name), JSON.stringify(data, null, 1), "utf8");

const weapons = buildWeapons();
write("weapons.json", weapons);
console.log(`weapons.json  ${weapons.weapons.length} 把武器`);

const agents = buildAgents();
write("agents.json", agents);
console.log(`agents.json    ${agents.count} 位特工${agents.missing.length ? `  缺: ${agents.missing}` : ""}${agents.extra.length ? `  多: ${agents.extra}` : ""}`);

const maps = buildMaps();
const index = [];
for (const map of maps) {
  write(`maps/${map.id}.json`, map);
  fs.writeFileSync(path.join(outDir, "overviews", `${map.id}.svg`), renderSvg(map, { tactics: false }), "utf8");
  fs.writeFileSync(path.join(outDir, "overviews", `${map.id}.tactics.svg`), renderSvg(map, { tactics: true }), "utf8");
  index.push({
    id: map.id, name: map.name, en: map.en, desc: map.desc, sites: map.stats.siteKeys,
    zoneGroups: map.stats.zoneGroups, zoneRects: map.stats.zoneRects, walkableCells: map.conversion.walkableCells,
    siteReport: map.conversion.siteReport, skylineStyle: map.theme.skyline ? map.theme.skyline.style : null,
    teleporters: map.teleporters,
    ...(map.props ? { props: { count: map.props.count, solid: map.props.solidCount } } : {}),
  });
  console.log(`maps/${map.id}.json`.padEnd(22) + `${map.name}  区域 ${map.stats.zoneGroups}  矩形 ${map.stats.zoneRects}  可走 ${map.conversion.walkableCells}  包点 ${map.stats.siteKeys.join("/")}  传送点 ${map.teleporters.length}  吸附修正 ${map.stats.tacticsPointsSnapped} 点${map.props ? `  道具 ${map.props.count} 件（带碰撞 ${map.props.solidCount}）` : ""}`);
}
write("maps/index.json", index);
// 俯视图索引页：用浏览器打开即可查看 12 张图
fs.writeFileSync(path.join(outDir, "overviews", "index.html"), `<!doctype html><html lang="zh"><head><meta charset="utf-8"><title>契约战域 · 地图俯视布局</title><style>
body{margin:0;background:#0b1219;font-family:"Microsoft YaHei","PingFang SC","Noto Sans SC",sans-serif}
h1{color:#eef3f7;font-size:22px;margin:18px 22px 6px}p{color:#8b97a5;font-size:13px;margin:0 22px 14px}
.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;padding:0 22px 22px}
figure{margin:0;background:#111a24;border:1px solid #22303d}img{display:block;width:100%;height:auto}
figcaption{color:#dfe7ee;font-size:14px;padding:6px 8px}</style></head><body>
<h1>契约战域 · ${index.length} 张地图俯视布局</h1>
<p>由数据集绘制：1 格 = 1 米。绿色为进攻方出生点，蓝色为防守方出生点，红框为包点，深色小块为挡人挡子弹的道具。上北下南，进攻方在下。单张图的矢量版本（&lt;id&gt;.svg）与叠加了 AI 战术点的版本（&lt;id&gt;.tactics.svg）在同目录。</p>
<div class="grid">${index.map((m) => `<figure><img src="${m.id}.svg" loading="lazy"><figcaption>${m.name} · ${m.en.toUpperCase()} · 包点 ${m.sites.join("/")} · 道具 ${m.props ? m.props.count : 0} 件</figcaption></figure>`).join("")}</div></body></html>`, "utf8");
// 道具构建器与通用散布器的规则，配合各地图 JSON 里的 props 使用
write("maps/prop-builders.json", {
  _meta: {
    source: "道具构建器（行 30300–30548）与通用散布器 tn()（行 30743–30778）",
    notes: ["label（中文名）是按几何形状与材质读出来的，不是本作里的叫法", "参数里的颜色为 0xRRGGBB 整数", "每张地图实际放置的道具见 maps/<id>.json 的 props"],
  },
  scatter: {
    seed: "每张地图在 props 方法里传入，各图不同（见各地图 props.scatter）",
    rules: [
      "按区域 id 首次出现的顺序逐个处理",
      "取该区域 id 下面积最大的矩形的中心，在其周围 ±3 米内用随机数取 8 个候选点",
      "候选点周围 clear 半径内（默认 2.2 米，按 0.5 米步长采样）必须全部可行走，且与已放置的道具相距不小于 minGap（默认 5.5 米）；取第一个满足的候选点，都不满足则该区域不放",
      "包点：木箱 1.5 米，并在 (+1.7, +0.2) 处再放一个 1.3 米的木箱（该处可行走时）",
      "出生点：50% 木箱 1.4 米，50% 木桶",
      "A / B / C 区：30% 棚摊（3.2 × 1.6）、20% 长椅、25% 木箱 1.4 米、25% 木桶",
      "其它区域：40% 石柱（1.2 米宽、与墙同高）、30% 木箱 1.4 米、30% 木桶",
    ],
  },
  builders: Object.fromEntries(Object.entries(PROP_BUILDERS).map(([id, b]) => {
    let solid = false;
    try {
      solid = b.foot([]).length > 0;
    } catch {
      solid = false;
    }
    return [id, { label: b.label, params: b.params, solid, note: b.note }];
  })),
});
if (fs.existsSync(path.join(dataDir, "theme-default-raw.json"))) write("maps/theme-default.json", { _meta: { source: "默认地图主题 _x（行 38195–38233）；各地图的 theme 是它与地图自身覆盖项的深合并" }, theme: buildThemeDefault() });

const rules = buildRules();
write("rules.json", rules);
console.log("rules.json    规则常量");

const protocol = buildProtocol();
write("protocol.json", protocol);
console.log("protocol.json  字段表 " + Object.keys(protocol.actorStateFields).length + " / " + Object.keys(protocol.matchStateFields).length);
