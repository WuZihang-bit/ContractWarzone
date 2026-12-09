// 把 JS 源码里的 \uXXXX 转义还原成可读字符，仅处理非 ASCII 的展示字符区段
// （CJK、全角标点、箭头符号等），不碰引号/反斜杠/代理对，保证不改变语法。
// 用法: node unescape-cjk.js <输入文件> <输出文件>
const fs = require("fs");
const [, , input, output] = process.argv;
if (!input || !output) {
  console.error("用法: node unescape-cjk.js <输入文件> <输出文件>");
  process.exit(1);
}

const SAFE_RANGES = [
  [0x00b0, 0x00b0], // °
  [0x00b7, 0x00b7], // ·
  [0x00d7, 0x00d7], // ×
  [0x2000, 0x2027], // 通用标点（截止到 U+2027，跳过 U+2028/2029 行段分隔符）
  [0x2030, 0x205e], // 千分比等
  [0x2190, 0x23ff], // 箭头与数学符号
  [0x2460, 0x24ff], // 带圈数字
  [0x2500, 0x257f], // 制表符
  [0x2580, 0x259f], // 方块元素
  [0x25a0, 0x27bf], // 几何图形与装饰符号
  [0x2b00, 0x2bff], // 杂项符号与箭头
  [0x3000, 0x303f], // CJK 标点
  [0x3100, 0x312f], // 注音符号
  [0x4e00, 0x9fff], // CJK 统一表意文字
  [0xf900, 0xfaff], // CJK 兼容表意文字
  [0xff00, 0xffef], // 全角/半角形式
];

const isSafe = (code) => SAFE_RANGES.some(([lo, hi]) => code >= lo && code <= hi);

let replaced = 0;
let kept = 0;
const source = fs.readFileSync(input, "utf8");
const result = source.replace(/\\u([0-9A-Fa-f]{4})/g, (match, hex) => {
  const code = parseInt(hex, 16);
  if (isSafe(code)) {
    replaced++;
    return String.fromCharCode(code);
  }
  kept++;
  return match;
});
fs.writeFileSync(output, result, "utf8");
console.log(`已还原 ${replaced} 处，保留 ${kept} 处（非展示字符/代理对）`);
