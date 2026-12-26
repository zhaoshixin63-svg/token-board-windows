---
name: token-board
description: 双星协作、Antigravity 和 ChatGPT 双智能体调度与监控。在 Windows 版 ChatGPT 本地工作或 Codex 对话中查看当前会话上下文、剩余 Token、模型额度、首字延迟、速度、历史用量和费用。用户提到 Token 看板、上下文查看器、上下文余量或打开实时看板时使用。
---

用户明确要求打开项目模式并指定实际项目时，执行 node.exe "<插件目录>\board.cjs" open-project "<已明确的项目绝对目录>"，告知绑定目录。项目模式仅允许用户在看板点击另存最终回复并确认，向此目录新建一个 Markdown 文件。不要推测目录。
用户要求打开双星协作、调度双智能体或查看星盘时，按下述 open 步骤打开实时窗口，让用户在窗口明确确认任务和参与的服务，不自动转发对话或文件。仅使用 Gemini 和 Codex。不要在调度的子任务中再次启动插件。

在本技能目录向上两级找到 board.cjs。用 PowerShell 调用 node.exe 和该文件的完整路径，继承 CODEX_THREAD_ID。要求 Node 24 以上。如果 PATH 没有合适的 Node，用 $HOME\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe（或 node\node.exe）。
- 用户要打开、设置、导入、实时监控或查看完整交互看板时，执行 node.exe "<插件目录>\board.cjs" open。该命令启动本地独立面板后退出。面板窗口需要桌面启动权限。告知启动结果，不要声称看到了窗口。
- 需要在对话内查看看板时，若可用，先加载 visualize 技能，按其要求在当前会话可视化目录生成唯一新文件。执行 node.exe "<插件目录>\board.cjs" inline "<绝对路径>\token-board-<时间戳>.html"。生成的交互快照离线显示，按 visualize 规则返回内嵌引用。用户要求刷新时重新生成。快照会包含账号统计，用户只要求本地数据时改用 local。运行 inline 和 summary 会查询本机 Codex 和 Antigravity 的额度。不要修改或覆盖旧文件。
- 宿主不支持内嵌可视化或只需某项数值时，执行 node.exe "<插件目录>\board.cjs" summary。直接用简体中文在当前对话返回简洁看板，用表格分列各项和数值，突出剩余额度、时间和单位。account 为 CLI 当前登录账号的云端统计，local 为当前本地会话，禁止相加。用户仅需本地数据时改用 local。若没有匹配线程，说明原因，不要代入其他线程。null 为未提供。不要读取聊天正文或认证文件。
- 如用户要求面板内展示当前用量图，且宿主提供 visualize，使用其规则依据 summary 数据渲染会话内静态快照，标清时间。不得请求本地服务或嵌入认证数据。
- 额度池以接口原名展示，不把共享额度当作各模型独享。速度为整轮输出平均值，含工具耗时和推理。监控目标只影响看板。
