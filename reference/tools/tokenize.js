// 把 JS 源码切成语法单元（忽略空白与换行），每行一个，用于对比两个打包版本的真实差异。
// 只用 acorn 做词法分析，不执行被解析的文件。
// 用法: node tokenize.js <输入js> <输出txt>
const fs = require("fs");
const acorn = require("acorn");
const [, , input, output] = process.argv;
const src = fs.readFileSync(input, "utf8");
const out = [];
const tk = acorn.tokenizer(src, { ecmaVersion: "latest", sourceType: "script", allowHashBang: true, allowReturnOutsideFunction: true });
for (const t of tk) {
  if (t.type.label === "eof") break;
  const text = src.slice(t.start, t.end).replace(/\s+/g, " ");
  out.push(t.type.label + "\t" + (text.length > 160 ? text.slice(0, 160) + "…(" + text.length + ")" : text));
}
fs.writeFileSync(output, out.join("\n"), "utf8");
console.log(`${input}: ${out.length} 个语法单元`);
