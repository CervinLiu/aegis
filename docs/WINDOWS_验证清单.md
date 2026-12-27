# Windows 真机验证清单（v0.9.0）

> 本版开发/测试在 Android 上的 Linux（Node 24）环境完成，自动化测试 67 项通过；以下 Windows 专属路径**尚未真机验证**，请在 Windows 上逐项核对。发现问题请记录命令行输出与 `app/data` 日志。

## 1. 启动与基础
- [ ] 解压便携包到 Windows，双击 `aegis.exe` 能打开 WebView2 窗口（EXE 壳沿用 v0.8.0）。
- [ ] 版本号：About 页面、`/api/health`、`/api/meta` 都显示 **0.9.0**（`app/package.json` 同步）。
- [ ] 设置页不再出现“插件/插件清单/示例插件”；`/api/plugins` 返回 404；`workspace/plugins` 不再作为功能目录创建。
- [ ] 首次启动生成 `app/data/auth-token`；页面加载后前端请求都带 `wh_session` Cookie，不出现 401。
- [ ] 直接访问 `http://127.0.0.1:31888/api/health`（无 token）返回 401；带 `X-WH-Token` 返回 200。
- [ ] `启动-网页版.bat` 可用；`cli.js` 在根目录运行 `runtime\node.exe cli.js health`（或 `node cli.js health`）正常。
- [ ] 设置页保存 API Key 后，配置接口返回 `apiKeyMasked` 而非明文；会话文件不含明文 Key。
- [ ] 在「记忆与扩展」面板：信任当前工作区、增删长期记忆、导入 MCP 配置、配置搜索 Key 均可用。
- [ ] 修改 `AGENTS.md`/hooks 后，工作区自动进入受限模式（提示受限）；重新信任后恢复。

## 2. 文档 / 表格 / PDF
- [ ] `create_docx` 生成含标题/列表/表格/外链/页眉页脚页码的 Word，Word 打开正常；列表是真实编号；链接可点击。
- [ ] 含图片/页眉的 docx 上传后预览为只读并提示；直接调用 `/api/files/save`（editKind=html）返回 409，原文件未变。
- [ ] `.doc` 文件预览/读取：安装 Microsoft Office 后走 COM 转 PDF/docx 成功；无 Office 时有清晰错误。（需 `isOfficeAvailable('word')` 为 true）
- [ ] `.xlsx`：新建表头加粗、冻结首行、列宽、公式（`=SUM(...)`）在 Excel 打开显示正确；编辑保存后样式保留。
- [ ] `.pptx`：长要点自动分页不截断；代码块保留；`.pptx` 预览支持（Office 装时转 PDF，否则文本回退）。
- [ ] `pdf_ops`：合并/拆分/重排/水印产物可打开；中文水印按提示（当前仅 ASCII）。
- [ ] Office COM 转换超时后，任务管理器不残留新启动的 WINWORD/EXCEL/POWERPNT；仅装 Excel 的机器不再被误判为完全不可用。

## 3. 代码工程
- [ ] `code_run` 运行 JS/Python，stdout/stderr/exitCode 正确；死循环/无限等待超时后进程树被杀（任务管理器无残留 node/python 子进程）。
- [ ] `code_project_check` 对 TS 项目类型错误能报出文件/行号；CSS 大括号在字符串内不误报。
- [ ] `git_*` 工具与 `worktree_*` 在装有 Git for Windows 的机器可用（路径含中文/空格正常）。
- [ ] `repo_map` 扫描大型项目性能可接受，忽略 node_modules/.git，缓存生效。

## 4. 浏览器 / Computer Use / 媒体
- [ ] Edge/Chrome 存在时 `create_pdf`、浏览器自动化可用；关闭后重启/崩溃后重建浏览器实例正常。
- [ ] 浏览器面板：截屏投屏、鼠标左右键/滚轮/拖拽、键盘可打印字符与中文输入正常；点链接新开标签不抢当前页；`browser_download` 可下载。
- [ ] 急停按钮触发后，所有 browser_*/window_*/computer_* 工具与面板输入被阻止；解除后可恢复。
- [ ] Computer Use：窗口枚举/聚焦/置顶（window_topmost/untop）、PrintWindow 截图、UIA 控件树、OCR 坐标（缩放/DPI 下位置正确）、中文粘贴输入、滚轮方向正确。
- [ ] 窗口黑名单命中银行/支付/密码类窗口时阻断操作（默认关键词，可在面板修改）。
- [ ] 媒体：无音轨视频变速成功；不同分辨率/有无音轨视频拼接成功；大视频倒放被护栏拒绝；AI 媒体 API 配好后生图/生视频/语音合成/转写 SRT 正常（超时可取消）。

## 5. 安全与其他
- [ ] `web_fetch` 访问 `http://127.0.0.1:31888/api/files/raw?path=config.json` 类地址被拒（SSRF）；访问普通网页返回 Markdown 并保留链接。
- [ ] 上传含 `<script>` 的 HTML 后通过 `/api/files/raw` 访问，按纯文本/附件下载且不执行脚本；SVG 带 CSP 沙箱。
- [ ] 审批：默认关闭 autoApprove，写文件/删除/浏览器点击需审批；取消或跨会话批准被拒；勾选自动批准后低风险 L1 自动。
- [ ] 长任务超时/取消可点击「继续任务」续跑；排队消息可点「插队」排到队首。
- [ ] 定时任务创建后重启程序仍存在并按时触发；后台任务并发超过 4 个被拒。
- [ ] 思考强度：OpenAI 兼容模型选择高/中/低会发送 `reasoning_effort`；模型不支持时自动去掉重试成功。
- [ ] MCP：通过面板导入一个真实本地 stdio MCP server 可列出工具并在审批后调用（HTTP 传输同样测试一次）。
- [ ] `.docx` 含图在线编辑保持只读；`pdf_ops` 水印/合并可打开；导出/导入会话 JSON 成功。


## 6. v0.9.1 新增验证项
- [ ] 版本：About / `/api/health` / `/api/meta` / package.json 均显示 **0.9.20**。
- [ ] 设置页「记忆与扩展」→「调度计划」可列出/新建（cron/everyMin/manual）/运行/暂停/恢复/删除计划；`/api/scheduler/status` 返回任务类型与触发器。
- [ ] `node cli.js sched list/status/runs` 可用；通过 CLI 创建 cron 或 manual 计划并运行成功。
- [ ] 创建 `interval`（每 1 分钟）`agent_prompt` 计划并等待自动触发；重启程序后计划与运行历史保留；旧 `schedules.json`（prompt/everyMin）可自动迁移。
- [ ] 创建事件计划（event+filter）并用 `scheduler_event_emit` 或 `/api/scheduler/emit` 触发；工作流 DAG（dependsOn + `${steps.a.output}`）与失败跳过/重试/超时行为正确。
- [ ] 在 `<WH workspace>/scheduler-extensions/` 放入示例 .mjs，未信任工作区时不加载；信任后 reload-extensions 出现新任务/触发器并可运行；错误模块不影响其他模块。
- [ ] 安全：未设置 allowUnsafe 时 shell/L3 任务被拒；tool_call L2/L3 需 allowRisk；事件/手动运行不会绕过风险门槛。
- [ ] docx：Markdown `![图](workspace/图片.png)` 与 HTML `<img>` 可嵌入 Word（图片在 word/media，Word 打开正常）；缺失图片显示占位；远程图片/越界路径不能读取。
- [ ] xlsx：`create_xlsx` 带 `charts`（column/bar/line/area/pie/doughnut）在 Excel 打开显示正确；`xlsx_add_chart` 可向已有 xlsx 追加图表且不破坏原表。
- [ ] PDF：中文水印与 `tile:true` 平铺水印可显示中文（依赖系统 CJK 字体；若缺字体请确认提示）；ASCII 水印仍为矢量文字。
- [ ] Anthropic 真实 API：思考强度低/中/高分别发送 budget 1024/4096/8192；工具调用循环中签名 thinking 块原样回传；不支持 thinking 的模型自动降级成功。
- [ ] Windows：`waitForWindowWin` 单 PowerShell 进程轮询；`listVisibleWindows` 能枚举多窗口/UWP（EnumWindows+Cloaked 过滤）；窗口操作/OCR/浏览器人工操作写入 `workspace/logs/computer-actions.jsonl` 且文本已脱敏；GPU/DPI 正常。
- [ ] 浏览器并发：同时触发两个 browser 工具时按序执行不互相踩踏；ffmpeg 超时/失败后无半截输出残留。


## 7. v0.9.2 新增验证项（Manus 2.0 审计）
- [ ] `node cli.js doctor` 在 Windows 真机报告：canvas/ffmpeg/ffprobe/浏览器可用；OCR/Office 按本机安装显示 available/missing；PowerShell/UIA 可用；模型/搜索配置状态正确；缺失依赖给出可操作建议。
- [ ] 独立 verifier：`POST /api/conversations/<id>/verifier` 声明 {type:"file_exists"/"docx_openable"/"command"...} → 轮末自动验证；故意让模型只声称完成不写文件 → 回复出现“独立验证未通过”；写对文件 → passed。
- [ ] policy gates：`permissions.json.gates` 设 `network:"deny"` 后模型 web_fetch 直接回填策略门禁拒绝（不弹审批）；`browser:"ask"` 时切换为强制审批；`/api/permissions` 返回 gates。
- [ ] 人工接管：浏览器面板键鼠/导航操作后 20 秒内 browser_* 工具被拒绝；`POST /api/takeover {action:"acquire",kind:"desktop"}` 后 computer_* 输入被拒；release 后恢复。
- [ ] durable 调度：创建 20 步工作流，在步骤中触发 simulated crash（或真实 kill 服务进程）→ 重启后自动生成 resume 运行；日志/任务文件 `tasks/<taskId>.json` 中已完成步骤 attempts 不增加、产物被复用；中断时运行的不可逆步骤转 needs_review 不重放。
- [ ] 模型合同：`node cli.js contract` recorded 12 项通过；`node cli.js contract --live` 用真实 Key 时明确标记 live 结果；无 Key 时显示 skipped。
- [ ] MCP：真实 MCP server 分页工具全量注册；tools/list_changed 后新工具可用；annotations 读/破坏性分层正确；Bearer/Basic 认证可用；取消能中断慢工具；denyTools 工具不注册。
- [ ] 记忆治理：memory_write 带 confidence/scope/expiresAt/provenance；过期记忆不注入上下文；`/api/memory/export` 导出、`/api/memory/import` 导入幂等；memory_delete 生效。
- [ ] 调度治理：重复 webhook（同 dedupeField）只触发一次；失败运行进入 dead-letters 并可 retry 成功；cron 带 `tz:"Asia/Shanghai"` 按本地 9 点触发。
- [ ] usage 口径：`/api/health`/对话 usage_update 中 `usageSource` 正确（provider/estimated），stats/global 含 usageNote。
