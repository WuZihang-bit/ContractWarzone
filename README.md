# 契约战域 · 像素战术版（Contract Warzone）

网页端的 5V5 像素风战术射击游戏：单机人机对战、训练场、联机大厅。全部美术与音效由代码在运行时生成，没有外部资源文件，也无需安装任何依赖。

**关键词**：无畏契约 · VALORANT · 像素枪战 · 像素风 · 多人联机 · 战术射击 · FPS · 5V5 · 训练场 · 联机大厅 · 同人 · 网页游戏

**作者：yuan** · 许可：[MIT](LICENSE) · 开源仓库：[WuZihang-bit/ContractWarzone](https://github.com/WuZihang-bit/ContractWarzone)

> 非官方同人作品，致敬《无畏契约》（VALORANT）。本项目与 Riot Games 无关联，VALORANT 及相关名称、设计归 Riot Games 所有。

## 功能

- **单机 5V5**：30 位特工、12 张地图、25 把武器，含爆能器装拆、经济系统、技能系统，电脑难度四档，获胜回合数 4 / 7 / 13 可选。
- **训练场**：自由靶场（F1）、50 击杀（F2）、100 击杀（F3）、30 秒速射（F4）、实战对枪（F5）；可切换移动靶横移（F6）、重甲 150 / 无甲 100（F7）、无限弹药技能（F8）。
- **联机大厅**：房间码加入，选边、选特工、加人机、聊天、观战席。
- **武器外观**：涂装预览与选用。
- **画面与手感**：像素战术画风、动态准星扩散、自定义准星、自动画质与动态分辨率、沉浸全屏。

## 快速开始

需要 Node.js 18+。

```bash
node serve.js                  # 默认 5173 端口，监听 0.0.0.0
node serve.js 8080             # 指定端口
node serve.js 8080 127.0.0.1   # 指定端口和监听地址
```

然后打开 <http://localhost:5173/>。也可以直接用浏览器打开 `index.html` 玩单机；联机需要服务端。

### 操作

| 按键 | 作用 |
| --- | --- |
| W A S D / 空格 / 左 Ctrl / Shift | 移动 / 跳跃 / 下蹲 / 静步 |
| 鼠标左键 / 右键 | 射击 / 开镜或副功能 |
| R · 1 2 3 4 · B · Tab | 换弹 · 切枪 · 买枪 · 计分板 |
| F · Y | 装包拆包 · 检视武器 |
| C Q E X | 技能 |
| Esc · Enter | 暂停 · 聊天 |

## 部署（Linux + systemd）

```bash
sudo bash install.sh            # 默认 5173 端口
sudo bash install.sh 8080       # 指定端口
systemctl status contract-warzone
journalctl -u contract-warzone
```

脚本把 `index.html`、`serve.js`、`css/`、`js/` 复制到 `/opt/contract-warzone`，并以非 root 沙箱方式注册并启动 `contract-warzone` 服务。

服务端状态接口：`curl http://127.0.0.1:5173/status`，返回当前在线人数、房间数和对局中人数。

## 联机说明

- 客户端自动连接页面所在地址的 `/ws`；直接以 `file:` 方式打开页面时，默认连 `ws://localhost:5173/ws`。
- 服务端上限：64 个连接、16 个房间。每个房间进攻方、防守方各 5 人，观战席 4 个；开局时不足 5 人的一侧自动补人机，房主也可以事先添加人机。
- 对局由房主的客户端模拟，服务端负责房间管理和消息转发。

## 目录结构

```
.
├── index.html              页面与界面结构
├── serve.js                静态文件 + WebSocket 联机服务
├── install.sh              Linux（systemd）部署脚本
├── css/valorant-theme.css  主题样式
├── js/game.core.js         游戏核心（内含 three.js）
├── js/valorant-ui.js       界面与机制增强
├── js/valorant-range.js    训练场
├── reference/              设计资料：数据集、文档、历史构建版本、生成脚本
├── LICENSE
└── THIRD_PARTY_LICENSES.md
```

`reference/` 是设计资料，游戏运行不依赖它，部署脚本也不会拷贝它；内容见 [reference/README.md](reference/README.md)。

## 作者与许可

作者：**yuan**。代码以 [MIT 许可](LICENSE) 开源，任何人都可以自由使用、修改和分发，唯一要求是保留出处：

- **复制或修改本项目的源码**（整体或大部分）：保留根目录的 `LICENSE` 文件，以及各源码文件头部的作者署名。
- **引用其中一部分代码**：在你的文件头或项目说明里写明来源，例如：

  ```text
  部分代码来源：Contract Warzone（契约战域 · 像素战术版）
  作者：yuan
  许可：MIT
  ```

- **基于本项目发布修改版**：请在 README 或游戏内的关于说明中保留上述署名。

第三方组件（three.js）的版权声明见 [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md)。
