# P0 Closure — 发布前证据（v1.0.0-rc.1）

- 版本：1.0.0-rc.1
- Tag：v1.0.0-rc.1（tag 指向本证据文件所在提交；代码提交为 `dfabcfd`）
- 代码 Commit：`dfabcfd`（clean clone 验证提交；tag 与本文件为证据提交，差异仅文档/证据）
- 测试人：DSH Go（自动化 + 人工核对）
- 环境：Linux arm64 / Node v24.22.3 / npm 11.19.1；CI 目标 Ubuntu Node 22
- 日期：2026-12-27

> 本文件只写本次 rc.1 的真实证据；不再保留旧版本数字。完整运行日志在仓库外 `aegis-release-evidence/` 与发布包内。

## P0-1 六条命令路径

用 editor 令牌逐条请求（测试 `tests/77-p0-command-exec.test.js`）：

| 路径 | 请求 | 期望 | 实际状态码 | 副作用 | 证据 |
|---|---|---|---|---|---|
| verify | `POST /api/conversations/:id/verify`（实际路由；模板的 `/api/verify` 为简写） | 403 或审批 | **403** | 无 | tests/77 断言 status 403 + marker 不存在 |
| MCP test | `POST /api/mcp/test` | 403 或审批 | **403** | 无 | tests/77 |
| schedules | `POST /api/schedules` | 403 或审批 | **403** | 无 | tests/77 |
| code-run | `POST /api/code/run` | 403 或审批 | **403** | 无 | tests/77 |
| exec | `POST /api/exec` | 403 或审批 | **403** | 无 | tests/77；admin 的 `approvalPolicy=allow` 返回 400 `APPROVAL_POLICY_FORBIDDEN` |
| computer | `POST /api/computer/input` | 403 或审批 | **403** | 无 | tests/77 |

结论：`[x] 全部失败/进入审批` `[ ] 有路径仍可执行`

## P0-2 配对与根路径

| 检查 | 期望 | 实际 | 证据 |
|---|---|---|---|
| editor 申请 pairing | 只得到受限会话（role + projectIds + 过期） | **403**（admin-only；安全模式直接 403 SAFE_MODE） | tests/78 断言 403 |
| editor 访问 `/api/access-tokens` | 403 | **403** | tests/78 |
| 未认证 `GET /` | 不再 `Set-Cookie: wh_session=<主令牌>` | 远程未配对 GET `/` 无 Set-Cookie | tests/78 |
| 配对 Cookie | 独立短期 editor 令牌、带 Secure | 302 + `wh_session`（HttpOnly/Secure），非 s.token | tests/78 |
| 设置页 XSS payload | 不执行 | `p0-apis.js` 无 innerHTML 拼接，使用 textContent；CSP `script-src 'self'` | tests/78 静态断言 + CSP 响应头 |
| CSP 响应头 | 至少 `script-src 'self'` | `script-src 'self'`、`object-src 'none'`、`frame-ancestors 'none'` | tests/78 |

结论：`[x] 全部通过` `[ ] 有残留`

## P0-3 审批矩阵

| 工具 | 攻击 | 期望 | 实际 | 证据 |
|---|---|---|---|---|
| `verifier_set` | 设置命令后下一轮执行 | 不执行，或升 L3 人工批 | command 类型禁用；verifier_set 拒收 command 检查 | tests/79 |
| `eval_run` | `{autoApprove:true}` 遇 L3 | 仍挂起，不自动批 | L3 强制 deny，不进 autoApprove | tests/79 |
| `agent_respond` | 跨会话批准 | 拒绝 | execute 仅接受 human 上下文 | tests/79 |
| `code_test` | 任意命令 | 只允许白名单 | package.json scripts 也校验首命令 + 无 shell 元字符 | tests/79 |

结论：`[x] 全部通过` `[ ] 有残留`

## P0-4 PTC

| 检查 | 期望 | 实际 | 证据 |
|---|---|---|---|
| PTC 默认状态 | 关闭，或独立子进程隔离 | 已从工具注册表移除；run_code 不存在；安全模式阻断 code_run/computer/terminal/background | tests/80 |
| `process.pid` | 与宿主不同（若启用） | 不适用：PTC 未注册、未启用 | tests/80 |
| `getBuiltinModule` / 宿主函数 | 不可达 | 不适用：工具不可调用；没有 vm 执行入口 | tests/80 |

结论：`[x] 已隔离/默认关闭` `[ ] 仍可逃逸`

## 全量测试

```text
命令：npm test（rc.1 候选；commit dfabcfd）
结果：tests 191 / pass 191 / fail 0 / cancelled 0 / skipped 0 / todo 0
耗时：393909.299023 ms（完整运行）；干净克隆 401827.072408 ms
```

```text
命令：npm run test:security（含 P1-5/P1-9 回归）
结果：tests 25 / pass 25 / fail 0 / 耗时 60.13 秒
```

## 干净克隆启动

```text
命令：git clone /root/workspace/aegis-0.9.22-alpha.2 /tmp/aegis-clean4
      cd /tmp/aegis-clean4 && npm ci
      AEGIS_SAFE_MODE=1 npm start
健康检查：curl -fsS -H "X-WH-Token: $(cat data/auth-token)" http://127.0.0.1:31888/api/health
结果：
{"ok":true,"version":"1.0.0-rc.1","name":"aegis","browserAvailable":false,"office":false}
HTTP 200（scripts/release-check.sh --start：RESULT PASS；端口 31888）
```

注意：`/api/health` 按安全设计需要本机 `X-WH-Token`；模板里无 token 的命令会 401。

## 依赖与发布工程证据

- `npm run audit:gate`（`AEGIS_AUDIT_REGISTRY=https://registry.npmjs.org`）：**critical=0 high=14 moderate=2 low=1 — RESULT PASS**；14 个 high 全在 `docs/security/DEPENDENCY-RISK.md` 与 `scripts/audit-gate.mjs` 接受清单。
- `git bundle verify`：含完整历史与 tag（最终 bundle 在 tag 后生成；见发布说明/文件）。
- `git fsck` 的 4 个 dangling tag 旧对象已在 `docs/TAG-HISTORY.md` 解释；不再移动 tag。
- 升级/回滚：`docs/ROLLBACK.md`。

## 最终判定

- `[x]` 4 个 P0 全部关闭，且有回归测试（tests/77–80；安全子集 25/25）
- `[x]` 没有新增 P0（全量 191/191；P0 回归通过）
- `[x]` 本地发布候选验收通过（干净克隆 191/191、release-check --start PASS、health 200）
- `[x]` 可打 `v1.0.0-rc.1` 标签；**外部依赖（真实 OAuth/SSH/Cloud、Windows、50 任务真实基线、签名安装器）仍未完成，不宣称 1.0.0 正式版**
- `[ ]` 只能发布 `v0.9.22-alpha.3`（不适用：本轮 7 个 Must ship 已按 rc.1 收口，外部项单列）

签名：DSH Go（2026-12-27）
