# aegis 1.0.0-preview.3 安全预览威胁模型

日期：2026-12-27；版本：1.0.0-preview.3（Developer Preview，非生产版）

## 资产
- 本机文件/文档/代码工程；用户模型 API Key；访问令牌；项目数据；会话/记忆；浏览器/UIA 权限；运行账户的系统命令能力。
- 主要交付形态：本机 HTTP 服务（默认 127.0.0.1）+ 浏览器 UI；可选显式远程访问；Windows 便携壳（旧 0.8.0 shell，不在本次开源源包内）。

## 信任边界
1. **网络边界**：默认仅本机回环；`AEGIS_SAFE_MODE=1` 默认强制 loopback、关闭远程访问与配对；远程模式需 `AEGIS_SAFE_MODE=0` + 显式 `WH_REMOTE_ACCESS=1`/配置 + 管理员开启。
2. **身份/能力边界**：本机主令牌=admin；访问令牌角色 admin/editor/viewer；路由用 `requireCapability`（process.exec/mcp.manage/schedule.manage/code.run/computer.input/remote.pair/remote.enable 仅 admin）；editor 无系统命令能力。
3. **审批边界**：L3 永不自动放行；`approvalPolicy=allow` 已删除；eval autoApprove 仅 L1/L2；`verifier_set` 命令已关闭；`agent_respond` 需要人类上下文；`code_test` 与 package.json 写入 L3；审批绑定会话与项目。
4. **进程/网络边界**：PTC 从工具注册表移除；危险工具在安全模式被阻断；出站 HTTP 走 `safeFetch`（校验私网/回环/元数据地址 + 自定义 DNS lookup 绑定连接）；浏览器请求路由拦截。
5. **展示边界**：用户 HTML 分享/站点强制下载或 CSP sandbox；设置页动态数据去 innerHTML；CSP `script-src 'self'`、`object-src 'none'`、`frame-ancestors 'none'`。

## P0/P1 映射
- P0-1：六条命令路径 editor 403（tests/77）+ 能力层入口 `security.js`。
- P0-2：配对短期独立令牌、根路径不再下发主令牌、XSS/CSP（tests/78）。
- P0-3：verifier command 关闭、eval autoApprove 上限、agent_respond 人类限定、code_test/package.json 提级（tests/79）。
- P0-4：PTC 从注册表移除、危险工具安全模式阻断（tests/80）。
- P1-1..9：safeFetch/浏览器拦截、分享站点隔离、项目 ACL 中间件、Office 宏禁用、会话锁、持久状态 .bak/读失败拒写、ffmpeg 整数校验、审批 ACL/动态理由、记忆/MCP 不可信标注（tests/81 与既有安全测试）。

## 残余风险（必须诚实）
- Windows 真机：Office COM 宏禁用（P1-4）、UIA/锁屏、杀软/OneDrive 文件锁未在 Linux 实测。
- 真实第三方服务/模型/连接器未做端到端验收；PTC 已禁用，未实现独立进程沙箱。
- 多进程/多实例部署没有跨进程会话锁；单进程内使用会话锁。
- 旧版 v0.8.0 EXE 壳未重签、未在源包中。
- v1.0.0-preview.3 仍是 Developer Preview，不是 1.0.0 生产版。
