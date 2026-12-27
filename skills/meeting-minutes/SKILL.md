---
name: meeting-minutes
description: 将会议录音/转写整理为结构化纪要（议题、结论、待办、负责人、截止时间）
---
# 会议纪要流程
1. 音频/视频先 `media_probe`，用 `media_understand`（kind=audio/video）转写，必要时切分长文件。
2. 抽取：会议主题、时间、参与人、议题、关键讨论、结论、行动项（谁/做什么/何时）、待确认问题。
3. 输出为 Markdown → `create_docx`；行动项可写入 `todo_write`/团队任务板。
4. 不编造未出现的发言；区分“明确决定”与“待确认”；敏感信息最小化。
