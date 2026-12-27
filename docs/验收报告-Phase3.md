# 验收报告 · Phase 3（Block 1 剩余 + Block 3 宣称补齐 + 增强 v1）

日期：2026-12-19
状态：**Gate C 通过**（全量 61 项测试通过；少量低危项列明遗留）

## 完成内容

### 1. Block 1 剩余缺陷（P1/P2）
- 删除未接线的剪映死代码 `server/p0/jianying.js`（A13/C36）。
- PowerShell 路径单引号转义、openBrowser 改 spawn（A17/A18）。
- docx 生成器：Markdown 内联解析重写（snake_case 不再误斜体、嵌套粗斜体、真实外部超链接、表格 `\|` 转义、Word 真实编号列表）、HTML 未知标签递归保留（B10/B11/B23/B24）。
- 异构视频拼接回退（逐个归一化后重编码；B19）；pdfjs CMap/standard_fonts 配置（B20）；UTF-16BE 奇数长度兜底（B26）；图片箭头颜色/文字背景宽度/输出路径安全（B28-B30）。
- Office：按 Word/Excel/PowerPoint 分别探测；失败/超时清理本次新产生的孤儿进程（C6/C35）。
- 浏览器：PDF 浏览器僵死重建与关闭调用（C7/C34）；快照全量重打编号（C8）；弹窗不自动抢页（C9）；下载异常处理（C10）。
- Computer Use：DPI 统一、OCR 坐标按位图/窗口换算、滚轮方向、组合键、中文剪贴板输入、窗口置顶工具（C11-C14/C30/C38）；OCR 渲染临时目录清理（C15）。
- 其他：定时任务持久化+启动恢复、后台任务并发上限/取消/超时杀进程树（C17）；selfcheck/windows/media-ai cwd 修复（C19）；上传编辑另存重名唯一（C20）；超大文本预览/读取保护（C21）；图片工具 JSON schema 结构化（C39）；媒体协议校验（C40）；死导入清理（C41）；思考强度修复（C42）。

### 2. Block 3 已有能力增强（v1）
- **代码工程（B3-01）**：Git 工具 `git_init/status/diff/commit/log/checkout` + 批量替换前自动快照；`edit_file_text` 唯一匹配+行号候选+diff；TypeScript 项目类型检查（typescript API）与 PostCSS CSS 解析；`code_run`（结构化输出/超时杀进程树）；`code_project_replace` 行号+上下文预览与 include glob。tests 30 全过。
- **文档能力（B3-02）**：docx 结构化块编辑 `docx_blocks/docx_set_paragraph/docx_insert_paragraph/docx_table_set`（定点改 XML，保留媒体/样式）；真实编号/外部超链接/页眉页脚页码/表格转义；xlsx 公式；PDF 合并/拆分/重排/水印。tests 31 全过。
- **信息获取（B3-03）**：搜索 API（博查/Tavily/Serper/Brave，BYO Key、时间/站点过滤、失败回退抓取）；`web_fetch` Readability 正文（保留 Markdown 链接）→ 正文过短浏览器兜底 → PDF URL 文本提取；文件内容增量 FTS + `local_search` 工具。tests 32 全过。
- **媒体/图片（B3-04）**：B19/B28-B30 与 AI 媒体超时/SRT 等（tests 15）。
- **浏览器/Computer Use（B3-05）**：代码级修复，Windows 真机待验。
- **记忆/检索/定时/自检（B3-06）**：管理面板（记忆增删、扩展查看、MCP 导入、搜索配置、信任管理）、FTS 内容索引、定时任务持久化、后台任务治理、自检 cwd 修复。
- **交互与文档（B3-07）**：README/使用说明/i18n 与实现对齐，新增 v0.9.0 变更日志，删除 debug.log。

### 3. 13 项"宣称完成但未完成"补齐
| # | 处理 | 状态 |
|---|---|---|
| 1 急停 | Phase1 工具层+WS 急停 | ✅ |
| 2 插队 | priority 消息排到队首 + 前端「插队」按钮 | ✅ tests 33 |
| 3 插件系统 | MCP 客户端 + 本地 Skills/斜杠命令/hooks + 管理面板 + 文案改为 MCP/本地扩展（不做插件加载器/市场） | ✅ tests 20/21 |
| 4 CLI | `node cli.js health/chat/search/memory/config/stop`（根目录 wrapper + app/cli.js） | ✅ tests 33 |
| 5 长期记忆 | memory_write/search/list + 管理面板增删 | ✅ tests 20 |
| 6 密钥 | 访问令牌+敏感文件拦截+配置隔离+会话覆盖不落明文 Key | ✅ tests 10-12 |
| 7 权限面板 | 默认拒绝+真实矩阵+permissions.json 生效 | ✅ tests 12 |
| 8 思考强度 | OpenAI 兼容发送 reasoning_effort（不支持自动降级）；Anthropic 用默认并在 README 说明 | ✅/说明 |
| 9 窗口置顶 | window_topmost/untop 工具 | ✅ 代码/审批 |
| 10 PPT 预览 | 分派死分支修复（Office PDF/文本回退） | ✅ tests 14 |
| 11 .doc 读取 | 分派与 Office 回退修复 | 待 Windows |
| 12 xlsx 表头/冻结 | ExcelJS 真实加粗/冻结/列宽 | ✅ tests 15 |
| 13 真实测试 | Linux 测试副本 61 项通过（不再虚报 43/43） | ✅ |

## 测试
`cd /root/workspace/work-harness && bash scripts/test-linux.sh` → **61 tests / 61 pass / 0 fail**（约 2 分钟）。

## 说明与遗留
- 本轮未做的功能缺口（如实）：docx 内嵌图片；xlsx 图表；含图 docx 在线无损编辑（当前只读保护）；Anthropic extended thinking。
- Windows 真机未验证：EXE/Office COM/UIA/OCR/PrintWindow/Edge 真机（见 `docs/WINDOWS_验证清单.md`）。
- 少量低危 Block1 项未修（C22/C23/C27/C31/C32/C33，见执行进度台账 §7）。
