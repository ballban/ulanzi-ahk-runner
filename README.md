# ulanzi-ahk-runner

[![License: MITNC-1.1](https://img.shields.io/badge/License-MITNC--1.1-red.svg)](https://github.com/the-shop/mitnc/blob/v1.1/LICENSE)

一个基于 **MITNC-1.1**（源码可用协议）发布的 **UlanziDeck (Ulanzi Studio)** 插件，用于实现「一宏一脚本」的 **AutoHotkey v2** 进程启停控制，并让按键的图标与文字实时同步脚本的真实运行状态。

- **按一下按键**：启动对应的 `.ahk` 子进程，按键切为「运行中」状态（高亮图标 + 自定义文字）。
- **再按一下按键**：立即终止该子进程，按键切回「已停止」状态（暗色图标 + 自定义文字）。
- **自动状态回落**：脚本运行结束、报错退出，或在系统托盘 / 任务管理器被手动关闭时，按键自动切回「已停止」。
- **零前置依赖**：无需常驻总控 AHK 脚本，也无需配置 `F13`–`F24` 虚拟热键。

> English summary: A source-available (MITNC-1.1) UlanziDeck / Ulanzi Studio plugin that starts and stops standalone AutoHotkey v2 scripts directly via Node.js `child_process.spawn`, syncing each key's icon and label with the real process lifecycle.

---

## 环境要求

- Windows 10 / 11
- [Ulanzi Studio](https://www.ulanzi.cn/software/ulanzi_studio)（>= 2.1.0）
- [AutoHotkey v2](https://www.autohotkey.com/)（默认路径 `C:\Program Files\AutoHotkey\v2\AutoHotkey64.exe`）
- [Node.js](https://nodejs.org/)（仅开发/安装依赖时需要，建议 v18+）

---

## 目录结构

```text
ulanzi-ahk-runner/
├── com.ballban.ahkrunner.ulanziPlugin/     # 可直接安装到 Ulanzi Studio 的插件包
│   ├── manifest.json                       # 插件清单
│   ├── en.json / zh_CN.json                # 国际化文案
│   ├── package.json                        # 插件依赖（ws）
│   ├── assets/icons/                       # 内置默认双态图标（可自行替换）
│   ├── libs/                               # 官方 UlanziDeckPlugin-SDK 前端库 (Apache-2.0)
│   ├── plugin/
│   │   ├── app.js                          # Node.js 主服务入口
│   │   ├── processManager.js               # 进程管理（Map<context, Entry>、kill/taskkill）
│   │   ├── argsParser.js                   # 启动参数解析（支持引号与空格）
│   │   └── ulanzi-api/                     # 官方 UlanziDeckPlugin-SDK Node 库 (Apache-2.0)
│   └── property-inspector/toggle/          # 右侧属性配置面板
├── scripts/
│   ├── install-dev.ps1                     # 开发调试安装脚本（复制 / 软链接）
│   └── test-verify.mjs                     # 模拟 Ulanzi Studio 协议的端到端测试脚本
├── test-scripts/                           # 验证用 AutoHotkey v2 测试脚本
│   ├── long_running.ahk
│   └── auto_exit.ahk
├── LICENSE                                 # MITNC-1.1 License
└── README.md
```

---

## 安装与调试

### 方式一：使用安装脚本（推荐）

在仓库根目录打开 PowerShell：

```powershell
# 复制安装到 %APPDATA%\Ulanzi\UlanziDeck\Plugins\
.\scripts\install-dev.ps1

# 或使用软链接/目录联接模式（便于修改代码后直接重启 Ulanzi Studio 调试）
.\scripts\install-dev.ps1 -Symlink
```

脚本会自动检测并安装 `com.ballban.ahkrunner.ulanziPlugin` 目录下的生产依赖（`ws`）。

### 方式二：手动安装

1. 安装插件依赖：
   ```powershell
   cd com.ballban.ahkrunner.ulanziPlugin
   npm install --omit=dev
   ```
2. 将整个 `com.ballban.ahkrunner.ulanziPlugin` 目录复制到：
   ```text
   %APPDATA%\Ulanzi\UlanziDeck\Plugins\
   ```
3. 重启 Ulanzi Studio。

### 调试参数（可选）

启动 Ulanzi Studio 时可附加官方调试参数：

```text
"C:\...\Ulanzi Studio.exe" --log --webRemoteDebug --nodeRemoteDebug
```

- HTML 属性面板调试：浏览器访问 `http://localhost:9292`
- Node.js 主服务调试：Chrome 访问 `chrome://inspect`

---

## 配置项说明

将 **AHK Runner → AHK 脚本开关** 拖到任意按键后，在右侧面板中配置：

| 配置项 | 是否必填 | 说明 |
| --- | --- | --- |
| `.ahk 脚本路径` | 必填 | 要启停的目标 AutoHotkey v2 脚本文件，支持直接输入或点击右侧图标浏览。 |
| `附加启动参数` | 可选 | 传递给脚本的命令行参数，支持单/双引号包裹带空格参数，例如 `--mode fast "my file.txt"`。 |
| `已停止文字` | 可选 | 脚本未运行时按键上叠加的文字（留空则不叠加）。 |
| `运行中文字` | 可选 | 脚本运行时按键上叠加的文字（留空则不叠加）。 |
| `当前按键覆盖` | 可选 | 仅针对当前按键覆盖 AutoHotkey 可执行文件路径；留空则继承全局默认路径。 |
| `全局默认路径` | 可选 | 通过插件全局设置保存，默认值为 `C:\Program Files\AutoHotkey\v2\AutoHotkey64.exe`。 |

> 提示：可以在 Ulanzi Studio 中直接替换按键的双态图标；内置默认 SVG 图标位于 `assets/icons/state-stopped.svg`（状态 0）与 `assets/icons/state-running.svg`（状态 1）。

---

## 进程管理与安全机制

- 使用 `child_process.spawn(ahkPath, [scriptPath, ...args], { windowsHide: true, cwd: path.dirname(scriptPath) })` 启动独立进程。
- 以 `context` 为键维护 `Map<context, Entry>`，同一脚本或不同脚本均可绑定到多个按键互不干扰。
- 点击停止时优先调用 `child.kill()`；若进程在 500ms 后仍未退出或 `kill()` 失败，自动兜底执行 `taskkill /PID <pid> /T /F` 清理残留进程树。
- 收到 `clear`（移除按键）或插件主服务退出（`SIGINT` / `SIGTERM` / `exit` / WebSocket 断开）时，自动终止仍在运行的关联子进程，避免孤儿进程。
- 路径为空、脚本不存在或 `AutoHotkey64.exe` 不存在时，通过 `$UD.toast(...)` 与 `$UD.showAlert(context)` 提示并保持停止状态。
- 当前版本不进行管理员权限提权，子进程默认继承 Ulanzi Studio 的权限。

---

## 本地自动化验证

仓库内置了模拟 Ulanzi Studio WebSocket 协议的验证脚本，可直接检验以下场景：

1. 启动长期运行脚本 → 按键切为运行中状态（state=1）且真实 AHK 进程存在。
2. 再次点击 → 立即终止真实 AHK 进程并切回已停止状态（state=0）。
3. 启动短时自退脚本（含附加参数）→ 参数正确传递，脚本退出后按键自动恢复已停止状态（state=0）。
4. 脚本路径不存在 / 为空 / AHK 路径错误 → 触发 `toast` 与 `showAlert` 提示并保持停止状态。
5. `clear` 事件 → 自动终止关联的仍在运行的子进程。

运行方式：

```powershell
node scripts/test-verify.mjs
```

---

## 自定义命名（Fork 发布）

如果你希望以自己的命名空间发布插件，可同步修改以下位置：

- 插件目录名：`com.<author>.ahkrunner.ulanziPlugin`
- `manifest.json` 中的 `Author`、`UUID`（必须为 4 段）及 `Actions[0].UUID`（必须为 5 段及以上）
- `plugin/app.js` 中的 `PLUGIN_UUID`
- `property-inspector/toggle/inspector.js` 中 `$UD.connect(...)` 的 Action UUID

---

## 致谢与协议声明

- 本项目原创部分采用 [MIT + No Capture License (MITNC-1.1)](./LICENSE)（`LicenseRef-MITNC-1.1`，源码可用协议，非 OSI 开源协议；源自 [the-shop/mitnc](https://github.com/the-shop/mitnc)）。
- `com.ballban.ahkrunner.ulanziPlugin/libs/` 与 `com.ballban.ahkrunner.ulanziPlugin/plugin/ulanzi-api/` 来自官方 [UlanziDeckPlugin-SDK](https://github.com/UlanziTechnology/UlanziDeckPlugin-SDK)，仍遵循其原始 **Apache License 2.0** 协议（不受 MITNC-1.1 覆盖）。
