# Roadmap

Where this plugin is going, in an order that can actually be worked on. Each
item is written so it can become one issue with a clear scope, and so a
contributor can pick it up without re-deriving the whole design.

Two repos, one system:

- **sessionFlow** (core) — adapters, index, search, continuity, WorkThread,
  provenance, evidence. https://github.com/HarryHeYu/sessionFlow
- **dsh-sessionflow** (this plugin) — seven `sessionflow_*` tools, the bridge, DSH
  host compatibility. It does not re-implement core behaviour.

Verification levels used below: `UNIT_TESTED`, `INTEGRATION_TESTED`,
`LIVE_VERIFIED`, `NOT_VERIFIED`, `BLOCKED`. A feature is not "done" until its
level is stated.

> **Current baseline (2026-12-09).** Core `v1.7.0` × Plugin `v1.4.1` is the
> published recommended pairing. R20–R21 reliability fixes are released; the
> bridge remains schema 1 with seven tools. Core `v1.7.0` adds WorkThread
> checkpoints, structured current state and checkpoint-based Delta Continuation
> with an additive Store migration; Plugin `v1.4.1` remains compatible. Core-side
> structural DSH provenance classifier and DSH display-state fix are implemented;
> real-index store-level provenance acceptance remains NOT VERIFIED. Real-core
> bridge integration is covered by `cold-start.yml` across pinned DSH host
> versions, with separate released Core and Core main lanes on Linux and Windows.
> Windows
> cold-start is `INTEGRATION_TESTED` for both lanes. R22 PR #31 added an explicit
> CI identity guard that prints and verifies Python, voyager module path, Core
> SHA/tree, version and schema; post-merge run `47342444712` is green.
> Controlled executable identity keeps ambient `voyager` out of those
> conclusions. Current seven-tool model-driven DSH selection remains NOT VERIFIED;
> non-model integration CI does not promote it to LIVE_VERIFIED.
> R30 adds additive, optional Agent-facing metadata on the existing seven tools:/n> `sessionflow_current_work` passes through a lightweight Core checkpoint summary and
> canonical read-only plan projection, and `sessionflow_continue` passes through the
> same plan projection. No new tool, no Bridge schema change and no Plugin bump.

---

## Milestone A — Correctness & release

Goal: the fixes already written reach users, and the numbers in the docs stop
lying.

| Item | Where | State | Notes |
|---|---|---|---|
| Review and merge PR #5 (argv + numeric bounds + `recent` window) | plugin | **MERGED** `b3fc6b9` (2026-11-11) | Squash merge, author attribution @SunnyRad. Real-core verification 96/96, cold-start CI 6/6, final main 102/102. No plugin version released. |
| Core v1.3.1 release (DSH v4 discovery, UTF-8 stdout, short CJK search) | core | **RELEASED** — tag `v1.3.1` (`81d7e3b`), GitHub Release published 2026-11-11, wheel + sdist attached | The stdin fix ([Core PR #19](https://github.com/HarryHeYu/sessionFlow/pull/19), `15723c1`), the `api serve` parser fix and the hard-coded test path fix ([sessionFlow#20](https://github.com/HarryHeYu/sessionFlow/issues/20), `b64e964`) are merged and shipped. Full tests, artifact SHA-256, upgrade path and Plugin `v1.2.0` pairing verified. Install `@v1.3.1`. |
| Test-harness `VOYAGER_BIN` order leak (`bridge.test.ts`) | plugin | **CLOSED** — [PR #7](https://github.com/HarryHeYu/dsh-sessionflow/pull/7) squash-merged as `f39be17` (author @SunnyRad) | The three mechanics tests now restore all three env keys; a hermetic whole-file regression pins it. Verified against real Core 1.3.1: 33 pass / 0 skipped. [#6](https://github.com/HarryHeYu/dsh-sessionflow/issues/6) is closed. |
| Close out plugin issue #1 with the first release that contains the fixes | plugin | **CLOSED** | [#1](https://github.com/HarryHeYu/dsh-sessionflow/issues/1) closed with the shipped version named explicitly (Core `v1.3.1`), not just a commit. |
| Current pairing — Core `v1.7.0` × Plugin `v1.4.1` | both | **RELEASED** (Core 2026-12-09 / Plugin 2026-12-01) | Seven tools, bridge schema 1; Core v1.7.0 adds WorkThread checkpoints, structured current state and checkpoint-based Delta Continuation with an additive Store migration; Plugin v1.4.1 remains compatible. R22 CI integration is `MERGED` on Plugin `main` (`d328ecb`, later identity-guard PR #31 `e7cec2d`); no new Plugin release. |
| Release/documentation consistency | both | **DONE** for maintained docs | Core CI runs `scripts/check_consistency.py --strict`; the plugin pins the current pairing, seven-tool wording and false-blocker wording in offline tests. |
| Real-core bridge regression in CI | plugin | **DONE / INTEGRATION_TESTED** (Linux + Windows) | `cold-start.yml` checks out and installs real Core on released `v1.6.3` and main lanes, builds Plugin, runs a real bridge call across pinned DSH host versions, and performs GitHub ref-resolution checks. PR #31 also prints and verifies Python, voyager module path, Core SHA/tree, version and schema in each lane. Controlled executable identity prevents ambient `voyager` from satisfying a lane. Non-model only; no DSH credential or model-driven selection. |

## Milestone B — Provider & provenance

Goal: the index knows about more agents, and it stops guessing where an event
came from.

| Item | Where | State |
|---|---|---|
| OpenCode adapter (read-only SQLite, v2 + legacy schema) | core | **MERGED**, `UNIT_VERIFIED`; only v2.0.29 on Windows gated; no real v2.2.x observed |
| WorkBuddy adapter (read-only JSONL) | core | **MERGED** to main `04e04ff`, `UNIT_VERIFIED`; tenth provider; no native resume, startup hook or transcript writer |
| Clarify DSH audit state (`NOT_FOUND_IN_CURRENT_AUDIT` vs `installed`) | core | **FIXED on main after v1.5.0** — `installation_state`, `capability_state`, `capability_scope` expose separate facts |
| DSH provenance classifier | core | **IMPLEMENTED / UNIT+FIXTURE VERIFIED** — `dsh_origin` / `CLASSIFIERS["dsh"]` use structural fields; real-index store-level acceptance **NOT VERIFIED** |
| Capability matrix validation (declaration vs adapter denial) | core | partly done; `tests/test_capability_consistency.py` pins the ZCode case |

## Milestone C — Trustworthy continuation

Goal: an agent can check a claim instead of trusting it, and "resume" means
something observed.

| Item | Where | State |
|---|---|---|
| `sessionflow_evidence_verify` tool (expose core's five-state verify) | plugin | **RELEASED in v1.3.0** against Core v1.5.0; Core #22 and Plugin #9 closed; additive `evidence_verify` op via `callOp()`, bridge schema still 1 |
| Evidence claim vs observation (a `MATCH` proves a reference, not a fact) | both | documented in Core v1.5.0 and plugin v1.3.0; no truth judgement added |
| Native resume live verification (one provider, isolated session, sentinel) | core | `NOT_VERIFIED` — needs credentials and a real agent run |
| Repeatable tool-selection evaluation | plugin | ad-hoc experiments only; no repeatable suite |

## Milestone D — Distribution & maintenance

| Item | Where | State |
|---|---|---|
| VS Code VSIX (Context Composer, timeline) | core | VSIX package/install **VERIFIED in R16**; not on Marketplace; GUI activation and one-click E2E remain NOT VERIFIED |
| macOS CI | core | **PARTIAL** — Core `macos-smoke` runs package/install smoke on py3.13; full pytest matrix is not present |
| DSH stable/next/alpha canary | plugin | manual cold-start rows; no scheduled job |
| Windows job for `cold-start.yml` | plugin | **INTEGRATION_TESTED** — released Core v1.7.0 lane INTEGRATION_TESTED; Core main lane INTEGRATION_TESTED | `windows-latest` installs and loads the plugin under a profile path containing spaces; argv arrays with `shell:false` cover spaces, Chinese/emoji and failure categories. |
| Docs/release automation | both | Core has `check_consistency.py --strict`; Plugin has offline README consistency tests and a release-artifact README provenance gate. R22 PR #31 gates released-core, Core-main and Windows lanes with explicit Core identity proof; post-merge run `47342444712` is green. |

---

## Work that is ready to pick up

These are deliberately small and bounded. Nothing here requires touching the
database schema, the continuity engine, or the bridge protocol.

### A1. Plugin: real-core integration job in CI — delivered, kept for provenance
- **Delivered**: `cold-start.yml` checks out and installs real Core, builds the
  Plugin, runs a real bridge call across pinned DSH host versions, and performs
  GitHub ref-resolution checks.
- **Boundary that still holds**: non-model; no DSH credential and no current
  seven-tool model-driven selection evidence. Runtime tool definitions and
  Bridge schema 1 were not changed.

### A2. Plugin: Windows job for cold-start — delivered, kept for provenance
- **Delivered**: `windows-latest` installs and loads the plugin under a profile
  path containing spaces for both released Core `v1.7.0` and Core main. Child
  processes use argv arrays with `shell:false`; UTF-8, structured failures,
  stderr fallback, malformed stdout and timeout cleanup are covered.
- **Boundary that still holds**: non-model; no DSH credential and no current
  seven-tool model-driven selection evidence. VS Code Extension Host and Native
  Resume remain NOT VERIFIED.
- **Level**: `INTEGRATION_TESTED`. Controlled executable identity keeps the
  ambient host `voyager` out of both lanes.

### B1. Core: DSH audit-state naming — delivered, kept for provenance
- **Delivered**: `summary()` and `doctor` expose `installation_state`,
  `capability_state` and `capability_scope`; `NOT_FOUND_IN_CURRENT_AUDIT` is a
  capability-scoped state, not an installation claim.
- **Level**: `UNIT_TESTED`.

### B2. Core: DSH provenance classifier — implemented, boundary retained
- **Implemented**: `dsh_origin(...)` and `CLASSIFIERS["dsh"]` classify from
  structural fields such as `data.source.kind`, with synthetic/fixture and
  observed source-kind enumeration coverage.
- **Boundary that still holds**: full real-index Adapter → Store → Enrich →
  Coverage acceptance remains NOT VERIFIED without an authorized isolated real
  index copy. Do not describe this as "DSH provenance complete".
- **Level**: `UNIT_TESTED`.

### C1. Plugin: `sessionflow_evidence_verify` — delivered, kept for provenance
- **Delivered**: Core v1.5.0 added the additive `evidence_verify` op; plugin v1.3.0 exposes the seventh tool through `callOp()`. Core #22 and Plugin #9 are closed.
- **Boundary that still holds**: five-state semantics and verification logic stay in Core; `schema_version` is still 1; an older Core without the op reports `unknown op`, never `NOT_FOUND` or `MATCH`.
- **Trust wording**: `MATCH` means "this reference matches", never "the claim is true".

### C2. Plugin: tool-selection evaluation that can be repeated
- **Problem**: whether an agent *reaches for* these tools has only been observed
  in ad-hoc runs.
- **Scope**: a small, scripted prompt set with a fixed scoring rule, run by the
  maintainer (needs credentials). Record which tool was called, not whether the
  final prose "sounds right".
- **Acceptance**: rerunnable; the score is per-prompt; failures are inspectable.
- **Level**: `LIVE_VERIFIED`. Difficulty: medium. Maintainer-run.

### D1. Core: VSIX packaging
- **Problem**: the extension works from source but cannot be installed.
- **Scope**: build script + VSIX artifact + install smoke test. Do not redesign
  the UI.
- **Acceptance**: a user can install the VSIX without cloning; CI uploads the
  artifact.
- **Level**: `UNIT_TESTED` + a manual install check. Difficulty: medium.

---

## Next-stage execution order (updated 2026-11-16)

The release items in P0 are all resolved. Do not let any one of them block
other work, but do not open several cross-repo protocol changes at once
either: a Core change lands and becomes installable before its plugin
consumer is accepted.

**P0 — correctness & release (DONE)**
1. PR #5 — **done** (squash-merged `b3fc6b9`, real-core verified).
2. Core `v1.3.1` — **RELEASED 2026-11-11**: tag `v1.3.1` (`81d7e3b`),
   GitHub Release published, wheel + sdist attached. The stdin / `api serve`
   parser fix ([Core PR #19](https://github.com/HarryHeYu/sessionFlow/pull/19),
   `15723c1`) and the hard-coded test path fix
   ([sessionFlow#20](https://github.com/HarryHeYu/sessionFlow/issues/20), `b64e964`)
   are shipped; full tests, artifact SHA-256, upgrade path and Plugin `v1.2.0`
   pairing verified. Issue #1 and #6 are closed (see Milestone A).

**P1 — current reliability work (released baseline Core `676b0e0d` / Plugin `c2ce38dc`)**
- Core: R20–R21 reliability fixes are RELEASED in v1.6.3 — structured CLI JSON
  failures, `DB_READ_ONLY` / `DB_LOCKED`, same-holder lease refusal and
  `switch --json`; no Store or Bridge schema change.
- Core: DSH audit-state naming and the structural DSH provenance classifier are
  implemented on main; real-index store-level provenance acceptance remains
  NOT VERIFIED.
- Plugin: bridge/tool contract maintenance and real-core contract tests are
  covered on Linux and Windows by `cold-start.yml` and plugin tests, with
  released Core `v1.7.0` and Core main separated into controlled lanes.
- Plugin: the current seven-tool contract is RELEASED in v1.4.1; model-driven
  DSH selection remains NOT VERIFIED.
- Plugin: `sessionflow_evidence_verify` is **RELEASED** in v1.3.0; Core #22 and
  Plugin #9 are closed. Never re-implement verification here; a `MATCH` proves a
  reference, not a fact.

**P2**
- Native Resume live verification (keep `NOT_VERIFIED` until observed), VS Code
  GUI activation / one-click E2E, macOS CI and the DSH canary job. Windows
  cold-start integration (A2) is delivered; VSIX packaging/install is already
  VERIFIED in R16 and is not a remaining packaging item.

Claimable work is listed above and in the two repos' Issues. `help wanted` does
not imply a deadline. The evidence-verify pair is closed:
[Core #22](https://github.com/HarryHeYu/sessionFlow/issues/22) +
[Plugin #9](https://github.com/HarryHeYu/dsh-sessionflow/issues/9). Plugin
[#2](https://github.com/HarryHeYu/dsh-sessionflow/issues/2) remains a pointer;
its historical findings are addressed as follows: DSH display-state fix shipped;
DSH provenance classifier implemented with real-index acceptance still NOT VERIFIED;
OpenCode adapter merged and UNIT_VERIFIED. Core performance debt is
[Core #12](https://github.com/HarryHeYu/sessionFlow/issues/12) — still open.

---

## Not planned (and why)

- **Auto-clustering sessions into threads.** Explicit WorkThreads stay the
  semantic. Without a false-positive corpus, automatic merging would silently
  combine unrelated work.
- **Re-running the reverted scan-transaction optimisation.** It was measured and
  reverted; the streaming path already fixed the real bottleneck.
- **LLM-generated narrative summaries by default.** Local-first and
  deterministic by design. Any narrative refinement would be opt-in, bounded and
  traceable, and it would never replace the raw evidence.
- **Claiming "native resume" from a context bundle.** Handing an agent a
  compiled context is continuation, not resume. The two are reported separately.

## How work gets accepted

`issue discussion → fork/branch → draft PR → CI + review → merge`. No fixed
dates, no requirement to install a paid model to run the normal suite. See
[CONTRIBUTING.md](CONTRIBUTING.md).
