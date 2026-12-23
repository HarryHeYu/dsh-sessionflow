# dsh-sessionflow

[![cold-start](https://github.com/HarryHeYu/dsh-sessionflow/actions/workflows/cold-start.yml/badge.svg)](https://github.com/HarryHeYu/dsh-sessionflow/actions/workflows/cold-start.yml)
[![release](https://img.shields.io/github/v/release/HarryHeYu/dsh-sessionflow)](https://github.com/HarryHeYu/dsh-sessionflow/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-green)](https://github.com/HarryHeYu/dsh-sessionflow/blob/main/LICENSE)

**在 DeepSeek Harness 里，跨 AI 编码 Agent 继续你的工作。**

用 [sessionFlow](https://github.com/HarryHeYu/sessionFlow) 检索历史、恢复上下文，并继续你在
Codex、Claude Code 等受支持 Agent 中做过的工作。

**这是 sessionFlow 的 DSH 集成**，不是独立的 session 管理项目。Core 负责本地索引与接续引擎；
本插件只把它们暴露成 DSH 里的工具。

|  |  |
|---|---|
| **是什么** | 一个薄的 DSH 插件，把 sessionFlow 的接续层以七个 `sessionflow_*` tool 暴露出来。 |
| **为什么用** | 在 Codex / Claude Code / Grok / ZCode 里开始的工作不必停在 Agent 边界——可以在 DSH 里接着做，目标、文件、命令和未完成事项都还在。 |
| **安装** | `dsh plugin --profile web add github:HarryHeYu/dsh-sessionflow#v1.5.0` —— [详见](#安装)。需要可用的模型 provider **以及** sessionFlow core。 |
| **试用** | 直接用自然语言说：*"继续我之前在 Claude Code 里对这个仓库做的工作。"* 完整流程见 [5 分钟上手指南](https://github.com/HarryHeYu/sessionFlow/blob/main/docs/QUICKSTART.md)；可复现的[接续证明 demo](https://github.com/HarryHeYu/sessionFlow/blob/main/examples/continuity-proof/README.md) 也在 Core 仓库。 |
| **当前版本** | [v1.5.0](https://github.com/HarryHeYu/dsh-sessionflow/releases/tag/v1.5.0) · DSH 0.1.5-rc.3 / 0.2.0-rc.2 / 0.2.1-alpha.4 / 0.2.1-rc.5 / 0.2.2-alpha.2（工具调用已跑通）· Node ≥ 22.19 · bridge schema 1 |
| **已知限制** | 由 Agent 发起的 native resume **尚未**验证 —— 见 [验证状态](#验证状态) |

> **已发布：** Plugin 1.5.0 与 Core `v1.9.0` 配套；普通调用仍兼容 Core `v1.8.1` / `v1.8.0` / `v1.7.0` / `v1.6.4` / `v1.6.3` / `v1.6.2` / `v1.6.1` / `v1.6.0`。可选参数 `delta` 与 `thread_id` 需要 Core `v1.9.0`，旧 Core 会以缺失 capability 明确拒绝。下面的安装命令固定到已发布的 `v1.5.0` Tag 与当前 Core `v1.9.0` 版本。

不是"又一个 session 管理器"，而是把 sessionFlow 的接续层以七个 tool 的形式提供给 DSH。

```
用户：  继续我之前在 Claude Code 里对这个仓库做的工作。

DSH：  → sessionflow_current_work
       → sessionflow_continue

       [接着之前的目标、文件、命令和未完成的任务继续]
```

```
Claude Code ─┐
Codex ───────┤
Grok ────────┤
ZCode ───────┼─ sessionFlow ─ DSH
DSH ─────────┤
Cursor ──────┤
Kiro ────────┘
```

---

## 这是什么

一个薄的 DSH 插件，把 [sessionFlow](https://github.com/HarryHeYu/sessionFlow)
（Voyager）暴露为七个 tool。sessionFlow 会索引你机器上所有编码 Agent 的会话历史；
本插件让 DSH Agent 能用上这段历史——找到过去的工作、看清当前项目做到哪了、并接着做。

**核心始终是唯一事实来源。** 会话解析、索引、搜索、WorkThread、排序、合并、上下文编译
全部不在这里发生：每次调用都通过核心稳定的 JSON 接口转发给已有的 Voyager core。

## 前置要求

- [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（`dsh`）
  —— 实测版本 **0.1.5-rc.3**，且**模型 provider 必须可用**。全新的 `headless`
  profile 既没有 LLM adapter 也没有凭证，DSH 会直接停下并报
  `MISSING_CREDENTIAL: … no API key for provider route`。那属于**宿主的配置**，
  不是本插件的问题：**本插件不提供模型访问能力**，也无法绕过一个缺失的 provider。
  请先把 provider 配好，再装这里的东西。
- [sessionFlow / Voyager](https://github.com/HarryHeYu/sessionFlow) ——
  **一个独立的外部依赖**，从**它的 GitHub tag** 安装并建好索引。本插件是薄适配层，
  自带零 Python 核心。它**没有发布到 PyPI**：PyPI 上的 `voyager` 是一个毫不相干的
  最近邻搜索库，裸跑 `pip install voyager` 会装错项目。
- Node.js **22.19+**

也就是说这里有**两个彼此独立**的依赖：DSH 需要模型 provider 才能运行，本插件需要
sessionFlow core 才能回答任何问题。本插件不会引入第三个。

## 安装

两部分走**不同的渠道**，没有一条命令能同时装好；而且其中一件是**故意**不上包管理器的：

| | 来自哪里 | 安装 |
|---|---|---|
| **核心** — sessionFlow | **GitHub tag**；不在 PyPI | `pipx install "sessionflow[all] @ git+…@v1.9.0"` |
| **插件** — 本仓库 | **DSH 的插件机制**；不在 npm | `dsh plugin --profile web add github:HarryHeYu/dsh-sessionflow#v1.5.0` |

先装核心：没有它，七个工具照样注册，但每次调用都会失败并指名缺的那个二进制。

两个常见误解：

- **`pip install voyager` 装的是别的项目。** 那个 PyPI 名字属于一个毫不相干的
  最近邻搜索库；核心尚未发布到 PyPI，所以下面这条 `@ git+…` 是唯一正确的形式。
  推荐用 `pipx`，它把 CLI 装在独立环境里；而 tag 安装才是可复现的。
- **插件不是 npm 包。** `dsh plugin add dsh-sessionflow` 找不到任何东西，要用
  `github:` 形式，并**锁定到发布 tag** —— 裸 `github:HarryHeYu/dsh-sessionflow`
  解析到 `main` HEAD，即使它的 `package.json` 还写着旧版本号，也可能含有未发布的改动。

```sh
# 1. 核心（pin 到本插件版本实测过的发布 tag）
pipx install "sessionflow[all] @ git+https://github.com/HarryHeYu/sessionFlow.git@v1.9.0"
voyager --version     # 应当输出 1.9.0
voyager scan
voyager doctor        # 确认核心能跑，并报告 bridge schema 1

# 2. 本插件，锁定到发布 tag
dsh plugin --profile web add github:HarryHeYu/dsh-sessionflow#v1.5.0
dsh --profile web
```

`#v1.5.0` 后缀很重要：DSH 把 specifier 原样交给 pnpm，而 pnpm 把裸
`github:owner/repo` 解析到仓库的**默认分支 HEAD**（`main`），不是最新 tag 或
Release。用 pnpm 11.22.0 实测：裸 `github:` 跟随 `main`，`#<tag>` 解析到该 tag
 peeled 后的 commit，`#<sha>` 解析到指定 commit。从 lockfile 重装可复现解析出的
commit；重新裸 `add` 则会漂到 `main` 的当前状态。

要故意安装未发布的 `main`（仅开发用），请显式说明：

```sh
dsh plugin --profile web add github:HarryHeYu/dsh-sessionflow#main
```

没有 `pipx`？`python -m pip install "sessionflow[all] @ git+https://github.com/HarryHeYu/sessionFlow.git@v1.9.0"`
也可以。用 `python -m pip` 是有意的：Windows 上 `pip` 常常不在 `PATH` 里，而 `python` 在。

pnpm 默认**不允许** git 来源的包执行构建脚本，所以第一次 `add` 会停下并打印
它需要的那个 key。把该 key 写进 profile 的 `pnpm-workspace.yaml`，再跑一次同样的
`add`：

```yaml
# <profile>/pnpm-workspace.yaml —— key 由失败的那次 add 打印出来
allowBuilds:
  dsh-sessionflow@git+https://github.com/HarryHeYu/dsh-sessionflow.git#<sha>: true
```

这一步**不能跳过**：插件是 TypeScript 写的，`prepare` 负责在安装时编译出 `lib/`。

### 从本地目录安装

要改插件本身？用 `file:` 前缀：

```sh
git clone https://github.com/HarryHeYu/dsh-sessionflow
cd dsh-sessionflow && npm install && npm run build
dsh plugin --profile web add file:$PWD
```

**用 `file:`，不要用裸路径。** 裸路径会变成 pnpm 的 `link:` 依赖，而 DSH 配的
`nodeLinker: hoisted` 不会为它创建 symlink —— 安装看起来成功了，但 profile
**读不到** `dsh.bundle`，插件不会加载。`file:` 走的是拷贝，能正常工作。

### 确认已加载

```sh
dsh --profile web --dump-config | grep dsh-sessionflow
```

应当看到 `- id: dsh-sessionflow`。若 core 缺失，工具仍会注册，但每次调用都会
以明确的错误指出它尝试运行的 `voyager` 可执行文件 —— 见「疑难排查」。

## 工具

| Tool | 回答什么 |
|---|---|
| `sessionflow_search` | "找一下我修 parser 的那个会话。" |
| `sessionflow_recent` | "我这周都干了什么？" |
| `sessionflow_session` | "那个会话是关于什么的？" |
| `sessionflow_current_work` | "**这个**项目我做到哪了？" |
| `sessionflow_continue` | "接着做。" |
| `sessionflow_merge` | "把这些会话合起来，我接着做。" |
| `sessionflow_evidence_verify` | "这条 Evidence Reference（seq N · #digest）指向的事件，还是当初记录的那条吗？" |


七个 tool 统一用 `sessionflow_*` 前缀，不存在第二套 `voyager_*` 名称。
每个 tool 返回结构化数据 + 适合模型消费的渲染。

当 Core 提供时，`sessionflow_current_work` 还会原样透传加性 `checkpoint_summary` 与 `plan` 字段，`sessionflow_continue` 透传 `plan`。这些是 Core 的只读 canonical 投影，插件不会重新计算；Bridge schema 仍是 `1`，tool 数量仍是七个，additive 字段不触发 Plugin 版本 bump。

R35 在现有 tool 上新增两个可选、带能力门禁的参数（不新增 tool、不新增必填参数、Bridge schema 仍为 `1`）：

- `sessionflow_continue` 与 `sessionflow_current_work` 接受 `delta: true`，向 Core 请求基于 checkpoint 的增量上下文。插件只在显式请求、且 Core 在 `integration-info` 中声明 `continue_context.delta` / `current_work.delta` 能力时才转发 `delta: true`；旧 Core 会收到清晰的 `INCOMPATIBLE` 错误，而不是 Python 关键字错误。请求/实际上下文模式与回退原因仍由 Core 的 `plan` 负责——无法使用 frontier 时返回 full 并给出原因，不会静默声称 delta 生效。
- `sessionflow_search` 接受 `thread_id`，只搜索该 WorkThread 关联的会话（能力 `search.thread_id`）。未知线程匹配为空；它是过滤器，不是选择器。

未传 `delta` / `thread_id` 时，发给 Core 的请求参数与之前逐字节一致。

当仓库有多条 active WorkThread 且 `sessionflow_continue` 未传 `thread_id`/`session_id` 时，插件会以 `context_authority: "DISAMBIGUATION"` 拒绝该可执行接续请求：只返回候选选择元数据（`thread_candidates`、可选 `candidates_truncated`、`thread_default_reason`）与 Core 的 canonical 拒绝 `plan`，不返回 `bundle`、`preview_bundle` 或被扣留的 bundle 元数据。歧义的 `sessionflow_current_work` 同样返回 `context_authority: "DISAMBIGUATION"` 及 `repo`、`has_thread`、候选与 plan，并移除默认线程的 `continuation`、`checkpoint_summary`、`thread`、`members`、`lease`、`scope` 与 `session`。传入 `thread_id` 或 `session_id` 可获得正常上下文。Core API 自身的只读预览契约不变，显式预览面仍可用；这只是结构化暴露边界，不保证模型一定会遵守拒绝提示。

### 第七个 tool：`sessionflow_evidence_verify`

v1.3.0 新增（核心 `v1.5.0` 提供加性 `evidence_verify` API op；插件仍是薄的
`callOp()` 透传）。它只回答一个问题：*某条 Evidence Reference（`seq N · #digest`）
指向的事件，是否还是当初记录时的那条事件？* 核心按名返回五种判决 ——
`MATCH` / `MISMATCH` / `NOT_FOUND` / `UNVERIFIABLE` / `INVALID_REFERENCE` ——
tool 原样透传该 dict。

两处措辞上的诚实边界：

- **`MATCH` 不等于「claim 为真」**：它只说明索引里的事件与记录的 digest 一致，
  不评判该事件所载说法的真假。
- **`INVALID_REFERENCE` 是核心的态，不是「没有这个态」**：核心可以产出它
  （`seq` 非整数、或 digest 畸形）。本 tool 在 spawn 之前就 pre-reject 这两类
  畸形引用，因此**经本工具不可达**；它由透传原样保留，对任何直接把这类引用
  发给核心的调用方仍然可达。本地提前拒绝 ≠ 核心没有该态。

### 同一仓库有多条 WorkThread 时

一个项目可以同时有多条 active WorkThread（两条工作线，或者一条被关闭后又重开的）。
这些 tool **不会**替你选：

* `sessionflow_current_work` 会返回 `thread_ambiguous: true` 与 `context_authority: "DISAMBIGUATION"`，在 `thread_candidates` 里列出全部候选（`id` / `title` / `updated_at` / `goal`），并返回 canonical 拒绝 `plan`；它不再返回最近活动默认线程的 `checkpoint_summary`、`thread`、`members`、`lease`、`scope` 或 `continuation`；
* `sessionflow_continue` 对歧义可执行请求同样拒绝：只给候选、`thread_default_reason` 与拒绝 `plan`，不返回默认 `bundle` 或 `preview_bundle`；
* `sessionflow_continue` 与 `sessionflow_merge` 接受 `thread_id`，Agent 可以把你选的那条传进去；
* 只有一条线程时不会多出任何字段；`thread_id` 不存在时会被如实报告，而不是悄悄换成别的线程。

让 Agent 问你要哪条，或者你直接给出 id。DSH 之外同理：`voyager continue` / `voyager switch`
会打印候选并拒绝猜测，`voyager status` 报 `AMBIGUOUS` 而不是 `NO_THREAD`。

## 配置

插件按顺序寻找核心：配置的 `voyagerBin` → `PATH` 上的 `voyager`（Windows 上还有
`voyager.exe`）→ `py` / `python` / `python3` 执行 `-m voyager.cli`。每个候选都会用
版本探测验证，所以装了多个 Python 的机器会选到真正装了包的那个。

在 profile patch 里覆盖：

```yaml
# cordis.patch.yml
- id: dsh-sessionflow
  config:
    voyagerBin: 'C:/path/to/voyager.exe'   # 可选
    timeoutMs: 30000                        # 可选，单次调用超时
```

核心缺失时，tool 会给出可执行的错误信息，而不是返回空结果。

## 兼容性

**两个仓库各自独立发版**——插件 `1.5.0` 与核心 `v1.9.0` 配套，普通调用仍兼容 `v1.8.1`、`v1.8.0`、`v1.7.0`、`v1.6.4`、`v1.6.3`、`v1.6.2` 和 `v1.6.1`，`delta` 与 `thread_id` 需要 `v1.9.0`；
上一版组合是插件 `1.3.0` 配核心 `v1.5.0`，版本号不需要相同。真正约束它们的是 **bridge schema**：插件在 `src/bridge.ts`
里声明 `REQUIRED_SCHEMA_VERSION`，核心在 `voyager integration-info --json` 里报告它。
第七个 tool 需要核心 `v1.5.0` 的 `evidence_verify` op；原有六个 tool 在更早的
核心上照常工作。bridge schema 仍是 `1`——新 op 是加性的，不是协议升级。

| 插件 | 核心 | bridge schema |
|---|---|---|
| **1.5.0** | `v1.9.0`；普通调用也兼容 `v1.8.1`、`v1.8.0`、`v1.7.0`、`v1.6.4`、`v1.6.3`、`v1.6.2`、`v1.6.1`、`v1.6.0` | `1` |
| **1.4.1** | `v1.8.1`、`v1.8.0`、`v1.7.0`、`v1.6.4`、`v1.6.3`、`v1.6.2`、`v1.6.1`、`v1.6.0`，或不用 `repo` 时的 `v1.5.0` | 1 |
| **1.4.0** | `v1.6.2`、`v1.6.1`、`v1.6.0`，或不用 `repo` 时的 `v1.5.0` | 1 |
| 1.3.0 | `v1.5.0` | 1 |
| 1.2.0 | `v1.3.1` | 1 |
| 1.1.0 | `v1.3.0` | 1 |

七个 tool 的兼容性由**非模型**的契约测试保证（输入 → bridge 调用 → 结果格式化，
对着真实核心和临时索引）。模型**自主选择**工具曾在历史 **six-tool surface** 的真实回合中被观察到；当前七工具 surface 只有非模型验证，没有真实 Agent 可见性证据，也**没有**可重复的端到端套件——见[验证状态](#验证状态)和 [canonical verification matrix](https://github.com/HarryHeYu/sessionFlow/blob/main/docs/verification-matrix.md)。


> 核心 **v1.9.0 是当前发布版本**，也是下面安装命令实际安装的版本。当前组合是插件
> **v1.5.0** 配核心 **v1.9.0**；插件 v1.5.0 的普通调用仍兼容核心 v1.8.1、v1.8.0、v1.7.0、v1.6.4、v1.6.3、v1.6.2 和 v1.6.1，`delta` 与 `thread_id` 需要 v1.9.0；`repo` 参数需要
> 核心 v1.6.0 或更新版本。第七个 tool 需要核心 v1.5.0 的 `evidence_verify` op。
> `0.2.1-rc.5`（`next`）与 `0.2.2-alpha.2`（`alpha`）两个渠道 1.2.0 已接纳。
> 历史说明：核心 **v1.3.1**（相对 v1.3.0 为增量）在交接包文本里加入证据引用、
> 新增 `voyager evidence` 子命令，并修掉了三个 DSH bridge 正确性缺陷——
> DSH 0.2.1-rc.3 改名的会话文件（`session.v4.jsonl.zstd`）现在能被发现、
> Windows 下 stdout 改按 UTF-8 写、短于 3 个字符的查询也能返回结果。

DSH 处于 Developer Preview，接口会变。按渠道如实标注达到的等级：

| 插件 | DSH | bridge schema | 能装上 | DSH 能加载 | 能回答 tool 调用 |
|---|---|---|---|---|---|
| 1.1.0 | `0.1.5-rc.3` | 1 | 是 | 是 | 是 |
| 1.1.0 | `0.1.7-rc.2` | 1 | 是 | 未跑 | 未跑 |
| 1.1.0 | `0.2.0-rc.2`（`next`） | 1 | 是 | 是 | 是 |
| 1.1.0 | `0.2.1-alpha.4`（`alpha`） | 1 | 是 | 是 | 是 |
| 1.2.0 | `0.2.1-rc.5`（`next`） | 1 | 是 | 是 | 是 |
| 1.2.0 | `0.2.2-alpha.2`（`alpha`） | 1 | 是 | 是 | 是 |

"未跑"不等于"大概没问题"——`0.1.7-rc.2` 被放行只是为了不让用户卡在安装报错上，
此外不作任何声明。`latest` 是上游陈旧的 `0.0.1-rc.1`，**故意不收录**：
没有证据表明插件在第一个 release candidate 上能用。

插件声明它需要的 bridge `schema_version`，对更旧的核心**明确报错**；
不声称支持"所有未来版本"。`tests/peer-range.test.ts` 钉住这张表，
所以放宽范围时必须先决定新那一行的状态，而不是悄悄放进来。

## 验证状态

按**实际达到的等级**如实标注，不向上冒充。

除明确标注为 `PASS` 或 `INSTALL VERIFIED` 的行以外，下面的 `LIVE VERIFIED` 均指 [`docs/live-verification.md`](docs/live-verification.md) 记录的有日期的历史 **six-tool** 真实 Agent 运行；它不是当前七工具 surface 的 live 复验。

| 能力 | 状态 | 证据 |
|---|---|---|
| bridge 机制：解析、超时、坏 JSON、非零退出、schema 闸门 | **PASS（unit）** | `tests/bridge.test.ts`，stub 可执行文件 |
| 与真实核心的 JSON 往返 | **PASS（integration）** | `tests/bridge.test.ts`，真实 `voyager` + 临时索引 |
| 七个 tool 用真实 `defineTool` 注册 | **PASS（unit）** | `tests/plugin.test.ts` |
| DSH bundle discovery | **LIVE VERIFIED** | `dsh plugin --profile … install` 把 `dsh-sessionflow` 写进 `dsh.profile.bundles` |
| DSH composition tree | **LIVE VERIFIED** | `dsh --profile … --dump-config` 显示 `- id: dsh-sessionflow` |
| DSH 真的 import 并 apply 了插件 | **INSTALL VERIFIED（Linux CI）** | 启动能走到凭证门且无 import 报错；**`--dump-config` 单独证明不了这一点** —— 它从不 import 插件 |
| 干净机器上的 `github:` 安装 | **INSTALL VERIFIED（Linux CI）** | `dsh plugin add github:HarryHeYu/dsh-sessionflow`，配合 pnpm 打印的 `allowBuilds` key |
| 干净机器上的 `file:` 安装 | **INSTALL VERIFIED（Linux CI）** | `dsh plugin add file:<checkout>` |
| 真实 Agent 能看到 tool 注册 | **LIVE VERIFIED（历史，six-tool surface）** | 历史 request header 含六个 schema；没有 all-seven request-header 证据 |
| 自然语言自主选择 tool | **LIVE VERIFIED（历史，six-tool surface）** | 历史 prior-work prompt 中第一个动作是 `sessionflow_current_work`；当前七工具可见性 NOT VERIFIED，R16 复验因 DSH 缺凭证 BLOCKED |
| 真实 Agent 调用 tool | **LIVE VERIFIED** | DSH session log 中 4 条 `tool/call` 记录 |
| sessionFlow bridge 真实执行 | **LIVE VERIFIED** | 返回真实索引数据（266 sessions / 150,089 events / 8 providers） |
| 跨 Agent 上下文检索 | **LIVE VERIFIED** | 返回的 WorkThread 成员横跨 `claude` 与 `zcode`；搜索命中横跨 `zcode`/`claude`/`grok` |
| 用续接上下文接着别的 Agent 干活 | **LIVE VERIFIED（历史，synthetic/real-format fixtures）** | 六个合成场景、真实模型、种子/真实格式索引 —— 见 [`docs/p8-live-verification.md`](docs/p8-live-verification.md)；R16 WorkBuddy A→B/C 是独立的 LIVE-R16 结果 |
| 交接记录故意与磁盘不符时的自主选择 | **LIVE VERIFIED** | 夹具里的会话声称做了工作，而 checkout 里并没有；Agent 核对了文件，拒绝照抄该说法 |
| 同一仓库两条 active WorkThread | **LIVE VERIFIED** | Agent 列出两条、拒绝选更新的那条，并说明"最新"不是判决 |
| 从**真实 Provider 会话文件**续接（discovery → 解析 → 索引 → Agent） | **LIVE VERIFIED** | 3 个真实 Codex rollout + 3 个真实 Claude Code 会话复制进隔离 HOME，由真实适配器扫描，再由真实 Agent 续接 —— 见 [`docs/p9-live-verification.md`](https://github.com/HarryHeYu/dsh-sessionflow/blob/main/docs/p9-live-verification.md) |
| `sessionflow_merge` 可调用且语义正确 | **LIVE VERIFIED** | 集成测试跑真实 `voyager merge --json`（两个来源、provenance、冲突保留、结果确定），并有真实回合按 id 调用它 |
| `sessionflow_merge` 在**未被点名**时被选中 | **NOT VERIFIED** | 自主回合用 `current_work` + `recent` + `search` + `session` 答对了，但从未调用 `merge` |
| 多线程歧义被如实报告而非猜测 | **LIVE VERIFIED** | 同一仓库两条 active WorkThread：Agent 列出双方、拒绝取更新的那条，并说明"最新"不是决定 |
| Agent 触发 native resume | **NOT VERIFIED** | 没有场景真的拉起另一个 Agent 的会话；retained / `SOURCE_MISSING` 的会话被正确描述为只有上下文。`claude`/`codex` 虽已安装，但真实 resume 会消耗用户凭证并在其真实环境里新建会话 |
| `dsh plugin add <裸本地路径>` | **已知限制** | 裸路径会变成 pnpm 的 `link:` 依赖，而 DSH 配的 `nodeLinker: hoisted` 不创建 symlink，于是包里的 `dsh.bundle` 根本不会被读到。改用 `file:` 或 `github:` —— 两者都已在 Linux CI 上验证。见[疑难排查](#疑难排查) |

Linux 冷启动 job 每次推送都会跑：
[`.github/workflows/cold-start.yml`](.github/workflows/cold-start.yml) 用
`scripts/cold-start.sh` 在**一次性的 `DSH_HOME`** 里把两条安装路径各跑一遍，
宿主工具链精确固定（dsh 0.1.5-rc.3、pnpm 11.22.0、Node 22.22.2、Python 3.13）。
它不需要模型：启动会停在凭证门，而"能到那里"正是插件已加载的证据。

完整记录与 tool 调用明细见 [`docs/live-verification.md`](docs/live-verification.md)。

使用环境：`@deepseek-ai/dsh` 0.1.5-rc.3、`@deepseek-ai/cordis` 4.0.2、
Node 22.22.2。LIVE VERIFIED 那些行是在 Windows 上真实跑出来的；安装与加载
（INSTALL VERIFIED）在 **Linux** 上另有独立的 CI 证据。

## 疑难排查

**工具注册了，但每次调用都失败。**
core 缺失或不在 `PATH` 上。直接检查：

```sh
voyager --version
```

若失败，按[安装](#安装)从源码装 core，并确认提供 `voyager` 入口的解释器就是 DSH
继承到的那个。错误信息里会写出它尝试运行的可执行文件。

**`pip install voyager` 装错了东西。**
确实会 —— PyPI 上的 `voyager` 是一个毫不相干的最近邻搜索库。先卸载，再从
sessionFlow 仓库装。

**`dsh plugin add dsh-sessionflow` 找不到包。**
插件不在 npm 上。改用 GitHub specifier：

```sh
dsh plugin --profile web add github:HarryHeYu/dsh-sessionflow#v1.5.0
```

**`add` 报 `ERR_PNPM_GIT_DEP_PREPARE_NOT_ALLOWED`。**
pnpm 默认不允许 git 来源的包执行构建脚本。错误里会打印它需要的那个 key ——
写进 profile 的 `pnpm-workspace.yaml` 的 `allowBuilds`，再跑一次同样的 `add`。
这一步**不能跳过**：插件是 TypeScript，`prepare` 负责编译 `lib/`。

key 必须**原样照抄**，包括解析出的 commit。pnpm 11 下短名形式
（`dsh-sessionflow: true`）**不够**，仍会报同一个错 —— 已对 pnpm 11.22.0 实测。

**`add` 报 `declares no dsh.bundle`，且 `node_modules` 是空的。**
你加的是**裸本地路径**。pnpm 会把它变成 `link:` 依赖，而 DSH 配的
`nodeLinker: hoisted` 不创建 symlink，于是 profile 读不到包里的 `dsh.bundle`。
改用 `file:`：

```sh
dsh plugin --profile web add file:$PWD
```

若用的是 `github:` 或 `file:` 却仍看到这条警告，那就是别的原因 —— 检查包里
是否存在 `lib/`，因为 DSH 读的是**已安装副本**的 manifest。

**插件加载了，但 profile 里看不到 `dsh-sessionflow` 那一行。**
跑 `dsh --profile <p> --dump-config`，找 `- id: dsh-sessionflow`。
找不到的话 bundle 没被发现 —— 见上面两条。

## 安全

- 参数以 **argv 数组**传给 `spawn`，绝不拼接 shell 字符串——含 `;`、`"` 或中文的查询
  是数据，不是语法。
- 插件**没有任意 shell 执行能力**。它只能调用核心的只读接口，外加 `voyager merge`
  （唯一的写操作，用于持久化 WorkThread）。
- 只读取 sessionFlow 已经建好的索引；插件自身不扫描、不复制、不上传 provider 会话文件，
  也不发送任何网络请求。你在 DSH 里配置的模型 provider 是另一个网络边界，不由本插件控制。

## 开发

```sh
npm install
npm run build     # tsc -> lib/
npm test          # 先构建，再跑 node --test（bridge 机制 + 真实核心）
```

`tests/bridge.test.ts` 用 stub 可执行文件覆盖解析、超时、坏 JSON、非零退出和兼容性闸门，
再用**真实核心**在临时索引上跑一遍完整的 JSON 往返。这些临时索引建在系统临时目录下，
**测试退出时会被删除**；用 `SESSIONFLOW_TEST_TMPDIR` 可以改到别处。

## 参与贡献

先读 [CONTRIBUTING.md](CONTRIBUTING.md) —— 里面写清了最重要的边界：本仓只负责
注册 tool、校验参数、适配 DSH 宿主；数据「是什么意思」由
[sessionFlow 核心](https://github.com/HarryHeYu/sessionFlow) 实现，核心逻辑不在
这里重写一遍。

[ROADMAP.md](ROADMAP.md) 列了计划中的事项，以及哪些小到可以单独认领（每项都写了
范围和验收标准）。合适的 issue 会标 `help wanted` / `good first issue`。
流程是：issue 讨论 → fork/分支 → draft PR → CI 与 review → 合并；没有固定交付日期。

## 许可

MIT，见 [LICENSE](LICENSE)。

---

[English](README.md) · [sessionFlow](https://github.com/HarryHeYu/sessionFlow)
