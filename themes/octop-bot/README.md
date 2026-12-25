# Octop Bot 主题

[Octop Bot](https://github.com/alison-xx/octop-bot) 是基于 Octop 的 AI 团队客户端。这个主题把它的 Web 客户端装到 Octop 上：每位专家都是一个有形象的 Bot，可以一对一私聊、看流式回复，用角色模板新建 Bot，也能让 Chief 拉几位 Bot 建群；模型、连接器、IM 渠道、技能、知识库、记忆和定时任务都在同一个设置中心里管理，支持深浅色和手机浏览。登录灵策智算账号后，还能用 Bot 市场、和好友一起群聊，并让 Bot 用云电脑。

![Octop Bot 主题预览](preview.png)

## 三种连接方式

登录页先展示 Octop Bot 的演示工作区，点 **登录** 后选择连接哪里：

| 入口 | 去向 | 能用什么 |
|------|------|----------|
| **灵策智算账号** | 跳转 bot.lynxce.cn 登录 | 云端 Bot、群聊、Bot 市场、云电脑，多端同步 |
| **本机账号** | 这台 Octop 的用户名和密码（含滑块验证） | 和这台 Octop 上的专家私聊、用专家团队建群 |
| **云端实例** | 输入自己部署的 Octop Bot 地址，跳转过去登录 | 该实例的全部功能 |

用本机账号登录后：

- 侧栏列出你在这台 Octop 上的专家，名为 Chief 的专家排在最前，和每位专家的私聊走 Octop 原有的对话接口。侧栏分组和置顶保存在浏览器里。
- 每位专家以 Octop Bot 的形象出现：Chief 是八爪鱼，其他 Bot 按角色名或 ID 分配形象，和 Octop Bot 服务器的规则一致。在 Bot 资料里可以换形象，选择保存在浏览器里。
- Bot 资料里的「即将运行」读取 Octop 的定时任务，可以直接开关或删除。
- 群聊就是 Octop 的专家团队。跟 Chief 说「帮我建一个电商群，拉上资料研究员和内容编辑」，Chief 会建好团队，对话里出现「已创建群聊」，侧栏「群聊」里马上能点开；也可以从 **+ → 新建群聊** 选成员来建。群聊资料里可以改名、增减成员或删除群聊。
- 管理员可以接入 Octop 主机上装好的编程 Agent：打开 **设置 → 工具 → 外部 Agent**，页面会自动检测 Claude Code、Codex、WorkBuddy / CodeBuddy、OpenCode、Kimi Code、Cursor CLI、Qwen Code 等，点 **一键接入** 后，每个 Agent 成为一个可以直接对话的 Bot。能接入哪些由 Octop 的版本决定。检测和接入时会短暂启动这些 Agent，确认它们能应答。对于 Octop 提供了询问模式的 Agent（如 Claude Code、Codex），新建的 Bot 默认使用该模式，确认卡片出现在对话里；权限可以在 Bot 资料里改。Agent 要先在主机上登录好自己的账号，Octop 也要先配置至少一个模型，Bot 才能启动。
- Bot 市场、和好友一起的群聊需要 Octop Bot 服务器。入口照常显示，点开会提示登录灵策智算账号；侧栏也有一张可以关掉的提示卡。好友、用量、语音通话、手机 App、API Token，以及 Bot 资料里的资料库、电脑、侧聊、团队记忆和照片库先不显示。
- 账号菜单里可以 **登录灵策智算** 或 **连接云端实例**。管理员还可以 **切回 Octop 默认界面**，效果和在主题页选用 Octop Default 一样。

## 构建

需要 Node.js 20+ 和 npm。仓库里只放源码；`npm run build` 把 `index.html` 写到 `dist/`，Octop 读取旁边的 `theme.json`。

```bash
cd themes/octop-bot
npm ci
npm run build
```

`npm run dev` 会把 `/api` 代理到 `http://127.0.0.1:8088`，可以用 `VITE_API_PORT` 换端口。`npm run typecheck` 做类型检查。

## 安装

需要 Octop 1.0.3b12 或更高版本。构建完成后，把主题根目录拷到 `~/.octop/themes/octop-bot/`：

```bash
mkdir -p ~/.octop/themes/octop-bot
cp theme.json preview.png ~/.octop/themes/octop-bot/
rm -rf ~/.octop/themes/octop-bot/dist
cp -R dist ~/.octop/themes/octop-bot/
```

打开 **应用设置 → 主题**，对 **Octop Bot** 点 **使用**，然后刷新页面。要切回默认界面，在主题页选用 **Octop Default**，或在 Octop Bot 的账号菜单里点 **切回 Octop 默认界面**。

## 源码来源

源码取自 [alison-xx/octop-bot](https://github.com/alison-xx/octop-bot) 的 `dashboard/`，提交 [`79d4d30`](https://github.com/alison-xx/octop-bot/commit/79d4d302a7c668f8572a2ae622343e4c30cb0901)，MIT 许可（见 `LICENSE`）。与上游相比，只去掉了测试和代码检查配置，`package.json` 改成主题清单，`vite.config.ts` 固定以主题模式构建并输出到 `dist/`，IM 渠道目录 `catalog.json` 从 `src/octop/` 拷进了主题源码。

## English

[Octop Bot](https://github.com/alison-xx/octop-bot) is an AI team client built on Octop. This theme installs its web client on your Octop server: every expert becomes a Bot with its own character, for one-to-one chat with streamed replies. New Bots start from role templates, and Chief can put several Bots in a group chat. Models, connectors, IM channels, skills, knowledge, memory, and scheduled tasks share one settings centre. It supports light and dark modes and phone-sized screens.

Admins can connect the coding agents installed on the Octop host under **Settings → Tools → External agents**: the page finds Claude Code, Codex, WorkBuddy / CodeBuddy, OpenCode, and others that your Octop version supports, and turns each one into a Bot. Finding and connecting them starts each agent briefly to check that it answers. Where Octop offers an asking mode, as for Claude Code and Codex, new Bots use it, and approvals appear in the chat. Sign in to each agent on the host first, and set up at least one model in Octop, or the Bots will not start.

Sign in with this server's own account, with a Lynxce cloud account (opens bot.lynxce.cn), or by entering the address of an Octop Bot instance you host. The Bot market, group chats with friends, and cloud computers need a cloud account or your own Octop Bot instance.

Build with Node.js 20+:

```bash
cd themes/octop-bot
npm ci
npm run build
```

Copy `theme.json`, `preview.png`, and `dist/` to `~/.octop/themes/octop-bot/` (Octop 1.0.3b12 or later). Then open **Application Settings → Themes**, choose **Use** on **Octop Bot**, and refresh the page. To go back, choose **Octop Default** there, or use the account menu in Octop Bot.

The source is the `dashboard/` directory of alison-xx/octop-bot at commit `79d4d30`, under the MIT license in `LICENSE`.
