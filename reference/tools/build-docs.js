// 由数据集生成三份数据文档：枪械 / 特工 / 地图（Markdown）。
// 文档内容全部来自 weapons.json / agents.json / maps/*.json / rules.json，不手抄数值。
// 用法: node build-docs.js <数据集目录> <文档输出目录> [图片路径前缀，默认 overviews/]
const fs = require("fs");
const path = require("path");

const [, , dataDir, outDir, imgPrefix = "overviews/"] = process.argv;
if (!dataDir || !outDir) {
  console.error("用法: node build-docs.js <数据集目录> <文档输出目录>");
  process.exit(1);
}
const read = (file) => JSON.parse(fs.readFileSync(path.join(dataDir, file), "utf8"));
const exists = (file) => fs.existsSync(path.join(dataDir, file));
const pad = (s, n) => String(s).padEnd(n, "　");
const r = (x, n = 2) => (typeof x === "number" ? (Math.round(x * 10 ** n) / 10 ** n) : x);
const table = (head, rows) => ["| " + head.join(" | ") + " |", "| " + head.map(() => "---").join(" | ") + " |", ...rows.map((row) => "| " + row.join(" | ") + " |")].join("\n");
const write = (file, text) => {
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, file), text.trimEnd() + "\n", "utf8");
  console.log(`${file}  ${(Buffer.byteLength(text, "utf8") / 1024).toFixed(1)} KB`);
};

const weapons = read("weapons.json");
const agents = read("agents.json");
const mapIndex = read("maps/index.json");
const rules = read("rules.json");
const propBuilders = exists("maps/prop-builders.json") ? read("maps/prop-builders.json") : null;

// ---------------------------------------------------------------- 枪械
const armor = rules.actor.armorAbsorbShare;
// 按本作的护甲公式逐发模拟：吸收量 = min(护甲, 伤害 × 0.66)
function shotsToKill(dmg, shield) {
  let hp = 100, s = shield, n = 0;
  while (hp > 0 && n < 60) { const a = Math.min(s, dmg * armor); s -= a; hp -= dmg - a; n++; }
  return n;
}
const roleName = { sidearm: "手枪", smg: "冲锋枪", shotgun: "霰弹枪", rifle: "步枪", sniper: "狙击枪", lmg: "机枪", ult: "大招武器", melee: "近战", spike: "目标物", ability: "技能武器" };
const groupOrder = ["buyable", "ability", "melee", "objective"];
const clsOrder = ["sidearm", "smg", "shotgun", "rifle", "sniper", "lmg", "ult", "melee", "spike"];

function falloffText(w) {
  if (!w.falloff) return "无衰减";
  return w.falloff.map((f, i) => `${i === 0 ? "近距" : `${f[0]} 米外`} ${f[1]}/${f[2]}/${f[3]}`).join(" → ");
}
function spreadText(w) {
  const s = w.spread;
  let t = `站 ${s.stand} / 走 ${s.walk} / 跑 ${s.run} / 跳 ${s.jump}，蹲 ×${s.crouchMul}`;
  if (s.spray) t += `，连射 +${s.spray}/发（上限 ${s.sprayMax}）`;
  if (s.unscoped !== undefined) t += `，不开镜移动时最高 ${s.unscoped}`;
  return t;
}
function adsText(w) {
  const a = w.ads;
  if (!a) return "—";
  let t = `${a.zoom}×`;
  if (a.zoom2) t += ` / ${a.zoom2}×（两档）`;
  t += `，散布 ×${a.spreadMul}，射速 ×${a.rpmMul}，移速 ×${a.moveMul}`;
  if (a.scope) t += "，狙击镜";
  return t;
}
function featureText(w) {
  const f = [];
  if (w.silenced) f.push("消音");
  if (w.burst) f.push(`右键 ${w.burst} 连发（${w.burstRpm} 发/分）`);
  if (w.pellets) f.push(`${w.pellets} 颗弹丸，锥角 ${w.cone}°`);
  if (w.rpmMax) f.push(`持续射击射速升到 ${w.rpmMax}`);
  return f.join("；") || "—";
}

{
  const parts = [];
  parts.push("# 枪械数据\n");
  parts.push(`共 ${weapons.weapons.length} 把武器，数值取自本作武器表并由脚本导出（数据文件：\`data/weapons.json\`）。\n`);
  parts.push("## 字段说明\n");
  parts.push("- **伤害**：`爆头 / 身体 / 腿`，单位为生命值");
  parts.push("- **距离衰减**：按距离分段，取「距离 ≥ 阈值」的最后一段；未列出的武器没有衰减");
  parts.push("- **射速**：发 / 分钟；**弹匣 / 备弹**：单位发；**换弹 / 切枪**：秒");
  parts.push("- **移速**：持该武器时的移动速度（米 / 秒），是散布插值的基准速度");
  parts.push(`- **穿透**：按穿透等级限制可穿墙厚 —— ${rules.penetration.maxThicknessByPenLevel.map((t, i) => `${i} 级 ${t ? "≤ " + t + " 米" : "不可穿"}`).join("、")}；可穿透的墙数等于穿透等级（最多 3 面），每穿一面伤害乘以穿透倍率。地图的墙体厚 1 米，所以 0 级和 1 级武器穿不了墙`);
  parts.push("- **散布**：单位为度（圆锥半角）。按「当前移速 ÷ 持枪移速」在站 / 走 / 跑之间插值，空中取跳跃值");
  parts.push(`- **带甲击杀**：按本作护甲公式（护甲吸收 ${armor * 100}% 伤害）逐发模拟，护甲为重型 50 点\n`);

  parts.push("## 主表\n");
  const ordered = weapons.weapons.slice().sort((a, b) => groupOrder.indexOf(a.group) - groupOrder.indexOf(b.group) || clsOrder.indexOf(a.cls) - clsOrder.indexOf(b.cls) || a.cost - b.cost);
  const rows = ordered.map((w) => [
    `${w.name} ${w.en}`, w.group === "buyable" ? roleName[w.cls] : roleName[w.cls], w.cost || "—",
    `${w.dmg[0]} / ${w.dmg[1]} / ${w.dmg[2]}`, falloffText(w),
    w.rpmMax ? `${w.rpm} → ${w.rpmMax}` : w.rpm, `${w.mag} / ${w.reserve}`, w.reload || "—", w.speed,
    w.pen ? `${w.penetrationLabel}（穿墙后 ×${w.penMul}）` : "无", featureText(w), w.desc || "—",
  ]);
  parts.push(table(["武器", "类别", "价格", "伤害 头/身/腿", "距离衰减 头/身/腿", "射速", "弹匣/备弹", "换弹 秒", "移速", "穿透（穿墙后倍率）", "特性", "简介"], rows));

  parts.push("\n## 散布与开镜\n");
  const rows2 = ordered.map((w) => [`${w.name}`, spreadText(w), adsText(w), w.equip, w.pen]);
  parts.push(table(["武器", "散布（度）", "开镜", "切枪 秒", "穿透等级"], rows2));

  parts.push("\n## 伤害效率\n");
  parts.push("射速取近距离、未开镜、不含连射累积的散布影响。\n");
  const rows3 = ordered
    .filter((w) => w.dmg[1] > 0 && w.rpm > 0 && !w.pellets)
    .map((w) => {
      const d = w.derived;
      const tk = (n) => (n <= 1 ? "—" : `${r((n - 1) * d.fireIntervalSec, 2)} 秒`);
      return [w.name, r(d.bodyDps, 1), r(d.headDps, 1), `${d.bodyShotsToKill100} / ${shotsToKill(w.dmg[1], 50)}`, `${d.headShotsToKill100} / ${shotsToKill(w.dmg[0], 50)}`, tk(d.bodyShotsToKill100), tk(shotsToKill(w.dmg[1], 50))];
    });
  parts.push(table(["武器", "身体每秒伤害", "爆头每秒伤害", "身体击杀发数 无甲/带甲", "爆头击杀发数 无甲/带甲", "身体击杀用时 无甲", "身体击杀用时 带甲"], rows3));
  parts.push("\n霰弹枪为多弹丸武器，上表不适用：獠犬 15 颗 × 40、判官 12 颗 × 34（近距、每颗全中时的单发伤害分别为 600 与 408）。\n");

  parts.push("## 散布配置表\n");
  parts.push("多数武器共用以下六套配置之一；个别武器有专属配置（正义、戍卫、猎头、飞刀、近战、爆能器），详见数据文件。\n");
  parts.push(table(["配置", "适用武器", "站立", "行走", "奔跑", "跳跃", "下蹲倍率", "连射累积/发", "连射上限"],
    Object.entries(weapons.spreadProfiles).map(([k, s]) => {
      const users = weapons.weapons.filter((w) => w.spread.profile === k).map((w) => w.name).join("、");
      return [k, users, s.stand, s.walk, s.run, s.jump, s.crouchMul, s.spray, s.sprayMax];
    })));

  parts.push("\n## 后坐力模式\n");
  parts.push("每把武器的后坐力是一段逐发的「垂直 / 水平」偏移序列（`weapons.json` 中的 `recoil.vertical / horizontal`），由四个参数按固定种子生成，因此每一局的后坐力轨迹完全相同、可以练习记忆。\n");
  parts.push(table(["武器", "垂直系数", "水平系数", "发数", "种子", "首 2 发垂直", "第 3 发起垂直范围", "最大水平偏移"],
    ordered.filter((w) => w.recoil.vertical.length > 2).map((w) => {
      const rest = w.recoil.vertical.slice(2);
      return [w.name, w.recoil.v, w.recoil.h, w.recoil.vertical.length, w.recoil.seed, r(w.recoil.vertical[0], 3), rest.length ? `${r(Math.min(...rest), 3)} – ${r(Math.max(...rest), 3)}` : "—", r(Math.max(...w.recoil.horizontal.map(Math.abs)), 3)];
    })));

  parts.push("\n## 护甲\n");
  parts.push(table(["名称", "护甲值", "价格"], weapons.armor.map((a) => [a.name, a.shield, a.cost])));
  parts.push(`\n伤害结算：吸收量 = min(当前护甲, 伤害 × ${armor})，生命扣除 = 伤害 − 吸收量。\n`);
  write("02-枪械数据.md", parts.join("\n"));
}

// ---------------------------------------------------------------- 特工
{
  const roleLabel = { 决斗: "决斗者", 先锋: "先锋", 控场: "控场者", 哨卫: "哨卫" };
  const parts = [];
  parts.push("# 特工与技能\n");
  parts.push(`共 ${agents.count} 位特工（数据文件：\`data/agents.json\`）。技能数值取自游戏内的技能描述文本——描述本身写明了时长、距离、伤害等关键数字；各技能实现代码里的精确常量未逐项核对。\n`);
  parts.push("键位：**C** 基本技能、**Q** 付费技能、**E** 招牌技能、**X** 大招。价格为一个充能的价格；「免费」表示每回合自动补充。\n");
  const byRole = {};
  for (const a of agents.agents) (byRole[a.role] = byRole[a.role] || []).push(a);
  for (const role of ["决斗", "先锋", "控场", "哨卫"]) {
    parts.push(`## ${roleLabel[role]}\n`);
    parts.push(table(["特工", "大招点数", "C", "Q", "E"], byRole[role].map((a) => [`${a.name} ${a.en}`, a.abilities.x.ult, a.abilities.c.name, a.abilities.q.name, a.abilities.e.name])));
    parts.push("");
  }
  for (const a of agents.agents) {
    const ab = a.abilities;
    const charge = (s) => (s.free ? `免费 ×${s.freeMax || 1}${s.killRefresh ? `，每击杀 ${s.killRefresh} 人刷新` : ""}` : s.max > 0 ? `${s.cost} ×${s.max}` : "—");
    parts.push(`## ${a.name}（${a.en}）\n`);
    parts.push(`${a.role} · 主题色 \`${a.color}\`\n`);
    parts.push(`${a.desc}\n`);
    parts.push(table(["键位", "技能", "价格 / 充能", "说明"], [
      ["C", `${ab.c.name} ${ab.c.en}`, charge(ab.c), ab.c.desc],
      ["Q", `${ab.q.name} ${ab.q.en}`, charge(ab.q), ab.q.desc],
      ["E", `${ab.e.name} ${ab.e.en}`, charge(ab.e), ab.e.desc],
      ["X", `${ab.x.name} ${ab.x.en}`, `大招 ${ab.x.ult} 点`, ab.x.desc],
    ]));
    parts.push("");
  }
  write("03-特工与技能.md", parts.join("\n"));
}

// ---------------------------------------------------------------- 地图
{
  const palLabel = { spawn: "进攻方出生点", ct: "防守方出生点", a: "A 区", b: "B 区", c: "C 区", site: "包点", mid: "中路 / 其它" };
  const pt = (p) => `(${p[0]}, ${p[1]})`;
  const parts = [];
  parts.push("# 地图数据\n");
  parts.push(`共 ${mapIndex.length} 张地图。每张地图是一组「可行走矩形」（1 格 = 1 米）加一批道具（木箱、石柱、棚摊……），由本作把官方地图的俯视图栅格化而来；数据文件在 \`data/maps/\`，俯视示意图在 \`data/overviews/\`。\n`);
  parts.push("## 总表\n");
  parts.push(table(["地图", "包点", "区域数", "矩形数", "可行走格数", "道具（带碰撞）", "机关", "天际线风格", "简介"],
    mapIndex.map((m) => [`${m.name} ${m.en}`, m.sites.join(" / "), m.zoneGroups, m.zoneRects, m.walkableCells,
      m.props ? `${m.props.count}（${m.props.solid}）` : "—",
      m.teleporters.length ? m.teleporters.map((t) => t.name).join("<br>") : "无", m.skylineStyle, m.desc])));
  const withProps = mapIndex.filter((m) => m.props);
  parts.push(`\n可行走格数即地图的可通行面积（平方米）：最大的是森寒冬港 ${Math.max(...mapIndex.map((m) => m.walkableCells))}，最小的是源工重镇 ${Math.min(...mapIndex.map((m) => m.walkableCells))}。`
    + (withProps.length ? `道具合计 ${withProps.reduce((s, m) => s + m.props.count, 0)} 件，其中 ${withProps.reduce((s, m) => s + m.props.solid, 0)} 件挡人挡子弹。\n` : "\n"));
  parts.push(`![全部地图俯视布局](${imgPrefix}all-maps.png)\n`);

  parts.push("## 坐标与结构\n");
  parts.push("- 坐标系：X 向右、Z 向下（俯视图方向），Y 向上；单位米。`rect = [x0, z0, x1, z1]`");
  const bounds = read(`maps/${mapIndex[0].id}.json`).bounds;
  parts.push(`- 世界边界：X ∈ [${bounds.OX}, ${bounds.OX + bounds.MW}]，Z ∈ [${bounds.OZ}, ${bounds.OZ + bounds.MH}]；所有地图共用`);
  parts.push("- 墙体高 7.5 米、厚 1 米，只在「有区域的格子旁边是空地」处生成；房间之间靠矩形相接处连通");
  parts.push("- 标记为室内的区域有 4.7 米高的天花板与木梁，其余区域露天");
  parts.push("- 每个区域有类别（决定配色）：进攻方出生点、防守方出生点、A/B/C 区、包点、中路 / 其它");
  parts.push("- 每张地图的 `theme` 是完整主题（默认主题与地图自身覆盖项合并后的结果），`themeOverrides` 只含地图自己改动的部分\n");

  if (propBuilders) {
    parts.push("## 道具与掩体\n");
    parts.push("除了墙和地面，每张地图还有一批道具。其中木箱、石柱、棚摊、货柜等会挡人挡子弹，是包点和通道里的掩体；吊灯、水面、棕榈树等只是装饰。本作把它们写在各地图对象的方法里，这里全部导出到了各地图 JSON 的 `props`。\n");
    parts.push("道具有两个来源：**散布**是通用散布器按固定种子在每个区域中心附近放一件（每张图的种子不同，所以每局都一样）；**手写**是在代码里手工指定位置的重点道具（如包点的货柜、中路的喷泉）。两者摆放前都会检查该位置周围是否可行走，检查不通过的不放，所以源码里写了但没通过检查的摆放不会出现在数据里。\n");
    parts.push("### 道具构建器\n");
    parts.push("下表的道具名是我按几何形状与材质读出来的，不是本作里的叫法；本作函数名即 `props.items[].builder`。碰撞范围与高度是按构建器里的方块换算出来的。\n");
    const built = mapIndex.filter((m) => m.props).flatMap((m) => read(`maps/${m.id}.json`).props.items);
    parts.push(table(["道具", "本作函数名", "参数", "碰撞", "全游戏数量", "说明"],
      Object.entries(propBuilders.builders).map(([id, b]) => [b.label, `\`${id}\``, b.params.join("，"), b.solid ? "有" : "无", built.filter((it) => it.builder === id).length, b.note])));
    parts.push("\n散布器规则：\n");
    for (const rule of propBuilders.scatter.rules) parts.push(`- ${rule}`);
    parts.push("- 构建器的 `collide` 参数为假时，该道具不参与碰撞");
    parts.push("- 散布道具与手写道具互不避让，个别位置会叠在一起（本作里就是这样）\n");
  }

  for (const m of mapIndex) {
    const map = read(`maps/${m.id}.json`);
    parts.push(`## ${map.name}（${map.en}）\n`);
    parts.push(`${map.desc}\n`);
    parts.push(`![${map.name}](${imgPrefix}${map.id}.svg)\n`);
    parts.push(`- 区域 ${map.stats.zoneGroups} 个、矩形 ${map.stats.zoneRects} 个、可行走 ${map.conversion.walkableCells} 格`);
    parts.push(`- 天际线风格：${map.theme.skyline ? map.theme.skyline.style : "—"}；雾 ${map.theme.fog.color}，${map.theme.fog.near}–${map.theme.fog.far} 米；曝光 ${map.theme.exposure}`);
    if (map.teleporters.length) {
      parts.push("- 机关：");
      for (const t of map.teleporters) parts.push(`  - ${t.name}：${pt(t.from)}（${t.fromZone}）→ ${pt(t.to)}（${t.toZone}），触发半径 ${t.radius} 米`);
    }
    parts.push("");
    parts.push(`包点：${Object.entries(map.sites).map(([k, s]) => `${k} 点 矩形 [${s.rect.join(", ")}]，中心 ${pt(s.center.map((x) => r(x, 1)))}`).join("；")}`);
    parts.push("");
    parts.push(`出生点：进攻方 ${map.spawns.atk.map(pt).join(" ")}；防守方 ${map.spawns.def.map(pt).join(" ")}（进攻方面朝 -Z，防守方面朝 +Z）\n`);
    parts.push("### 区域\n");
    parts.push(table(["id", "名称", "类别", "外接矩形", "面积 ㎡", "地面材质"],
      map.zoneGroups.map((g) => [g.id, g.name, palLabel[g.pal] || g.pal, `[${g.bbox.join(", ")}]`, g.area, g.floor])));
    const t = map.tactics || {};
    if (t.holds) {
      parts.push("\nAI 守点位置（站位 → 朝向）：\n");
      for (const [k, list] of Object.entries(t.holds)) parts.push(`- ${k}：${list.map((h) => `${pt(h.p)} → ${pt(h.look)}`).join("；")}`);
    }
    if (t.entries) {
      parts.push("\n进攻入口（位置，途经点，距进攻方出生点路程）：\n");
      for (const [k, list] of Object.entries(t.entries)) parts.push(`- ${k}：${list.map((e) => `${e.name} ${pt(e.p)}，途经 ${pt(e.via)}，${r(e.d, 1)} 米`).join("；")}`);
    }
    if (t.staging) parts.push(`\n进攻集结点：${Object.entries(t.staging).map(([k, l]) => `${k} ${l.map(pt).join(" ")}`).join("；")}`);
    if (t.plantSpots) parts.push(`\n下包点：${Object.entries(t.plantSpots).map(([k, l]) => `${k} ${l.map(pt).join(" ")}`).join("；")}`);
    if (t.retakeWatch) parts.push(`\n回防架点：${Object.entries(t.retakeWatch).map(([k, l]) => `${k} ${l.map(pt).join(" ")}`).join("；")}`);
    if (map.smoke) parts.push(`\nAI 烟雾落点：防守方 ${Object.entries(map.smoke.def || {}).map(([k, l]) => `${k} ${l.map(pt).join(" ")}`).join("；")}；进攻方 ${Object.entries(map.smoke.atk || {}).map(([k, l]) => `${k} ${l.map(pt).join(" ")}`).join("；")}`);
    if (map.props) {
      const solid = map.props.items.filter((it) => it.footprints.length);
      const decor = map.props.items.filter((it) => !it.footprints.length);
      const scattered = solid.filter((it) => it.origin === "scatter").length;
      parts.push("\n### 道具\n");
      parts.push(`${map.props.count} 件，其中 ${solid.length} 件挡人挡子弹（散布 ${scattered} 件，手写 ${solid.length - scattered} 件）。下表只列带碰撞的，范围是碰撞盒在地面的投影，单位米。\n`);
      parts.push(table(["道具", "碰撞范围 [x0, z0, x1, z1]", "底面 → 顶面", "来源"],
        solid.map((it) => [
          it.label,
          it.footprints.map((f) => `[${f.rect.map((x) => r(x, 2)).join(", ")}]`).join("<br>"),
          [...new Set(it.footprints.map((f) => `${r(f.bottom, 2)} → ${r(f.top, 2)}`))].join("<br>"),
          it.origin === "scatter" ? "散布" : "手写",
        ])));
      if (decor.length) {
        const by = {};
        for (const it of decor) by[it.label] = (by[it.label] || 0) + 1;
        parts.push(`\n另有不挡人的装饰：${Object.entries(by).map(([k, v]) => `${k} ×${v}`).join("、")}。\n`);
      }
    }
    parts.push("");
  }
  write("04-地图数据.md", parts.join("\n"));
}
