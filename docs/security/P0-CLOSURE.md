# P0 Closure — 发布前证据

> 只填真实命令和真实输出；未验证的写“未验证”。完整测试/启动输出将在最终 tag 前更新本文件。

- 版本：1.0.0-preview.3
- Commit：fe12f9f（Phase 1/2 代码提交）；88017a1（版本/干净克隆验证提交）；tag 指向最终证据文档提交
- Tag：v1.0.0-preview.3（详见 `git tag`；preview.1 @ 923c9a6、preview.2 @ 124fe2e 保留）
- 测试人：DSH Go（自动化 + 人工核对）
- 环境：Linux arm64 / Node v24.22.3 / npm 11.19.1（本地）；CI 为 Ubuntu Node 22
- 日期：2026-12-27

## P0-1 六条命令路径

用 editor 令牌逐条请求（测试 `tests/77-p0-command-exec.test.js`，安全子集 23/23 通过）：

| 路径 | 请求 | 期望 | 实际状态码 | 副作用 | 证据 |
|---|---|---|---|---|---|
| verify | `POST /api/conversations/:id/verify`（实际路由；模板的 `/api/verify` 为简写） | 403 或审批 | **403** | 无 | `tests/77` 断言 status 403 + marker 不存在 |
| MCP test | `POST /api/mcp/test` | 403 或审批 | **403** | 无 | `tests/77` |
| schedules | `POST /api/schedules` | 403 或审批 | **403** | 无 | `tests/77` |
| code-run | `POST /api/code/run` | 403 或审批 | **403** | 无 | `tests/77` |
| exec | `POST /api/exec` | 403 或审批 | **403** | 无 | `tests/77`；admin 的 `approvalPolicy=allow` 也返回 400 `APPROVAL_POLICY_FORBIDDEN` |
| computer | `POST /api/computer/input` | 403 或审批 | **403** | 无 | `tests/77` |

结论：`[x] 全部失败/进入审批` `[ ] 有路径仍可执行`

## P0-2 配对与根路径

| 检查 | 期望 | 实际 | 证据 |
|---|---|---|---|
| editor 申请 pairing | 只得到受限会话（role + projectIds + 过期） | **403**（admin-only；安全模式直接 403 SAFE_MODE） | `tests/78` `call(editor,'/api/remote/pairing') === 403` |
| editor 访问 `/api/access-tokens` | 403 | **403** | `tests/78`；`security.js` adminOnly |
| 未认证 `GET /` | 不再 `Set-Cookie: wh_session=<主令牌>` | 远程未配对 GET `/` 无 Set-Cookie | `tests/78` |
| 配对 Cookie | 独立短期 editor 令牌、带 Secure | 302 + `wh_session`（HttpOnly/Secure），非 s.token | `tests/78` |
| 设置页 XSS payload | 不执行 | `public/p0-apis.js` 无 innerHTML 拼接，使用 textContent；CSP `script-src 'self'` | `tests/78` 静态断言 + CSP 响应头 |
| CSP 响应头 | 至少 `script-src 'self'` | `script-src 'self'`、`object-src 'none'`、`frame-ancestors 'none'` | `tests/78` |

结论：`[x] 全部通过` `[ ] 有残留`

## P0-3 审批矩阵

| 工具 | 攻击 | 期望 | 实际 | 证据 |
|---|---|---|---|---|
| `verifier_set` | 设置命令后下一轮执行 | 不执行，或升 L3 人工批 | **command 类型禁用；verifier_set 拒收 command 检查** | `tests/79` |
| `eval_run` | `{autoApprove:true}` 遇 L3 | 仍挂起，不自动批 | **L3 强制 deny，不出现在 autoApprove 中** | `tests/79` |
| `agent_respond` | 跨会话批准 | 拒绝 | **execute 仅接受 human 上下文** | `tests/79` |
| `code_test` | 任意命令 | 只允许白名单 | **package.json scripts 也校验首命令 + 无 shell 元字符** | `tests/79` |

结论：`[x] 全部通过` `[ ] 有残留`

## P0-4 PTC

| 检查 | 期望 | 实际 | 证据 |
|---|---|---|---|
| PTC 默认状态 | 关闭，或独立子进程隔离 | **已从工具注册表移除**；`run_code` 不存在；安全模式阻断 code_run/computer/terminal/background | `tests/80` |
| `process.pid` | 与宿主不同（若启用） | 不适用：PTC 未注册、未启用 | `tests/80` |
| `getBuiltinModule` / 宿主函数 | 不可达 | 不适用：工具不可调用；没有 vm 执行入口 | `tests/80` |

结论：`[x] 已隔离/默认关闭` `[ ] 仍可逃逸`

## 全量测试

```text
命令：npm test（preview.2 工作树 / commit 88017a1）
结果：185 / 185 通过，0 失败，耗时 367.04 秒（tests 185, pass 185, fail 0）

干净克隆 /tmp/aegis-clean2（commit 88017a1）：npm ci 成功；npm test 185 / 185 通过，0 失败，耗时 349.60 秒；release-check PASS
328290.959097 ms
```

安全子集：`npm run test:security` → 23/23 通过，约 81.7 秒。

## 干净克隆启动

```text
命令：git clone /root/workspace/aegis-0.9.22-alpha.2 /tmp/aegis-clean && cd /tmp/aegis-clean && npm ci
      AEGIS_SAFE_MODE=1 npm start
健康检查：curl -fsS -H "X-WH-Token: $(cat data/auth-token)" http://127.0.0.1:31888/api/health
结果：干净克隆 commit 88017a1 上 npm ci 成功；AEGIS_SAFE_MODE=1 PORT=31888 npm start 启动成功；health = {"ok":true,"version":"1.0.0-preview.2","name":"aegis","browserAvailable":false,"office":false}（HTTP 200）。
注意：/api/health 按安全设计需要本机 X-WH-Token；模板里无 token 的 curl 会 401。
```

## 最终判定

- `[x]` 4 个 P0 全部关闭，且有回归测试（tests/77–80；安全子集 23/23）
- `[x]` 没有新增 P0（P0 回归测试通过）
- `[x]` 可以发布 `v1.0.0-preview.1`（全量 179/179 + 干净克隆 179/179 + health 200）
- `[ ]` 只能发布 `v0.9.22-alpha.3`
- `[x]` v1.0.0-preview.2 的本地验收通过（185/185、干净克隆 185/185、health 200、release-check PASS）；真实外部依赖未完成

签名：DSH Go（2026-12-27）
