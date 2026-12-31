# P0 Closure — 发布前证据（v1.0.0-rc.4）

- 版本：1.0.0-rc.4
- Tag：v1.0.0-rc.4（tag 指向本证据文件所在提交；代码提交为 `f3e4d3b`）
- 代码 Commit：`f3e4d3b`（clean clone 验证提交；tag 与本文件为证据提交，差异仅文档/证据）
- 测试人：DSH Go（自动化 + 人工核对）
- 环境：Linux arm64 / Node v24.22.3 / npm 11.19.1；CI 目标 Ubuntu Node 22
- 日期：2026-12-31

> 本文件只写本次 rc.4 的真实证据；不保留旧版本数字。完整运行日志在仓库外 `aegis-release-evidence/` 与发布包内。

## rc.3 审阅 P0 修复状态

| 项目 | 状态 | 证据 / 说明 |
|---|---|---|
| P0-01 flow 轮转/哈希链/分页 | 已修 | `flow.seg-*.jsonl` + `flow.index.json`；跨段校验、seq 连续性、跨段 cursor；tests/99 |
| P0-02 主循环 tokenizer/ContextEngine | 已修 | AgentLoop 用 `ContextEngine.build`（gpt-tokenizer 预算）；tests/100 P0-02 |
| P0-03 kill -9 表述 | 已改 | 明确手动续跑，不是自动恢复；README/发布说明/日志已改 |
| P0-04 会话写路径锁 | 已修 | `/api/conversations/:id/*` 非 GET 路由共用 `withConversationLock`；tests/100 P0-04 |
| P0-05 summary.md 一致 | 已修 | 自动摘要 `writeSummary`；GET 回退 conversation.summary；tests/100 P0-05 |
| P0-06 浏览器/平台提示 | 已修 | Linux/macOS/Playwright 探测 + 平台提示；tests/100 P0-06；web_fetch 兜底会关闭自启浏览器 |
| P0-07 文档/证据纠错 | 已修 | 无仓库 URL 占位；tests/99 旧引用、矩阵矛盾、tag 历史、Chromium 前提、bundle 同步 |
| P0-08 工作目录 | 部分 | 已删除 `sessions/<id>` 脚手架；仍用全局 `workspace/`，项目 rootDir/每项目 cwd 未实现（已写明，不宣称隔离） |

## 全量测试

```text
命令：npm test（rc.4 干净克隆；commit f3e4d3b）
结果：tests 199 / pass 199 / fail 0 / cancelled 0 / skipped 0 / todo 0
耗时：399537.097332 ms（干净克隆完整运行）
```

前提：tests/95 和 web_fetch 浏览器兜底需要 Chromium；本机为 Playwright 缓存（`findBrowserExecutable` 已支持 Linux `/usr/bin/chromium`、Playwright 缓存、`DOC_AGENT_BROWSER_PATH` / `PLAYWRIGHT_CHROMIUM_EXECUTABLE`）。没有浏览器的环境会跳过 tests/95（198 pass + 1 skip），不能把该环境结果写成 199/199。

```text
命令：npm run test:security
结果：tests 25 / pass 25 / fail 0 / 耗时 63.46 秒
```

## 干净克隆启动

```text
命令：git clone /root/workspace/aegis-0.9.22-alpha.2 /tmp/aegis-clean9
      cd /tmp/aegis-clean9 && npm ci
      AEGIS_SAFE_MODE=1 npm start
健康检查：curl -fsS -H "X-WH-Token: $(cat data/auth-token)" http://127.0.0.1:31888/api/health
结果：
{"ok":true,"version":"1.0.0-rc.4","name":"aegis","browserAvailable":true,"office":false}
HTTP 200（scripts/release-check.sh --start：RESULT PASS；端口 31888）
```

注意：`/api/health` 按安全设计需要本机 `X-WH-Token`；模板里无 token 的命令会 401。第一次 release-check 因残留旧服务器占用端口导致 health 失败，清理后同一 clean clone 重跑 PASS。

## 依赖与发布工程证据

- `npm run audit:gate`（`AEGIS_AUDIT_REGISTRY=https://registry.npmjs.org`）：**critical=0 high=15 moderate=2 low=1 — RESULT PASS**；新增 `ws` high 已登记接受并在 `DEPENDENCY-RISK.md` 说明；其余 14 个 high 沿用接受清单。
- `git bundle verify aegis-preview.bundle`：bundle 放在仓库根（`.gitignore` 忽略，不提交以避免递归）；最终 bundle 在 tag 后生成并校验。
- 旧 alpha tag 的历史对象在 `docs/TAG-HISTORY.md` 解释；不再移动已发布 tag；rc.2 在交付前的本地修正已如实记录。
- 升级/回滚：`docs/ROLLBACK.md`。

## 最终判定

- `[x]` P0-01..P0-07 按 rc.3 审阅修复，且有回归测试（tests/99/100 及既有测试）
- `[x]` P0-08 已做决策：删除脚手架并如实说明项目 rootDir 未实现（**不满足“项目独立 cwd / 会话互读隔离”**）
- `[x]` 本地发布候选验收通过（干净克隆 199/199、release-check --start PASS、health 200）
- `[x]` 可打 `v1.0.0-rc.4` 标签；**外部依赖（真实 OAuth/SSH/Cloud、Windows、50 任务真实基线、签名安装器）仍未完成，不宣称 1.0.0 正式版**
- `[ ]` 只能发布 `v0.9.22-alpha.3`（不适用：Must ship 已按 rc.4 收口，外部项单列）

签名：DSH Go（2026-12-31）
