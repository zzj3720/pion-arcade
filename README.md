# Pion Arcade

基于 **Pion** + **Invar** 构建的原生增量/放置游戏平台（支持 **Android APK** 与 **macOS**），收录「130 款增量游戏从夯到拉」完整图鉴，并为其中 22 款开源 HTML5/JS 游戏提供**按需动态下载、SHA-256 校验、离线 WebView 运行与独立本地存档**。

## 核心特性

- **轻量安装包（动态加载）**：APK 本体仅包含原生宿主、22 张自定义封面、游戏目录与适配注入脚本（约 8–9 MB），不再内置 34 MB 游戏资源。
- **按需下载与安全校验**：点击任意可玩游戏即可从 GitHub Releases (`games-v1`) 流式下载 `.zip` 游戏包，内置纯 C FIPS 180-4 **SHA-256 校验**、**zip-slip 防护**与原子目录替换；实时展示封面底部进度条与详情面板进度条。
- **卸载保留存档**：可在详情页随时卸载单个游戏包释放空间，本地独立存档（`saves/<slug>.json`）始终保留，重新安装即续玩。
- **在线刷新目录**：点击顶部刷新按钮即可拉取最新 `catalog.json`（含新游戏包地址、版本与校验哈希），离线时自动回退本地缓存。
- **移动端适配与游戏内菜单**：按游戏注入 `__gp_shim.js` 与自适应 CSS，支持画质缩放（75%–115%）、横竖屏切换、手机适配开关、存档导入/导出与二次确认重置。
- **130 款完整图鉴**：支持「可玩 / 全榜」切换、档位/玩法/中文/已安装/收藏筛选与实时关键词搜索。

## 目录结构

- `packages/core/`：纯 Pion 目录解析、筛选排序、存档序列化与路由注入逻辑（含单元测试）
- `packages/app/`：跨端 UI、背景 Worker（`std/fetch` 下载 + 目录刷新 + 离线 Site 响应）、Player 宿主（含 UI Craft 检查测试）
- `packages/shots/`：基于 Metal 离屏渲染的 5 张 UI 截图生成工具
- `native/gp_pack.c`：APK/ZIP 只读索引、`installed/` 动态覆盖层、SHA-256 校验、原子解包与 detached worker 入口
- `assets/`：`catalog.json`、`__gp_shim.js`、移动端适配 CSS（`adapters/`）与 22 张自绘封面 + UI 图标（`thumbs/`）
- `android/`：Android `ArcadeActivity`（注入数据/APK 路径与系统 HTTP 代理环境变量）、暗色系统栏样式与清单
- `tools/`：`make_covers.py`（封面与图标生成）、`pack_games.py`（确定性打包与 SHA-256 更新）、`test_gp_pack.c`（C 自测与 APK 资源检查）、`verify_dex.py`（DEX 引用校验）
- `scripts/`：`env.sh`、`bootstrap.sh`、`build_apk.sh`

## 构建与测试

```bash
source scripts/env.sh

# C 包管理器自测（校验失败、zip-slip 防护、原子安装、卸载保留存档）
cc -O2 -DGP_NO_PION_RT -o out/test_gp_pack tools/test_gp_pack.c native/gp_pack.c -lz

# 单元测试（含移动端/桌面端 UI Craft 与滚动故障审计）
"$PIONC" test packages/core
"$PIONC" test packages/app

# 构建 macOS 原生应用
"$PIONC" build --release packages/app -o out/macos/pion-arcade

# 生成 5 张高清离屏截图
"$PIONC" build --release packages/shots -o out/gp_shots && ./out/gp_shots

# 构建轻量 Android ARM64 APK（默认 BUNDLE_GAMES=0；设 BUNDLE_GAMES=1 可全内置打包）
bash scripts/build_apk.sh
```

## Releases

- **最新客户端**：[`v1.1.0`](https://github.com/zzj3720/pion-arcade/releases/tag/v1.1.0)（轻量动态加载 APK）
- **游戏包仓库**：[`games-v1`](https://github.com/zzj3720/pion-arcade/releases/tag/games-v1)（22 个确定性 `.zip` 包与 `catalog.json`）

## 致谢与声明

游戏源码版权归各自开源作者所有，本仓库仅分发原生客户端、目录索引与适配层代码。依赖固定版本：`AFK-surf/pion`（`062d379`）与 `AFK-surf/invar`（`23cfce0`）。
