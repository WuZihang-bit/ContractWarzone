# 契约战域 · 设计资料

这里是《契约战域》的设计资料：数据集（JSON）、设计文档、两个历史构建版本，以及生成这些资料的脚本。本目录只有资料和脚本，不包含当前运行的游戏代码；游戏本体在上一级目录。

## 来源

- 游戏是一个网页端的 5 对 5 战术射击游戏，副标题「致敬无畏契约」。
- 资料的依据只有两个文件：页面 `index.html`（7.4 万字节，包含全部界面）和它加载的唯一脚本 `dist/online.js`（169 万字节，打包压缩后的全部游戏逻辑和 Three.js 库）。页面不加载任何外部贴图、模型或音频，所有美术和声音资源都由代码在运行时生成。
- 做法：把打包脚本格式化并还原中文，得到 5.5 万行的可读源码，然后逐段阅读，并用语法树工具把数据表导出成 JSON。读取数据时没有执行游戏的代码，也没有访问页面没有引用的文件；为了实拍截图，在浏览器里实际运行过单机对局。
- 线上版本在导出当天更新过一次。数据集和文档基于 2026-12-08 17:53 的版本；21:29 的新版也一并保存了下来，两版的差别见 `docs/06-版本更新记录.md`（游戏数据没有变化）。

## 目录

| 路径 | 内容 |
| --- | --- |
| `docs/` | 五份文档，先看这里 |
| `data/` | 数据集（JSON）和地图俯视图 |
| `screenshots/` | 7 张游戏内实拍截图 |
| `raw/` | 历史构建版本（两个版本，可在本地运行）、可读源码和中间导出 |
| `tools/` | 生成数据集和文档的脚本 |

## 历史构建版本

| 路径 | 内容 |
| --- | --- |
| `raw/site-analyzed/` | 较早的版本（2026-12-08 17:53 保存）：`index.html` 和 `dist/online.js` |
| `raw/site-latest/` | 较新的版本（2026-12-08 21:29 保存），结构同上 |
| `raw/game.zh.js` | 较早版本的可读源码：格式化并还原中文，55,093 行。文档和数据集里的行号都指它 |
| `raw/game.zh.latest.js` | 较新版本的可读源码，55,214 行 |

`dist/online.js` 是构建产物的原样副本，没有做任何改动。它是压缩过的（变量名是压缩器分配的，一行很长）。脚本末尾没有源码映射，所以没有带原始变量名的源码。

在任一版本目录里起一个静态文件服务就能在本地运行该版本：在 `reference` 目录下执行 `node tools/serve.js raw/site-latest 5173`，再打开 `http://127.0.0.1:5173/`。联机模式需要服务器，本地只能玩单机。

## 文档

| 文件 | 内容 |
| --- | --- |
| `docs/01-游戏机制.md` | 回合流程、经济、爆能器、角色与移动、射击模型、技能系统、人机、训练场、联机、界面与输入 |
| `docs/02-枪械数据.md` | 25 把武器的伤害、射速、散布、开镜、后坐力模式、护甲 |
| `docs/03-特工与技能.md` | 30 位特工的四个技能：价格、充能、施放方式、效果说明 |
| `docs/04-地图数据.md` | 12 张地图的区域、包点、出生点、道具掩体、人机战术点 |
| `docs/05-画质与流畅度基线.md` | 游戏的渲染管线、画质档位、实测数据、短板与提升方向 |
| `docs/06-版本更新记录.md` | 导出当天的版本更新内容，以及两个版本的对比方法 |

## 数据集

| 文件 | 内容 |
| --- | --- |
| `data/weapons.json` | 武器表，含散布配置和逐发的后坐力序列 |
| `data/agents.json` | 特工与技能 |
| `data/rules.json` | 全部规则常量，按对局、爆能器、角色、移动、输入、射击、人机、画质等分组 |
| `data/protocol.json` | 联机消息的字段表 |
| `data/maps/index.json` | 地图总表 |
| `data/maps/<id>.json`（12 个） | 区域矩形、包点、出生点、主题、人机战术点、传送点、道具摆放 |
| `data/maps/theme-default.json` | 默认地图主题 |
| `data/maps/prop-builders.json` | 道具构建器的参数与通用散布器的规则 |
| `data/overviews/<id>.svg` | 俯视图（含道具碰撞范围）；`<id>.tactics.svg` 叠加了人机战术点 |
| `data/overviews/all-maps.png` 等 | 三张位图总览 |
| `data/overviews/index.html` | 在浏览器里一次查看 12 张图 |

坐标系的约定：X 向右，Z 向下（俯视图方向），Y 向上，单位是米。地图的每个区域是一组 1 米网格上的矩形，写作 `[x0, z0, x1, z1]`。

## 建议的使用顺序

1. 读 `docs/01-游戏机制.md` 了解全貌。
2. 做对局流程和经济时对照 `data/rules.json`。
3. 做地图时读 `data/maps/<id>.json`：先用 `zones` 搭墙和地面，再用 `props` 摆道具，用 `spawns` 和 `sites` 放出生点和包点。对着 `data/overviews/` 里的图核对。
4. 做武器时读 `data/weapons.json`，散布和后坐力的用法在 `data/rules.json` 的 `spread` 一节。
5. 做人机时参考 `rules.json` 的 `bot` 一节和各地图的 `tactics`。
6. 决定画质方案前读 `docs/05-画质与流畅度基线.md`。

## 可信度

- **直接读自代码**：武器数值、规则常量、地图布局、道具摆放、画质档位。道具摆放和地图主题是按游戏的算法复算出来的，与游戏内一致。
- **来自游戏内文本**：技能的数值取自游戏里的技能描述，描述里写明了时长、距离、伤害等关键数字；技能实现代码里的精确常量没有逐个核对。
- **推断**：文档里标着「按用法推断」或「我的判断」的内容是我根据代码用法或画面得出的结论，游戏没有文字说明。道具的中文名（木箱、石柱、棚摊等）也是我按形状读出来的。
- **游戏自身的不一致**：购买菜单写「击败敌人 +200」，但代码里击杀不加金币。数据以代码为准。

## 没有覆盖的内容

- **联机服务端**。服务端程序不在这个客户端包里，它的规则无法核对；这里只有客户端能看到的协议字段。
- **技能实现细节**。120 个技能各有一段专门的代码（约一万行），只整理了数据和描述文本。
- **音效与动画**。所有音效由代码合成，角色动画和皮肤花纹的实现没有导出。
- **地图的程序化装饰**。窗户、横梁、天际线等由代码按规则生成，文档里只有规则描述，没有逐件的坐标。
- **准确的帧率**。测量时浏览器页面处于后台，帧率数据只能说明量级，见 `docs/05-画质与流畅度基线.md` 第 4 节。

## 重新生成

`tools/` 里的脚本只做数据变换，不执行被解析的文件。`raw/extracted/` 里已经保存了中间导出，通常只需要后面四步。

```bash
cd tools
npm install                      # 只需要安装 acorn

# 第一步：从可读源码导出数据表（raw/extracted 里已有，可跳过）
node extract-data.js ../raw/game.zh.js ../raw/extracted/weapons-raw.json --names mf,W2,gf,r0,xf,q2,un,l0,Fs
node extract-data.js ../raw/game.zh.js ../raw/extracted/agents-raw.json --range 19604,30300
node extract-data.js ../raw/game.zh.js ../raw/extracted/maps-raw.json --range 30549,38350
node extract-data.js ../raw/game.zh.js ../raw/extracted/maps-registry-raw.json --names Kg,Zg,Jg,ex,nx,ax,rx,lx,dx,px,ux,gx
node extract-data.js ../raw/game.zh.js ../raw/extracted/map-postprocess-raw.json --calls en
node extract-data.js ../raw/game.zh.js ../raw/extracted/theme-default-raw.json --lines 38195

# 第二步：生成数据集（需要先有区域数据，道具才能导出，所以跑两遍）
node build-dataset.js ../raw/extracted ../data
node extract-props.js ../raw/game.zh.js ../raw/extracted/props-raw.json ../data/maps
node build-dataset.js ../raw/extracted ../data

# 第三步：生成三份数据文档
node build-docs.js ../data ../docs ../data/overviews/
```

可读源码的生成分两步：先用格式化工具处理打包脚本，行宽必须是 160，否则行号对不上（`npx prettier --print-width 160 raw/site-analyzed/dist/online.js > online.pretty.js`），再用 `tools/unescape-cjk.js` 还原中文得到 `raw/game.zh.js`。`01-游戏机制.md`、`05-画质与流畅度基线.md`、`06-版本更新记录.md` 和本文件是手写的，不由脚本生成。俯视图的 PNG 版本是在浏览器里打开 `data/overviews/index.html` 和单个 SVG 截图得到的。

### 版本再更新时怎么对比

游戏还在持续更新。想知道新版改了什么，可以重复 `docs/06-版本更新记录.md` 里的做法：

```bash
# 把新版的 index.html 和 dist/online.js 放到一个新的空目录，然后：
node tools/tokenize.js <旧版 online.js> tokens-old.txt
node tools/tokenize.js <新版 online.js> tokens-new.txt
diff -U0 tokens-old.txt tokens-new.txt > tokdiff.txt
node tools/hunk-report.js tokens-new.txt tokdiff.txt changes.txt
```

`changes.txt` 里只列真正的改动（压缩器重新分配变量名造成的差异会被滤掉）。如果改动涉及数据表，再按上面的步骤重新导出。

## 许可与声明

游戏是致敬《无畏契约》的同人作品，地图布局、特工设计和武器设计来自 Riot Games 的知识产权。代码以 MIT 许可开源，版权归作者 yuan 所有，开源仓库：<https://github.com/WuZihang-bit/ContractWarzone>，见仓库根目录的 `LICENSE` 与 `README.md`。
