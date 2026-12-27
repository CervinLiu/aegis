# Windows 构建与发布说明（v0.9.20 候选）

> 当前交付物是**便携运行包/更新包**（`aegis-FromAlpha-v0.9.20.zip`），不是 Setup 安装器。本仓库在当前环境（Android Linux）中**没有** `desktop/`、`installer/`、`Setup.exe`、`uninstall.exe` 或 Windows 签名工具链，因此未重编 EXE、未重签、未生成安装器。以下是具备 Windows 开发机后的发布步骤。

## 1. 发布前必须补齐的发布物
- 重新编译桌面壳（WebView2 窗口/托盘/开机启动/DPI）为 v0.9.0，并更新资源版本（当前沿用 v0.8.0 `aegis.exe`）。
- 制作安装器 `Setup.exe`（安装界面/进度动画/默认目录/桌面与开始菜单快捷方式）与 `uninstall.exe`。
- 对 EXE 与安装器做 Authenticode 签名（自签名需说明信任限制；正式发布建议代码签名证书）。
- 生成 `build/`、`desktop/`、`installer/` 源目录与可复现脚本，并写入最终 `release-manifest.json`（含产物 SHA256）。

## 2. 应用层打包
```powershell
# 在 Windows 开发机
cd app
npm ci --no-audit --no-fund          # 安装 Windows 平台原生依赖（sharp/@napi-rs/canvas/@ffmpeg-installer/@ffprobe-installer）
npm test                              # 137 项测试（Windows 原生路径仍需逐项核对）
```
便携包内容：`aegis.exe`、`Microsoft.Web.WebView2.Core.dll`、`Microsoft.Web.WebView2.WinForms.dll`、`WebView2Loader.dll`、`runtime/node.exe`、`cli.js`、`app/`（含 node_modules）、`docs/`、README/使用说明、`release-manifest.json`。

## 3. 签名与安装器
- 用 `signtool sign /fd SHA256 /f cert.pfx /p <密码> /tr http://timestamp.digicert.com /td SHA256 <file>` 对 EXE 与 Setup 签名（证书由你提供，不入库）。
- 安装器应包含：安装界面与进度动画、默认安装目录、桌面/开始菜单快捷方式、卸载入口、安装后启动选项；托盘/开机启动为壳功能，需在 Windows 验证。
- 安装/卸载后检查：`app/data/auth-token` 生成、默认监听 127.0.0.1、浏览器面板 Cookie 鉴权、卸载不误删用户 `app/data` 与 `D:\WH workspace`（应询问）。

## 4. Windows 真机验收
按 `docs/WINDOWS_验证清单.md` 逐项勾选，重点：
- WebView2 壳、无边框顶栏、DPI、托盘、开机启动；
- PowerShell Computer Use / UIA / PrintWindow / WinRT OCR / 中文粘贴；
- Office COM（.doc/.xls/.ppt 转换、按应用探测、超时清理孤儿进程）；
- Edge/Chrome 浏览器自动化、WS 人工接管、PDF 浏览器；
- Windows 原生 ffmpeg/sharp/canvas 路径；
- 真实 API Key 下的聊天/搜索/媒体/MCP 与 50 任务基准。

## 5. 发布定位
在完成上述步骤前，本包只应标注为 **v0.9.20 候选版本**；`release-manifest.json` 中 `releaseChannel` 为 `portable-update-candidate`，不得宣称完整 Windows 发布包或 v1.0。
