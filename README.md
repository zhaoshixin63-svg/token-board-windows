# Token Board 2.0 · 双星协作

Windows 版 ChatGPT 本地 Codex 插件。保留原来的会话、模型、速度、历史、费用五个页面和对话内快照。新增 Antigravity（仅 Gemini）与 ChatGPT/Codex（仅 GPT）的协作台。没有第三个智能体。

- 在 ChatGPT 桌面版的本地 Codex 对话发送「打开双星协作看板」，或双击 open.cmd。完整面板为独立 Edge 应用窗口。
- 在新建任务中选择 Gemini 规划、Codex 执行，或反向分工。支持让 Gemini 再复核一次，也可以仅用其中一端。默认根据可用余量选择双端或单端。确认派单后才发送任务，使用相应账号额度。
- 协作以文本和代码回复为交付物。没有自动改工程、执行代码或语义验收。用户可以填入验收关键词。需要另存回复时，在对话中说「为 D:\\项目目录 打开双星协作项目模式」。插件只支持在绑定目录中另存新 Markdown，不覆盖已有文件。
- 前置条件包括 Windows、Node.js 24+、Codex CLI、Edge 和已登录的 Antigravity CLI。 [Google 官方安装说明](https://antigravity.google/docs/getting-started/?app=antigravity&tab=cli)。本包未包含第三方可执行文件。双击 install.cmd 完成首次安装。同名市场已注册在其他位置时请先备份旧版本，沿用原安装源升级。
- [详细说明与使用边界](./使用说明.md) · [参考项目与许可](./THIRD_PARTY_NOTICES.md)
- 运行离线测试请执行  `node --test tests/*.test.cjs`。

## 原有看板功能

**上下文查看器与 Token 看板** 是为 Windows 版 ChatGPT 桌面端本地 Codex 会话制作的简体中文插件。可以在对话里查看交互快照，也可以在单独的实时窗口中跟踪上下文、额度和生成速度。

这是独立开发的社区项目，与 OpenAI 无隶属关系。

## 快速开始

需要 Windows、支持本地插件的 ChatGPT 桌面客户端、Codex CLI、Node.js 24 或更高版本和 Microsoft Edge。程序优先使用客户端随附的 Node.js，无需安装 npm 依赖。

1. 在 GitHub 选择 **Code → Download ZIP**，完整解压到固定目录，保留隐藏目录。也可以直接克隆仓库。
2. 双击 `install.cmd`。确认出现 `installed, enabled` 后，重新打开 ChatGPT 桌面客户端。
3. 在新的本地 Codex 对话中输入 **查看 Token 看板**。若要打开完整面板，输入 **打开实时 Token 看板**。

单独启动可用 `open.cmd`。卸载请运行 `uninstall.cmd`。更多操作见 [使用说明](./使用说明.md)。

## 可以看到什么

| 页面 | 内容 |
| --- | --- |
| 会话概览 | 最近一次请求的 Token、预算、预计剩余空间、累计处理量 |
| 模型与上下文 | 各模型独立的监控目标、额度池关联、低额度提醒 |
| 生成速度 | 首 Token 延迟、整轮平均输出速度、耗时、同模型历史比较 |
| 用量历史 | 本机按日统计、活动热力图、账号汇总、其他设备导入 |
| 费用参考 | 按模型和缓存用量估算 API 费用，支持手填订阅月费 |

## 数据范围和隐私

- 上下文按最近一次请求估算。监控目标只影响提醒，不改变模型的实际请求预算。圆环位于插件窗口内。
- 通过本地 Codex CLI 查询当前登录账号的额度和用量，结果取决于接口实际返回的字段。账号统计没有设备归属，跨设备逐条记录需要在其他电脑导出后导入。
- 面板在本机回环地址运行。程序从本地桌面日志提取统计，不保存聊天正文。配置、历史统计缓存和导入记录存放在 `%LOCALAPPDATA%\TokenBoard\data`。
- 分享问题报告前请移除个人信息。请勿提交真实会话日志、用量导出、账号快照或认证文件。
- API 费用仅供参考，无法据此确定实际订阅账单。客户端或日志格式变动可能影响部分功能。

## 开发与测试

插件入口在 [plugins/token-board](./plugins/token-board)，本地市场配置在 [.agents/plugins/marketplace.json](./.agents/plugins/marketplace.json)。

在仓库根目录运行以下离线测试。测试使用模拟记录，不需要登录账号。

```sh
node --test tests/token-board.test.cjs
```
