// 导出 12 张地图的道具摆放数据（木箱、石柱、棚摊、喷泉……这些道具有碰撞体，是地图数据的一部分）。
// 本作把每张地图的摆放写成了一个 props(i, e) 方法（几十行摆放调用），并没有单独的数据。
// 这里用 acorn 取出这些方法的语法树，再由本脚本自带的小型解释器逐句"读"出来：
//   · 道具构建器只记录名称与参数，不生成任何几何体；
//   · "这个位置能不能放"的可行走检查，按本作 Xt() 的采样算法、用数据集里的区域矩形复算；
//   · 通用散布器 tn() 按本作的随机数与放置规则复算；
//   · 认不出的调用一律跳过并记入 warnings / skipped。
// 被解析文件里的代码不会被执行。
//
// 用法: node extract-props.js <输入js> <输出json> <数据集/maps 目录>
const fs = require("fs");
const path = require("path");
const acorn = require("acorn");

const [, , inputPath, outputPath, mapsDir] = process.argv;
if (!inputPath || !outputPath || !mapsDir) {
  console.error("用法: node extract-props.js <输入js> <输出json> <数据集/maps 目录>");
  process.exit(1);
}

const source = fs.readFileSync(inputPath, "utf8");
console.log("解析语法树 …");
const ast = acorn.parse(source, { ecmaVersion: "latest", sourceType: "script", locations: true, allowReturnOutsideFunction: true });

function walk(node, fn) {
  if (!node || typeof node.type !== "string") return;
  fn(node);
  for (const key of Object.keys(node)) {
    const v = node[key];
    if (Array.isArray(v)) v.forEach((c) => c && typeof c.type === "string" && walk(c, fn));
    else if (v && typeof v.type === "string") walk(v, fn);
  }
}

// ---- 顶层变量（与 extract-data.js 相同的定位方式）--------------------------------
const topVars = new Map();
(function findTop(node) {
  if (!node || typeof node.type !== "string") return;
  if (node.type === "BlockStatement" && node.body.some((s) => s.type === "VariableDeclaration" || s.type === "FunctionDeclaration" || s.type === "ClassDeclaration")) {
    for (const stmt of node.body) {
      if (stmt.type !== "VariableDeclaration") continue;
      for (const d of stmt.declarations) if (d.id.type === "Identifier") topVars.set(d.id.name, { init: d.init, line: d.loc.start.line });
    }
    return;
  }
  for (const key of Object.keys(node)) {
    const v = node[key];
    if (Array.isArray(v)) v.forEach((c) => c && typeof c.type === "string" && findTop(c));
    else if (v && typeof v.type === "string") findTop(v);
  }
})(ast);

// ---- 地图对象：带字符串 id、zones 与 props 方法的对象字面量 ----------------------
const mapDefs = [];
walk(ast, (n) => {
  if (n.type !== "ObjectExpression") return;
  const prop = (key) => n.properties.find((p) => p.type === "Property" && !p.computed && p.key.type === "Identifier" && p.key.name === key);
  const id = prop("id"), fn = prop("props");
  if (!id || !fn || !prop("zones") || id.value.type !== "Literal" || typeof id.value.value !== "string") return;
  if (!/FunctionExpression|ArrowFunctionExpression/.test(fn.value.type)) return;
  mapDefs.push({ id: id.value.value, line: n.loc.start.line, fn: fn.value });
});
mapDefs.sort((a, b) => a.line - b.line);
console.log(`地图对象 ${mapDefs.length} 个：${mapDefs.map((d) => `${d.id}@${d.fn.loc.start.line}`).join(" ")}`);
const mapData = {};
for (const def of mapDefs) {
  const map = JSON.parse(fs.readFileSync(path.join(mapsDir, `${def.id}.json`), "utf8"));
  mapData[def.id] = { zones: map.zones, sites: map.sites };
}

// ---- 解释器 ------------------------------------------------------------------------
const UNRESOLVED = { $unresolved: true };
const BUILDER = { $builder: true };
const NOT_FOUND = Symbol("not found");
const isPlain = (v) => v !== null && typeof v === "object" && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
const BINOP = {
  "+": (a, b) => a + b, "-": (a, b) => a - b, "*": (a, b) => a * b, "/": (a, b) => a / b, "%": (a, b) => a % b, "**": (a, b) => a ** b,
  ">>": (a, b) => a >> b, "<<": (a, b) => a << b, ">>>": (a, b) => a >>> b, "|": (a, b) => a | b, "&": (a, b) => a & b, "^": (a, b) => a ^ b,
  "==": (a, b) => a == b, // eslint-disable-line eqeqeq
  "===": (a, b) => a === b, "!=": (a, b) => a != b, "!==": (a, b) => a !== b,
  "<": (a, b) => a < b, ">": (a, b) => a > b, "<=": (a, b) => a <= b, ">=": (a, b) => a >= b,
};

const memo = new Map();
const inProgress = new Set();
let curMap = null;
let curLine = 0;
let origin = "explicit";
class Abort extends Error {
  constructor(msg, line) {
    super(msg);
    this.abort = true;
    this.line = line == null ? curLine : line;
  }
}
const abort = (msg, line) => new Abort(msg, line);
const need = (v, what, line) => {
  if (v === UNRESOLVED || v === NOT_FOUND) throw abort(`${what} 无法求值`, line);
  return v;
};
const skip = (e) => curMap.skipped.push(`行 ${e.line || curLine}：${e.message}`);
const warn = (msg) => curMap.warnings.push(`行 ${curLine}：${msg}`);

const child = (parent) => {
  const m = new Map();
  m.parent = parent || null;
  return m;
};
function lookup(name, env) {
  for (let e = env; e; e = e.parent) if (e.has(name)) return e.get(name);
  if (name === "undefined") return undefined;
  if (name === "Math") return "Math";
  if (BUILTIN[name]) return BUILTIN[name];
  const entry = topVars.get(name);
  if (!entry || !entry.init) return UNRESOLVED;
  if (memo.has(name)) return memo.get(name);
  if (inProgress.has(name)) return UNRESOLVED;
  // 地图的区域列表 / 包点表来自 en() 的结果，这里求不出来；它们都定义在对应地图对象之前，
  // 按"后面最近的地图对象"从数据集里取
  const init = entry.init;
  if (init.type === "MemberExpression" && !init.computed && init.object.type === "Identifier" && (init.property.name === "zones" || init.property.name === "sites")) {
    const def = mapDefs.find((d) => d.line > entry.line);
    if (def) return mapData[def.id][init.property.name];
  }
  inProgress.add(name);
  let v = UNRESOLVED;
  try {
    v = ev(entry.init, null);
  } catch (e) {
    if (!e.abort) throw e;
  }
  inProgress.delete(name);
  memo.set(name, v);
  return v;
}
function envSet(env, name, v) {
  for (let e = env; e; e = e.parent) if (e.has(name)) {
    e.set(name, v);
    return;
  }
  env.set(name, v);
}
function bind(pattern, value, env, rest, index) {
  switch (pattern.type) {
    case "Identifier":
      env.set(pattern.name, value);
      return;
    case "AssignmentPattern":
      bind(pattern.left, value === undefined ? ev(pattern.right, env) : value, env);
      return;
    case "RestElement":
      bind(pattern.argument, rest ? rest.slice(index) : [], env);
      return;
    case "ArrayPattern":
      pattern.elements.forEach((el, i) => el && bind(el, Array.isArray(value) ? value[i] : UNRESOLVED, env));
      return;
    case "ObjectPattern":
      for (const p of pattern.properties) {
        if (p.type === "RestElement") throw abort("不支持对象模式里的剩余项");
        const key = p.computed ? need(ev(p.key, env), "对象模式的键") : p.key.name;
        const v = isPlain(value) || Array.isArray(value) ? value[key] : UNRESOLVED;
        if (p.value) bind(p.value, v, env);
        else env.set(key, v);
      }
      return;
    default:
      throw abort(`不支持的参数 / 声明模式 ${pattern.type}`);
  }
}

function ev(node, env) {
  if (!node) return undefined;
  const line = node.loc.start.line;
  switch (node.type) {
    case "Literal":
      return node.value;
    case "Identifier":
      return lookup(node.name, env);
    case "ArrayExpression":
      return node.elements.map((e) => (e ? ev(e, env) : undefined));
    case "ObjectExpression": {
      const out = {};
      for (const p of node.properties) {
        if (p.type === "SpreadElement") {
          Object.assign(out, need(ev(p.argument, env), "对象展开", line));
          continue;
        }
        if (p.kind === "get" || p.kind === "set") throw abort("不支持访问器属性", line);
        const key = p.computed ? need(ev(p.key, env), "计算键", line) : p.key.type === "Identifier" ? p.key.name : String(p.key.value);
        out[key] = ev(p.value, env);
      }
      return out;
    }
    case "TemplateLiteral": {
      let s = "";
      for (let i = 0; i < node.quasis.length; i++) {
        s += node.quasis[i].value.cooked;
        if (i < node.expressions.length) s += String(need(ev(node.expressions[i], env), "模板字符串", line));
      }
      return s;
    }
    case "UnaryExpression": {
      if (node.operator === "void") return undefined;
      if (node.operator === "typeof") return typeof ev(node.argument, env);
      const v = need(ev(node.argument, env), "一元运算", line);
      switch (node.operator) {
        case "!":
          return !v;
        case "-":
          return -v;
        case "+":
          return +v;
        case "~":
          return ~v;
        default:
          throw abort(`不支持的一元运算 ${node.operator}`, line);
      }
    }
    case "UpdateExpression": {
      if (node.argument.type !== "Identifier") throw abort("只支持对变量的自增自减", line);
      const v = need(lookup(node.argument.name, env), "自增自减", line);
      const n = node.operator === "++" ? v + 1 : v - 1;
      envSet(env, node.argument.name, n);
      return node.prefix ? n : v;
    }
    case "BinaryExpression": {
      const op = BINOP[node.operator];
      if (!op) throw abort(`不支持的二元运算 ${node.operator}`, line);
      const a = ev(node.left, env), b = ev(node.right, env);
      if (a === UNRESOLVED || b === UNRESOLVED || a === NOT_FOUND || b === NOT_FOUND) return UNRESOLVED;
      return op(a, b);
    }
    case "LogicalExpression": {
      const a = ev(node.left, env);
      if (node.operator === "&&") return need(a, "&& 的左侧", line) ? ev(node.right, env) : a;
      if (node.operator === "||") return need(a, "|| 的左侧", line) ? a : ev(node.right, env);
      return a ?? ev(node.right, env);
    }
    case "ConditionalExpression":
      return need(ev(node.test, env), "三元条件", line) ? ev(node.consequent, env) : ev(node.alternate, env);
    case "SequenceExpression": {
      let v;
      for (const e of node.expressions) v = ev(e, env);
      return v;
    }
    case "AssignmentExpression": {
      if (node.left.type !== "Identifier") throw abort("只支持对变量的赋值", line);
      const r = ev(node.right, env);
      let v = r;
      if (node.operator !== "=") {
        const op = BINOP[node.operator.slice(0, -1)];
        if (node.operator !== "&&=" || !op) throw abort(`不支持的赋值运算 ${node.operator}`, line);
        v = op(need(lookup(node.left.name, env), "复合赋值", line), r);
      }
      envSet(env, node.left.name, v);
      return v;
    }
    case "MemberExpression": {
      if (node.object.type === "Identifier" && node.object.name === "Math") {
        if (!node.computed && node.property.name === "PI") return Math.PI;
        throw abort(`只支持 Math.PI（${source.slice(node.start, node.end)}）`, line);
      }
      const obj = ev(node.object, env);
      if (obj === UNRESOLVED || obj === NOT_FOUND || obj == null) return UNRESOLVED;
      if (obj === BUILDER) return builderMember(node, env, line);
      const key = node.computed ? need(ev(node.property, env), "成员下标", line) : node.property.name;
      if (Array.isArray(obj) || isPlain(obj) || typeof obj === "function") return obj[key];
      throw abort("不能读取该对象的属性", line);
    }
    case "CallExpression":
      return call(node, env);
    case "ArrowFunctionExpression":
    case "FunctionExpression":
      return { $closure: node, env };
    default:
      throw abort(`不支持的表达式 ${node.type}`, line);
  }
}

// 实参列表：支持 f(a, ...rest) 这种展开写法
function evalArgs(list, env) {
  const out = [];
  for (const a of list) {
    if (a.type !== "SpreadElement") {
      out.push(ev(a, env));
      continue;
    }
    const s = need(ev(a.argument, env), "展开的实参", a.loc.start.line);
    if (!Array.isArray(s)) throw abort("展开的实参不是数组", a.loc.start.line);
    out.push(...s);
  }
  return out;
}

function call(node, env) {
  const line = node.loc.start.line;
  let fn, name;
  if (node.callee.type === "Identifier") {
    name = node.callee.name;
    fn = lookup(name, env);
  } else {
    name = source.slice(node.callee.start, node.callee.end).slice(0, 40);
    fn = ev(node.callee, env);
  }
  if (fn === UNRESOLVED || fn === NOT_FOUND || fn == null) throw abort(`调用 ${name} 无法解析`, line);
  if (fn.$closure) return callClosure(fn, evalArgs(node.arguments, env));
  // 运行到这里只可能是本脚本自己创建的函数（内建与可行走检查），被解析文件里的函数都是上面的闭包对象
  if (typeof fn !== "function") throw abort(`调用了非内建对象 ${name}`, line);
  const prevLine = curLine, prevOrigin = origin;
  curLine = line;
  try {
    return fn.__raw ? fn(node, env, line) : fn(...evalArgs(node.arguments, env));
  } finally {
    curLine = prevLine;
    origin = prevOrigin;
  }
}

function callClosure(fn, args) {
  const node = fn.$closure;
  const env = child(fn.env);
  node.params.forEach((p, i) => bind(p, args[i], env, args, i));
  if (node.body.type !== "BlockStatement") return ev(node.body, env);
  const r = execBlock(node.body.body, env);
  return r && r.$return ? r.value : undefined;
}

function execBlock(stmts, env) {
  const inner = child(env);
  for (const s of stmts) {
    const r = exec(s, inner);
    if (r) return r;
  }
  return null;
}

function exec(stmt, env) {
  const line = stmt.loc.start.line;
  switch (stmt.type) {
    case "EmptyStatement":
      return null;
    case "ExpressionStatement":
      // 逐条语句隔离：一条摆放解析不了只跳过这一条，并留下记录
      try {
        ev(stmt.expression, env);
      } catch (e) {
        if (!e.abort) throw e;
        skip(e);
      }
      return null;
    case "VariableDeclaration":
      for (const d of stmt.declarations) bind(d.id, d.init ? ev(d.init, env) : undefined, env);
      return null;
    case "ForOfStatement": {
      const list = need(ev(stmt.right, env), "for…of 的遍历对象", line);
      if (!Array.isArray(list)) throw abort("for…of 只支持数组", line);
      // for (let x of …) 的左侧是变量声明，直接写模式时则是模式本身
      const target = stmt.left.type === "VariableDeclaration" ? stmt.left.declarations[0].id : stmt.left;
      for (const item of list) {
        const inner = child(env);
        bind(target, item, inner);
        const r = exec(stmt.body, inner);
        if (r) {
          if (r.$return) return r;
          if (r.$break) break;
        }
      }
      return null;
    }
    case "ForStatement": {
      const inner = child(env);
      if (stmt.init) exec(stmt.init, inner);
      for (let guard = 0; guard < 100000; guard++) {
        if (stmt.test && !need(ev(stmt.test, inner), "for 的条件", line)) break;
        const r = exec(stmt.body, child(inner));
        if (r) {
          if (r.$return) return r;
          if (r.$break) break;
        }
        if (stmt.update) ev(stmt.update, inner);
      }
      return null;
    }
    case "IfStatement":
      if (need(ev(stmt.test, env), "if 的条件", line)) return exec(stmt.consequent, env);
      return stmt.alternate ? exec(stmt.alternate, env) : null;
    case "ReturnStatement":
      return { $return: true, value: stmt.argument ? ev(stmt.argument, env) : undefined };
    case "BreakStatement":
      return { $break: true };
    case "ContinueStatement":
      return null;
    case "BlockStatement":
      return execBlock(stmt.body, env);
    default:
      throw abort(`不支持的语句 ${stmt.type}`, line);
  }
}

// ---- 内建：可行走检查 / 区域中心 / 散布器 / 道具构建器 ----------------------------
const BUILTIN = {};
const builtin = (name, fn, raw = false) => {
  fn.__builtin = name;
  fn.__raw = raw;
  BUILTIN[name] = fn;
  return fn;
};

// 与本作 Xt() 相同：先把区域矩形画进 1 米格，再按 0.5 米步长采样
function makeWalk(rects, bounds) {
  const { OX: t, OZ: n, MW: a, MH: s } = bounds;
  const grid = new Uint8Array(a * s);
  for (const r of rects) {
    const [c, d, h, p] = r.rect;
    for (let f = d - n; f < p - n; f++) for (let x = c - t; x < h - t; x++) x >= 0 && f >= 0 && x < a && f < s && (grid[f * a + x] = 1);
  }
  const o = (x, z) => {
    const d = Math.floor(x - t), h = Math.floor(z - n);
    return d >= 0 && h >= 0 && d < a && h < s && grid[h * a + d] === 1;
  };
  o.clear = (x, z, d = 1.5) => {
    for (let h = -d; h <= d + 1e-6; h += 0.5) for (let p = -d; p <= d + 1e-6; p += 0.5) if (!o(x + p, z + h)) return false;
    return true;
  };
  o.rect = (x0, z0, x1, z1) => {
    for (let p = z0 + 0.01; p < z1; p += 0.5) for (let f = x0 + 0.01; f < x1; f += 0.5) if (!o(f, p)) return false;
    return true;
  };
  return o;
}
// 与本作 Yt() 相同：取该区域 id 下面积最大的矩形，返回其中心
function centerOf(rects, id) {
  let best = null, bestArea = -1;
  for (const r of rects) {
    if (r.id !== id) continue;
    const area = (r.rect[2] - r.rect[0]) * (r.rect[3] - r.rect[1]);
    if (area > bestArea) {
      bestArea = area;
      best = r.rect;
    }
  }
  return best ? [(best[0] + best[2]) / 2, (best[1] + best[3]) / 2] : null;
}
// 与本作 o8() 相同的随机数
function rng(seed) {
  let i = seed;
  return () => {
    i |= 0;
    i = (i + 1831565813) | 0;
    let e = Math.imul(i ^ (i >>> 15), 1 | i);
    e = (e + Math.imul(e ^ (e >>> 7), 61 | e)) ^ e;
    return ((e ^ (e >>> 14)) >>> 0) / 4294967296;
  };
}

const num = (v, what, line) => {
  if (typeof v !== "number" || Number.isNaN(v)) throw abort(`${what} 不是数字`, line);
  return v;
};
function record(builder, args) {
  const clean = args.map((a) => {
    if (a === UNRESOLVED || a === NOT_FOUND || a === undefined) {
      warn(`${builder} 有无法求值的参数，记为 null`);
      return null;
    }
    return typeof a === "number" ? Math.round(a * 1e4) / 1e4 : a;
  });
  curMap.placed.push({ line: curLine, builder, args: clean, origin });
}

// 与本作 tn() 相同的通用散布器：每个区域中心附近按类别放一件道具
function scatter(t) {
  const e = curMap.zones;
  const line = curLine;
  const n = makeWalk(e, t.bounds || BOUNDS);
  const a = rng(num(t.seed || 20240607, "tn 的 seed", line));
  const s = num(t.clear ?? 2.2, "tn 的 clear", line), r = num(t.minGap ?? 5.5, "tn 的 minGap", line);
  const o = [];
  const l = t.ids || [...new Set(e.map((h) => h.id))];
  const pal = (h) => {
    const p = e.find((f) => f.id === h);
    return p ? p.pal : "mid";
  };
  const d = (h, p) => n.clear(h, p, s) && o.every((f) => Math.hypot(f[0] - h, f[1] - p) >= r);
  for (const h of l) {
    const p = centerOf(e, h);
    if (!p) continue;
    const f = pal(h), x = [];
    for (let y = 0; y < 8; y++) x.push([p[0] + (a() - 0.5) * 6, p[1] + (a() - 0.5) * 6]);
    const u = x.find((y) => d(y[0], y[1]));
    if (!u) continue;
    const [g, m] = u, b = a();
    if (f === "site") {
      record("io", [g, m, 1.5]);
      o.push([g, m]);
      const y = [g + 1.7, m + 0.2];
      if (n.clear(y[0], y[1], 1.6)) {
        record("io", [y[0], y[1], 1.3, 0, t.floorColor ?? 13814975]);
        o.push(y);
      }
    } else if (f === "spawn" || f === "ct") {
      if (b < 0.5) record("io", [g, m, 1.4]);
      else record("ao", [g, m, a() < 0.5 ? 9067062 : 6978130]);
      o.push([g, m]);
    } else if (f === "a" || f === "b" || f === "c") {
      if (b < 0.3) record("Hi", [g, m, 3.2, 1.6, t.canopy ?? 11879214]);
      else if (b < 0.5) record("Wg", [g, m, a() < 0.5]);
      else if (b < 0.75) record("io", [g, m, 1.4]);
      else record("ao", [g, m]);
      o.push([g, m]);
    } else {
      if (b < 0.4) record("Ln", [g, m, 1.2, t.pillarH ?? 7.5, t.pillarColor ?? 14209216]);
      else if (b < 0.7) record("io", [g, m, 1.4]);
      else record("ao", [g, m]);
      o.push([g, m]);
    }
  }
  return o;
}
const BOUNDS = { OX: -70, OZ: -85, MW: 140, MH: 175 };

builtin("Xt", (node, env, line) => {
  const arg = node.arguments[0];
  if (arg.type !== "Identifier") throw abort("Xt 的矩形列表不是变量名", line);
  const bounds = need(ev(node.arguments[1], env), "Xt 的边界", line);
  // 可行走检查对象都定义在对应地图对象之前，按"后面最近的地图对象"归属
  const def = mapDefs.find((d) => d.line > line);
  if (!def) throw abort("Xt 调用点之后找不到地图对象", line);
  return makeWalk(mapData[def.id].zones, bounds);
}, true);
builtin("Yt", (node, env, line) => centerOf(curMap.zones, need(ev(node.arguments[1], env), "Yt 的区域 id", line)), true);
builtin("tn", (node, env, line) => {
  const opts = need(node.arguments[2] ? ev(node.arguments[2], env) : {}, "tn 的选项", line);
  // 记下这张图传给散布器的参数（种子、颜色等）
  curMap.scatter = { line, ...JSON.parse(JSON.stringify(opts, (k, v) => (v === UNRESOLVED || v === undefined ? null : typeof v === "number" ? Math.round(v * 1e4) / 1e4 : v))) };
  origin = "scatter";
  return scatter(opts);
}, true);

const PROP_BUILDERS = ["io", "ao", "Ln", "su", "Hi", "ps", "A0", "fs", "us", "Fg", "Hg", "Gg", "Qt", "Vg", "Wg", "so", "S0", "It", "E0", "ro", "T0", "qg"];
for (const name of PROP_BUILDERS) {
  builtin(name, (...args) => {
    if (args[0] === BUILDER) args.shift();
    else warn(`${name} 的首参不是构建器对象`);
    record(name, args);
  });
}
// 构建器对象上的直接调用（i.box / i.cyl …）：只记录
const API = ["box", "cyl", "collider", "prop", "quad", "tri", "faceBox"];
const API_FN = Object.fromEntries(API.map((k) => [k, builtin(`i.${k}`, (...args) => record(k, args))]));
function builderMember(node, env, line) {
  const key = node.computed ? need(ev(node.property, env), "构建器成员名", line) : node.property.name;
  if (!API_FN[key]) throw abort(`构建器对象上不支持的成员 ${key}`, line);
  return API_FN[key];
}

// ---- 逐张地图解释 props 方法 ------------------------------------------------------
const results = [];
for (const def of mapDefs) {
  curMap = { id: def.id, propsLines: [def.fn.loc.start.line, def.fn.loc.end.line], zones: mapData[def.id].zones, placed: [], scatter: null, warnings: [], skipped: [] };
  memo.clear();
  inProgress.clear();
  const env = child(null);
  bind(def.fn.params[0], BUILDER, env);
  bind(def.fn.params[1], { $tools: true }, env);
  execBlock(def.fn.body.body, env);
  const by = {};
  for (const p of curMap.placed) by[p.builder] = (by[p.builder] || 0) + 1;
  console.log(`${def.id.padEnd(9)} 行 ${curMap.propsLines.join("–")}  道具 ${String(curMap.placed.length).padStart(3)} 件（散布 ${curMap.placed.filter((p) => p.origin === "scatter").length}，手写 ${curMap.placed.filter((p) => p.origin === "explicit").length}）  ${Object.entries(by).map(([k, v]) => `${k}×${v}`).join(" ")}`);
  for (const w of curMap.warnings) console.log(`    ! ${w}`);
  for (const s of curMap.skipped) console.log(`    ! 跳过 ${s}`);
  delete curMap.zones;
  results.push(curMap);
}

const out = {
  _meta: {
    source: "各地图对象里的 props(i, e) 方法（行号见各地图的 propsLines）与通用散布器 tn()（行 30743–30778）",
    notes: [
      "builder = 道具构建器的函数名，args = 传给它的参数（已补默认值以外的原始实参，未补默认值）",
      "origin = scatter 表示由通用散布器 tn() 按种子生成，explicit 表示地图手写摆放",
      "可行走检查按本作算法用数据集的区域矩形复算；只有通过检查的摆放才会出现在这里",
      "line = 调用所在行号（散布道具记的是 tn 调用的行）",
    ],
  },
  maps: results,
};
fs.mkdirSync(path.dirname(outputPath), { recursive: true });
fs.writeFileSync(outputPath, JSON.stringify(out, null, 1), "utf8");
console.log(`\n已写出 ${outputPath}`);
