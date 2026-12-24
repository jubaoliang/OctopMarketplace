# 运行健康（Runtime Health）

当前版本 0.2.2。在 Octop 侧边栏「应用」中查看官方「Token 消耗统计」页没有的运行侧统计：工具可靠性、回合结局、耗时与工具行为。插件只读 Octop 的轨迹接口，不写数据库、不落统计文件，也不接触提示词正文。

## 页面展示什么

- 回合结局：成功 / 失败 / 中止 / 触顶 / 未结束的计数与百分比、失败原因分布（中英文名称，供应商错误附 `provider_status`）、重试过的回合数与可恢复回合数、异常回合列表（带日期筛选）。
- 耗时（两行）：第一行「回合耗时分布」直方图 + 「耗时构成」模型 / 工具 / 未归类堆叠条；第二行「最慢回合」前 5（带日期筛选）+ 「按模型的响应耗时」分位表。
- 工具：工具调用榜（调用、失败、失败率、P50、P90、最长、未完成、占比数字与条）、最近工具调用（日期与工具下拉、全部 / 失败 / 慢过滤芯片、失败原因分类条、时间 `MM-DD HH:MM:SS`、失败分类标签与错误首行）。
- 行为：工具链转移（A → B 的次数与占比）、连续调用（连续段数、最长段长度、连续调用占比）、重复调用（总数与前三组）——带日期筛选；24 小时活跃时段与最活跃时段；按专家的回合与工具表。
- 页头有「Token 账本见官方 Token 统计」入口，跳到官方 `/token-usage` 页面。
- 页面上只放数据，不写解释性小字；口径与边界都在本 README。

Token 总量、模型调用次数、模型分布、按专家 / 来源的 Token 趋势、缓存命中、上下文健康分、会话排行与请求账本仍以官方「Token 消耗统计」页为准，本插件不展示也不复述。

## 筛选与卡片内滚动

- 最慢回合、异常回合、最近工具调用、工具链与重复调用四张卡片各有独立的日期下拉（全部 / 样本中出现的每一天，服务端时区，`MM-DD`，按天倒序）。筛选只影响该卡片：最慢回合在该日回合里重新取前 5，异常回合只列该日，工具链与重复调用只统计该日的工具调用（转移、连续段、重复组都按该日重算），最近工具调用只列该日；某天没有匹配行时显示该卡片的空态。
- 最近工具调用另有工具下拉（全部 / 各工具，按调用次数倒序），与点击工具调用榜行双向同步。
- KPI、工具调用榜、按专家、模型耗时、活跃时段始终统计整个时间窗，不随卡片筛选变化。
- 异常回合列表、最慢回合列表、最近工具调用列表、工具调用榜、按专家表、工具链与重复调用列表限高并在卡片内滚动（桌面约 400px，移动端 320px，`overscroll-behavior:contain`），卡片标题不随内容滚动；桌面端表头在滚动容器内吸顶，移动端堆叠卡片同样限高滚动。

## 数据来源与口径

- 时间窗与起点：`/usage/overview`（管理员为 `/admin/usage/overview`），只用返回的 `range_start` 作为窗口起点（必须是正有限数，否则按加载失败处理）与 `timezone` 作为服务端时区。
- 专家列表：`/agents?scope=all`（管理员）或 `/agents`；`config.enable_trajectory === false` 的专家不纳入统计，页面上单独提示。
- 会话：每个专家 `/agents/{aid}/threads?limit=100`，保留窗口内活跃或创建的会话，跨专家合并后取最近 30 个。
- 轨迹：每个会话 `/agents/{aid}/threads/{tid}/trajectory?limit=200&kinds=tool,turn,assistant`，按 `before_seq` 向过去翻页，每会话最多 3 页（600 条）。
- 切换时间窗或刷新时整页进入加载态，不显示旧窗口数字；任何一次加载失败都进入整页错误态、清掉旧数据，并提供重试。
- 部分读取失败会分专家 / 会话分别标注并给出标题；超过 12 条时显示剩余数量；达到每会话 3 页上限或服务端未返回下一页游标都会记入「未完整读取」。
- 所有统计只覆盖上述样本，且只统计窗口起点之后的事件。

## 口径与已知宿主行为

- 同一回合会有多行（开场 `running`、重试、HITL 暂停、终局），按回合键合并并取最后一行的状态；`done` / `failed` / `aborted` / `limit_reached` 为终局，其余算「未结束」，不计入成功率分母。
- 回合耗时取 `ended_at - started_at`，缺失、为负或超过 24 小时的不计。
- 回合的起止时间取该回合所有事件（回合行、助手行、工具行）的 `ts` 范围，合成回合也一样。
- 工具行的 `is_error` 恒为 false，失败只能按返回内容启发式识别，不是逐请求错误率；失败原因按关键词归入安全拦截、超时、连接、工具不可用、参数错误、超出限制、路径或文件、其他八类。
- 流式续帧投影出的数字 `call_id` + `tool` 假行会合并进同回合的真实调用，不单独计数，其耗时也不采用；没有真实调用可合并的假工具行直接丢弃。
- 纯工具调用的助手行不带耗时，模型耗时分位只统计带 `llm_duration_ms` 的助手行，样本偏向有正文的调用；这是整次模型调用的耗时，不是首 token 延迟（TTFT），宿主未采集 TTFT。
- 连续工具段是同一回合内相邻两次助手回复之间的工具调用；回合边界（终局回合行或新回合开始）结束当前段，没有打开回合的孤立事件不归属任何段。轨迹无法区分同一轮响应内的并发调用与连续多轮只含工具调用的响应，因此不统计「并行」，只给出连续段数、最长段长度与连续调用占比（属于长度 ≥ 2 的段的调用数 / 工具调用总数）。
- 日期按事件（回合与工具调用）的 `ts` 在服务端时区下取天；「慢」标签与「慢」过滤使用的 P90 始终按整个样本计算，不随日期筛选变化。
- 宿主每会话只保留最近 50 个用户事件，因此样本是「近期窗口」，不是全量历史。
- HITL 暂停或进程重启的回合没有终局行，归为「未结束」。
- 共享专家对非属主脱敏；`payload` 字段类型漂移（对象变字符串）按容错解析处理。
- 「未归类」耗时 = `max(0, 回合耗时 - 模型 - 工具)`，包含未记录耗时的模型调用、上下文装配与排队等。
- 管理员读取全实例会话并按专家属主采样轨迹；普通用户只能读取自己可见的会话。插件不保存任何副本。

## 安装

在 Octop 控制台「插件与主题」页上传 ZIP 安装「运行健康」并启用，然后在侧边栏「应用」里打开。命令行支持安装目录（当前 CLI 不接受本地 ZIP 路径）：

```bash
octop plugin install ./runtime-health
```

卸载在控制台「插件与主题」中操作。由于插件不写文件，卸载不会留下统计副本。

## 构建与测试

市场包自带已构建的 `ui/index.js`。修改前端源码后，在 Octop 仓库的 `dashboard/` 依赖已安装时重新构建：

```bash
OCTOP_DASHBOARD_DIR=/path/to/Octop/dashboard node ui/build.mjs
node --check ui/index.js
node --test ui/src/trajectory.test.mjs ui/src/analytics.test.mjs
```

构建脚本把 React 18.3.1 与 scheduler 0.23.2 一起打进单个 ESM 文件，避免依赖宿主尚未注入的 `window.__OCTOP_REACT__`；许可证见 `THIRD_PARTY_LICENSES.txt`。

## English summary

Runtime Health 0.2.2 is a frontend-only Octop app that shows only the runtime statistics the official Token usage page does not have: tool reliability (failures, failure-category counts and labels, P50/P90/max latency, incomplete calls), turn outcomes (success, failed, aborted, limit reached, unfinished) with mapped failure reasons, turn and model response latency distributions, latency composition (model / tool / unattributed), tool chains, consecutive tool runs, repeat calls, active hours and per-expert tool usage. It reads Octop's existing trajectory API through the host proxy, so authentication, per-user scope and shared-expert visibility stay with Octop.

Four cards (slowest turns, abnormal turns, recent tool calls, tool chains and repeats) each have an independent day filter (all / every day present in the sample, server timezone, `MM-DD`, newest first); filtering only affects that card, while KPIs, the tool leaderboard, by-expert, model latency and active hours always cover the whole window. Recent tool calls also have a tool filter that is two-way synced with clicking a tool leaderboard row. Long lists and tables scroll inside their cards (about 400px on desktop, 320px on mobile) with sticky table headers, so the page does not grow with the number of rows. The page itself carries data only; the caveats live here in the README.

The sample is the 30 most recent visible conversations, at most 3 pages (600 events) each, and only events at or after the window start. The host keeps just the 50 most recent user events per conversation, so the sample is a recent window rather than the full history. Tool rows always carry `is_error = false`, so failures are detected heuristically from returned content and classified into eight reason buckets. A consecutive run is the set of tool calls between two assistant replies inside one turn; turn boundaries end the run and orphan events belong to no run. The trajectory cannot tell parallel calls within one response from consecutive tool-only responses, so no parallelism is claimed — the page reports the number of runs of length 2 or more, the longest run and the share of calls in such runs. Tool-call-only assistant rows carry no duration, so model latency samples skew to calls that produced text; that duration is the whole model call, not time-to-first-token. Turns paused for HITL approval or interrupted by a restart have no terminal row and count as unfinished. Switching windows or refreshing enters a full-page loading state; any load failure shows a full-page error with retry and clears stale data. No prompts, tool result bodies or statistics are stored by the plugin.
