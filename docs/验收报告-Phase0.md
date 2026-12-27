# 验收报告 · Phase 0 基线

日期：2026-12-19
状态：**通过**

## 做了什么
- `git init` + 基线提交 `3d15363`（tag `v0.8.0`）；`.gitignore` 排除 node_modules/runtime/EXE/DLL/data；原始 zip 未改动。
- 建立独立 Linux 测试副本 `/root/workspace/wh-test`（不污染 Windows 发布包），`npm ci` 安装 Linux 原生依赖（sharp-linux-arm64、@napi-rs/canvas-linux-arm64-gnu、ffmpeg/ffprobe linux-arm64）。
- 真实测试入口 `app/tests/run-tests.js`（Node 内置 `node:test`，`--test-concurrency=1`）+ `helpers.js`（临时数据目录、启动隔离测试服务、令牌请求）。
- `WH_DATA_DIR` 环境变量支持（测试/多实例数据隔离）；`package.json engines >=22.5`；`scripts/sync-test.sh`、`scripts/test-linux.sh`。
- 审计 bug 全量台账 `docs/执行进度.md`（A1-A18、B1-B31、C1-C42 共 91 行）。
- Block 4 调研启动：4 组 subagent 完成 `docs/竞品调研/01-04-*.md`（覆盖 23 个产品、约 1600 行、200+ 来源），汇总文档进行中。

## 验证
```bash
cd /root/workspace/work-harness && bash scripts/test-linux.sh
```
Phase 0 时：2/2 通过（服务启动/健康检查/配置隔离/文档工具冒烟）；测试服务在 Linux 下可启动并响应：
`{"ok":true,"version":"0.8.0","name":"Work Harness","browserAvailable":false,"office":false}`。

## 局限
- Windows 原生模块/EXE/Office/UIA/OCR 无法在本机实跑；已建 Windows 验证清单流程，Phase 1/后续逐步补充。
- `app/node_modules`（Windows 版）尚未同步新增纯 JS 依赖 exceljs，打包前必须同步（已记录在进度台账 0.7）。
