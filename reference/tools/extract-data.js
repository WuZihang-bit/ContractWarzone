// 从格式化后的打包产物里"读"出纯数据对象，导出为 JSON。
// 安全说明：本脚本只用 acorn 把文件解析成语法树，然后自己实现一个
// 受限求值器——只认字面量、数组、对象、引用、基础运算；
// 遇到函数/类/new/未知调用一律标记为占位符，绝不执行被解析文件里的任何代码。
//
// 用法: node extract-data.js <输入js> <输出json> [--lines 1,2,3] [--names a,b]
//   --lines  变量初始化表达式所在的行号（取包含该行的顶层变量声明）
//   --names  顶层变量名
const fs = require("fs");
const path = require("path");
const acorn = require("acorn");

const args = process.argv.slice(2);
if (args.length < 2) {
  console.error("用法: node extract-data.js <输入js> <输出json> [--lines a,b] [--names x,y]");
  process.exit(1);
}
const [inputPath, outputPath] = args;
const opt = (flag) => {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : "";
};
const wantLines = new Set((opt("--lines") || "").split(",").filter(Boolean).map(Number));
const wantNames = new Set((opt("--names") || "").split(",").filter(Boolean));
// --range a,b ：导出声明行号落在 [a,b] 内的全部顶层变量
const rangeArg = (opt("--range") || "").split(",").map(Number);
const wantRange = rangeArg.length === 2 && rangeArg.every(Number.isFinite) ? rangeArg : null;
const inRange = (line) => !wantRange || (line >= wantRange[0] && line <= wantRange[1]);

const source = fs.readFileSync(inputPath, "utf8");
console.log("解析语法树 …");
const ast = acorn.parse(source, {
  ecmaVersion: "latest",
  sourceType: "script",
  locations: true,
  allowReturnOutsideFunction: true,
});

// ---- 收集 IIFE 体内的顶层声明 --------------------------------------------
const topVars = new Map(); // name -> { init, line }
const topFunctions = new Map(); // name -> { node, line }
function collectTop(body) {
  for (const stmt of body) {
    if (stmt.type === "VariableDeclaration") {
      for (const d of stmt.declarations) {
        if (d.id.type === "Identifier") topVars.set(d.id.name, { init: d.init, line: d.loc.start.line });
      }
    } else if (stmt.type === "FunctionDeclaration" && stmt.id) {
      topFunctions.set(stmt.id.name, { node: stmt, line: stmt.loc.start.line });
    }
  }
}
(function walk(node) {
  if (!node || typeof node.type !== "string") return;
  if (node.type === "BlockStatement" && node.body.some((s) => s.type === "VariableDeclaration" || s.type === "FunctionDeclaration" || s.type === "ClassDeclaration")) {
    // 第一个"看起来像模块体"的块就是 IIFE 体
    if (topVars.size === 0) collectTop(node.body);
    return;
  }
  for (const key of Object.keys(node)) {
    const v = node[key];
    if (Array.isArray(v)) v.forEach((c) => c && typeof c.type === "string" && walk(c));
    else if (v && typeof v.type === "string") walk(v);
  }
})(ast);
console.log(`顶层变量 ${topVars.size} 个，顶层函数 ${topFunctions.size} 个`);

// ---- 受限求值器 ----------------------------------------------------------
const warnings = [];
const memo = new Map();
const inProgress = new Set();
const UNRESOLVED = { $unresolved: true };

const binOps = {
  "+": (a, b) => a + b,
  "-": (a, b) => a - b,
  "*": (a, b) => a * b,
  "/": (a, b) => a / b,
  "%": (a, b) => a % b,
  "**": (a, b) => a ** b,
  "<<": (a, b) => a << b,
  ">>": (a, b) => a >> b,
  ">>>": (a, b) => a >>> b,
  "|": (a, b) => a | b,
  "&": (a, b) => a & b,
  "^": (a, b) => a ^ b,
  "==": (a, b) => a == b, // eslint-disable-line eqeqeq
  "===": (a, b) => a === b,
  "!=": (a, b) => a != b, // eslint-disable-line eqeqeq
  "!==": (a, b) => a !== b,
  "<": (a, b) => a < b,
  ">": (a, b) => a > b,
  "<=": (a, b) => a <= b,
  ">=": (a, b) => a >= b,
};
const isPlain = (v) => v !== null && typeof v === "object" && !("$" in v && Object.keys(v).length <= 3 && Object.keys(v)[0].startsWith("$"));

// 本作的后坐力模式生成器（种子线性同余），此处按同一算法复算
function recoilPattern(v, h, n = 24, seed = 1) {
  const rv = [], rh = [];
  let r = seed * 9301 + 49297;
  const rnd = () => ((r = (r * 9301 + 49297) % 233280), r / 233280);
  for (let l = 0; l < n; l++) {
    const up = l < 2 ? v * 0.35 : l < 9 ? v * (0.75 + rnd() * 0.35) : v * 0.18;
    const side = l < 4 ? h * 0.15 * (rnd() - 0.5) : h * Math.sin((l - 4) * 0.85 + seed) * Math.min(1, (l - 4) / 4);
    rv.push(up);
    rh.push(side);
  }
  return { rv, rh };
}

function evalNode(node, depth = 0) {
  if (!node) return undefined;
  if (depth > 400) return UNRESOLVED;
  switch (node.type) {
    case "Literal":
      return node.regex ? { $regex: node.regex.pattern, flags: node.regex.flags } : node.value;
    case "ArrayExpression":
      return node.elements.map((e) => (e ? evalNode(e, depth + 1) : null));
    case "ObjectExpression": {
      const out = {};
      for (const p of node.properties) {
        if (p.type === "SpreadElement") {
          const spread = evalNode(p.argument, depth + 1);
          if (spread && typeof spread === "object" && !("$" in spread)) Object.assign(out, spread);
          else warnings.push(`对象展开无法求值 (行 ${p.loc.start.line})`);
          continue;
        }
        let key;
        if (p.computed) {
          const k = evalNode(p.key, depth + 1);
          key = typeof k === "string" || typeof k === "number" ? String(k) : null;
        } else key = p.key.type === "Identifier" ? p.key.name : String(p.key.value);
        if (key === null) {
          warnings.push(`计算键无法求值 (行 ${p.loc.start.line})`);
          continue;
        }
        if (p.kind === "get" || p.kind === "set") {
          out[key] = { $accessor: p.kind, line: p.loc.start.line };
          continue;
        }
        out[key] = evalNode(p.value, depth + 1);
      }
      return out;
    }
    case "UnaryExpression": {
      const v = evalNode(node.argument, depth + 1);
      switch (node.operator) {
        case "!":
          return !v;
        case "-":
          return -v;
        case "+":
          return +v;
        case "~":
          return ~v;
        case "void":
          return undefined;
        default:
          return UNRESOLVED;
      }
    }
    case "BinaryExpression": {
      const op = binOps[node.operator];
      if (!op) return UNRESOLVED;
      const a = evalNode(node.left, depth + 1);
      const b = evalNode(node.right, depth + 1);
      if (a === UNRESOLVED || b === UNRESOLVED) return UNRESOLVED;
      return op(a, b);
    }
    case "LogicalExpression": {
      const a = evalNode(node.left, depth + 1);
      if (node.operator === "&&") return a ? evalNode(node.right, depth + 1) : a;
      if (node.operator == "||") return a ? a : evalNode(node.right, depth + 1);
      return a ?? evalNode(node.right, depth + 1);
    }
    case "ConditionalExpression":
      return evalNode(node.test, depth + 1) ? evalNode(node.consequent, depth + 1) : evalNode(node.alternate, depth + 1);
    case "Identifier":
      return evalName(node.name, depth);
    case "MemberExpression": {
      const obj = evalNode(node.object, depth + 1);
      if (obj === UNRESOLVED || obj == null) return UNRESOLVED;
      const key = node.computed ? evalNode(node.property, depth + 1) : node.property.name;
      if (obj === "Math" || (node.object.type === "Identifier" && node.object.name === "Math")) {
        if (key === "PI") return Math.PI;
        return UNRESOLVED;
      }
      if (typeof obj !== "object" || !(key in Object(obj))) return UNRESOLVED;
      const val = obj[key];
      return typeof val === "object" || typeof val === "number" || typeof val === "string" || typeof val === "boolean" ? val : UNRESOLVED;
    }
    case "TemplateLiteral": {
      let s = "";
      for (let i = 0; i < node.quasis.length; i++) {
        s += node.quasis[i].value.cooked;
        if (i < node.expressions.length) {
          const v = evalNode(node.expressions[i], depth + 1);
          if (v === UNRESOLVED) return UNRESOLVED;
          s += String(v);
        }
      }
      return s;
    }
    case "CallExpression": {
      if (node.callee.type === "Identifier" && node.callee.name === "qt" && node.arguments.length >= 2) {
        const a = node.arguments.map((x) => evalNode(x, depth + 1));
        if (a.every((x) => typeof x === "number")) {
          warnings.push(`已按原算法复算后坐力模式 qt(${a.join(", ")}) (行 ${node.loc.start.line})`);
          return { ...recoilPattern(...a), v: a[0], h: a[1], n: a[2] ?? 24, seed: a[3] ?? 1 };
        }
      }
      if (node.callee.type === "Identifier" && node.callee.name === "Object.assign" ) return UNRESOLVED;
      return { $call: source.slice(node.callee.loc.start.column !== undefined ? node.start : node.start, node.end).slice(0, 120), line: node.loc.start.line };
    }
    case "ArrowFunctionExpression":
    case "FunctionExpression":
      return { $fn: true, params: node.params.map((p) => source.slice(p.start, p.end)), line: node.loc.start.line };
    case "ClassExpression":
    case "NewExpression":
      return { $new: source.slice(node.start, node.end).slice(0, 80), line: node.loc.start.line };
    case "SequenceExpression":
      return evalNode(node.expressions[node.expressions.length - 1], depth + 1);
    case "AssignmentExpression":
      return evalNode(node.right, depth + 1);
    default:
      warnings.push(`未支持节点 ${node.type} (行 ${node.loc ? node.loc.start.line : "?"})`);
      return UNRESOLVED;
  }
}

function evalName(name, depth) {
  if (name === "undefined") return undefined;
  if (name === "Math") return "Math";
  const entry = topVars.get(name);
  if (!entry || !entry.init) return UNRESOLVED;
  if (memo.has(name)) return memo.get(name);
  if (inProgress.has(name)) return UNRESOLVED;
  inProgress.add(name);
  const v = evalNode(entry.init, depth + 1);
  inProgress.delete(name);
  memo.set(name, v);
  return v;
}

// ---- 挑选并导出 ----------------------------------------------------------
function strip(v, depth = 0) {
  // 去掉 undefined 字段，便于 JSON 序列化；未解析项保留占位
  if (v === undefined) return { $undefined: true };
  if (Array.isArray(v)) return v.map((x) => strip(x, depth + 1));
  if (v && typeof v === "object" && !("$" in v && Object.keys(v).length <= 3 && Object.keys(v)[0].startsWith("$"))) {
    const out = {};
    for (const k of Object.keys(v)) if (v[k] !== undefined) out[k] = strip(v[k], depth + 1);
    return out;
  }
  return v;
}

const picked = [];
// --calls a,b ：额外导出对这些顶层函数的全部调用点（实参为字面量则求值，否则记变量名）
const callNames = new Set((opt("--calls") || "").split(",").filter(Boolean));
const callSites = [];
if (callNames.size) {
  (function scan(node) {
    if (!node || typeof node.type !== "string") return;
    if (node.type === "CallExpression" && node.callee.type === "Identifier" && callNames.has(node.callee.name)) {
      callSites.push({
        line: node.loc.start.line,
        callee: node.callee.name,
        args: node.arguments.map((a) => {
          if (a.type === "Identifier") return { $var: a.name, value: strip(evalName(a.name, 0)) };
          return strip(evalNode(a, 0));
        }),
      });
    }
    for (const key of Object.keys(node)) {
      const v = node[key];
      if (Array.isArray(v)) v.forEach((c) => c && typeof c.type === "string" && scan(c));
      else if (v && typeof v.type === "string") scan(v);
    }
  })(ast);
}
for (const [name, entry] of topVars) {
  if (!wantNames.has(name) && !wantLines.has(entry.line) && !(wantRange && inRange(entry.line))) continue;
  const before = warnings.length;
  const value = evalNode(entry.init);
  // 范围模式下跳过含函数/未解析占位的变量（显式点名的除外），保持导出结果为纯数据
  if (wantRange && !wantNames.has(name) && /"\$(fn|call|new|unresolved|accessor)/.test(JSON.stringify(value))) {
    warnings.length = before;
    continue;
  }
  picked.push({ name, line: entry.line, unresolvedNotes: warnings.slice(before), value: strip(value) });
}
picked.sort((a, b) => a.line - b.line);

fs.mkdirSync(path.dirname(outputPath), { recursive: true });
fs.writeFileSync(outputPath, JSON.stringify(callSites.length ? { callSites, vars: picked } : picked, null, 1), "utf8");
if (callSites.length) console.log(`\n调用点 ${callSites.length} 处：${[...callNames].join(", ")}`);
for (const c of callSites) {
  const args = c.args.map((a) => (a && a.$var ? `${a.$var}=${JSON.stringify(a.value).slice(0, 160)}` : JSON.stringify(a).slice(0, 160))).join(", ");
  console.log(`  行 ${String(c.line).padStart(6)}  ${c.callee}(${args})`);
}

console.log(`\n导出 ${picked.length} 个变量 → ${outputPath}`);
for (const p of picked) {
  const v = p.value;
  // 含函数/未解析占位的变量已在导出时过滤掉
  const shape = Array.isArray(v) ? `数组[${v.length}]` : v && typeof v === "object" ? `对象{${Object.keys(v).length}}` : JSON.stringify(v);
  console.log(`  行 ${String(p.line).padStart(6)}  ${p.name.padEnd(5)} ${shape}`);
  for (const w of p.unresolvedNotes.filter((x) => !x.startsWith("已按原算法")).slice(0, 4)) console.log(`        · ${w}`);
}
