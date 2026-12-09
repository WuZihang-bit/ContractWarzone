// 把两个打包版本的语法单元差异（diff -U0）逐块分类：一对一且两边都是标识符的算“改名”，
// 其余都算真正的改动，并把改动前后的代码（带上下文）打印出来供人阅读。
// 用法: node hunk-report.js <新版单元流> <diff -U0 输出> <报告输出>
const fs = require("fs");
const [, , newTokens, diffFile, reportFile] = process.argv;
const v2 = fs.readFileSync(newTokens, "utf8").split("\n");
const text = (line) => line.replace(/^[-+]\S+\t/, "");
const lines = fs.readFileSync(diffFile, "utf8").split("\n");
const hunks = [];
for (let i = 0; i < lines.length; i++) {
  const m = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(lines[i]);
  if (!m) continue;
  const removed = [], added = [];
  for (let j = i + 1; j < lines.length && !/^@@/.test(lines[j]); j++) {
    if (/^-[^-]/.test(lines[j]) || lines[j] === "-") removed.push(lines[j]);
    else if (/^\+[^+]/.test(lines[j]) || lines[j] === "+") added.push(lines[j]);
  }
  hunks.push({ oldStart: +m[1], oldCount: m[2] === undefined ? 1 : +m[2], newStart: +m[3], newCount: m[4] === undefined ? 1 : +m[4], removed, added });
}
const isName = (l) => /^[-+]\S*name\t/.test(l);
const rename = (h) => h.removed.length === 1 && h.added.length === 1 && isName(h.removed[0]) && isName(h.added[0]);
const literal = (h) => h.removed.length === 1 && h.added.length === 1 && !rename(h);
const cats = { rename: 0, literal: 0, code: 0 };
const out = [];
for (const h of hunks) {
  if (rename(h)) { cats.rename++; continue; }
  const start = h.newStart - 1; // diff 的行号从 1 开始
  const ctxBefore = v2.slice(Math.max(0, start - 24), start).map(text).join(" ");
  const ctxAfter = v2.slice(start + h.newCount, start + h.newCount + 12).map(text).join(" ");
  if (literal(h)) {
    cats.literal++;
    out.push(`【数值/文字变化】新版单元 #${h.newStart}\n  前: ${ctxBefore.slice(-160)}\n  - ${text(h.removed[0])}\n  + ${text(h.added[0])}\n`);
  } else {
    cats.code++;
    out.push(`【代码改动】新版单元 #${h.newStart}  旧版 ${h.oldCount} 个 → 新版 ${h.newCount} 个\n  … ${ctxBefore}\n  ${h.removed.map((l) => "- " + text(l)).join(" ")}\n  ${h.added.map((l) => "+ " + text(l)).join(" ")}\n  … ${ctxAfter}\n`);
  }
}
fs.writeFileSync(reportFile, out.join("\n"), "utf8");
console.log(`差异块 ${hunks.length} 个：改名 ${cats.rename}，数值/文字变化 ${cats.literal}，代码改动 ${cats.code}；报告 ${reportFile}（${(out.join("\n").length / 1024).toFixed(1)} KB）`);
