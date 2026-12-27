---
name: research
description: 多来源检索与交叉核对，输出带引用链接、区分事实与推测的研究报告
---
# 研究流程
1. 拆分问题；用 `web_search` 找来源，`web_fetch` 阅读正文；本地资料用 `local_search`/`knowledge_search`/`session_search`。
2. 优先官方文档/一手仓库；记录标题、URL、访问日期；冲突观点分别列出。
3. 需要大量并行调研时用 `workflow` 或 `subagent_spawn`（只读 research 角色），最后自己核对关键事实。
4. 报告中每条断言尽量给出引用；未查到的明确说“未查到”，不要把猜测写成事实。
5. 产出可保存为 Markdown/Word；用 `create_docx` 或 `write_text_file`。
