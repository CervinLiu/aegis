---
name: web-builder
description: 从需求生成静态网站/单页应用，本地预览与发布（/sites），不依赖云服务器
---
# 建站流程
1. 明确页面结构、内容、配色与是否单文件；用 `write_text_file` 在 workspace/site/ 生成 index.html、assets/ 等（纯静态，避免外部 CDN）。
2. 本地发布：`site_publish`（目录需含 index.html）→ 返回 `/sites/<name>/`；分享用 `site_publish` + 远程配对或只读分享（注意 `/sites` 无令牌保护，暴露前确认）。
3. 复杂应用可拆分为模块并 `code_test`/浏览器工具验证；不要在此环境假定有公网托管。
4. 交付前检查移动端视口、无死链、表单无真实支付/密钥；说明未接入后端/支付/域名。
