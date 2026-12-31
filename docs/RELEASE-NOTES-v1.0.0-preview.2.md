# aegis v1.0.0-preview.2 — Local capability + kernel increments

> Developer preview. 不是生产版。默认只监听 `127.0.0.1`。

## Added since preview.1

- **L4 lockdown（本地具体动作）**：`POST /api/l4/lockdown/challenge` → 二次确认短语 → `POST /api/l4/lockdown`；撤销全部 access tokens、清空配对码、轮换本机主令牌、关闭远程访问（config + 重启说明）；审计 + 回滚说明。其他 L4 动作仍未接。
- **ConnectorHub 协议 v0 + echo mock**：manifest、install/enable/health/invoke/disable/uninstall 全生命周期；本地 `echo` connector 端到端；真实 OAuth 连接器仍为 C（未实现）。
- **ExecutionTarget mock**：ssh/docker/cloud mock 接口（超时/取消/产物回传）；local 保持真实；真实 SSH/Docker/Cloud 仍为 planned/B。
- **内核增量**：
  - AgentLoop 每工具 step 级 checkpoint + 取消传播（tests/89）
  - ContextEngine token 预算估算与裁剪（tests/84）
  - durable task 幂等创建/取消/重试派生（tests/91）
  - durable 状态文件跨进程文件锁（tests/90）
  - 团队任务原子认领（tests/92）
  - 模块 health 接口 + 启停审计（tests/82）
- tests 87–92 新增；最终测试数见验收报告。

## Inherited from preview.1

- P0-1..P0-4 关闭（tests/77–80）；Session API（`/api/sessions`）；TaskDrawer/ApprovalCard/ArtifactShelf；EventLog cursor + 哈希链；模块契约；50 任务 dry-run 框架；MIT 源码仓库、CI、P0-CLOSURE、release-check。

## Known limitations

- 50 任务真实基线（无模型 Key）、真实 OAuth、真实 SSH/Docker/Cloud、Windows 真机、安装器/签名/自动更新未完成。
- 内核是增量/适配层，不是完全重写；kill -9 手动续跑（未实现自动恢复）、多代理预算执行、全量状态文件跨进程锁仍需补。
- L4 其他动作（改审批协议/根权限/发布签名）未接；PTC 已移除，等待隔离 worker。
- 多租户、插件市场、远程目标真实鉴权不在本版。

## Verification

```text
npm ci && npm test
185 / 185 通过 / 0 失败 / 约 367 秒（代码提交 fe12f9f；版本提交 88017a1；干净克隆 commit 88017a1：185/185、349.60 秒；release-check PASS）
```

```text
AEGIS_SAFE_MODE=1 npm start
curl -fsS -H "X-WH-Token: $(cat data/auth-token)" http://127.0.0.1:31888/api/health
→ 200
```
