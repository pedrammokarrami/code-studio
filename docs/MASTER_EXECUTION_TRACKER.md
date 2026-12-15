# Master execution tracker — Code Studio venture OS mission

Every phase is PASS only with evidence. A phase this device cannot prove is NOT TESTED or BLOCKED,
never green. Development happens on `feature/venture-os`, one commit per phase.

| Phase | Objective | Status | Files | Evidence | Commit | Remaining |
| --- | --- | --- | --- | --- | --- | --- |
| 0 | Deep repository audit | PASS (docs) | `docs/audit/*.md`, this file | Six audit documents written from the actual source: architecture, capabilities, gaps, execution flow, test and security baselines. Code untouched. | see git log `docs: phase 0` | Test suite execution itself is NOT TESTED here (no shell on this device) |
| 1 | Target architecture design | PASS (docs) | `docs/architecture/*.md` | Six architecture documents: target architecture, component interfaces, data flow, agent organisation, memory architecture, security model — each naming the existing file it attaches to. | see git log `docs: the target architecture` | — |
| 2 | Venture intelligence engine | IN PROGRESS (v1 done) | `server/venture.js`, `server/scheduler.js`, `server/index.js`, `server/report.js`, `public/app.js`, `tests/venture.test.js` | v1: idea understanding, real market/competitor/demand research (GitHub, npm, Hacker News, Wikipedia), evidence-based scoring of 7 criteria with basis, goal paragraph, 2–3 ways to differentiate, pushback with reasons for a weak idea, founder approval gate (never changes the vision alone), decision recorded in `mission.venture` and the report, chat in the founder's language, model-written narrative when an endpoint exists. | see git log `feat: the venture brain` | business model design, GTM strategy, product evolution loop (later phases); running `npm test` where Node can run |
| 3 | Founder interview engine | PASS (code + tests written; unit tests NOT TESTED here) | `server/interview.js`, `server/scheduler.js`, `server/index.js`, `public/app.js`, `tests/interview.test.js`, `tests/mission.test.js` | Adaptive interview: extracts what the request already says (kind, a name given as “به اسم …” / “named …”), asks one decision-relevant unknown at a time with options, records every answer in `mission.interview`, the answer decides the next question, never repeats a question, researches and suggests when the founder does not know, ends once enough is known; live-verified on the preview. | see git log `feat: the founder interview` | running `npm test` where Node can run |
| 4 | Product competition engine | PASS (code + tests written; unit tests NOT TESTED here) | `server/pathways.js`, `server/scheduler.js`, `server/index.js`, `server/report.js`, `tests/pathways.test.js` | Three pathways — ALPHA proven, BETA radical, GAMMA commercial — with concept, customer, value, advantage, feasibility, business potential, risks and complexity; an independent judge picks the winner with written reasons and the weaknesses of the others; small requests skip; in `mission.pathways`, the report and the planning brief; live-verified. | see git log `feat: three product pathways` | running `npm test` where Node can run |
| 5 | Product architect & specification | PASS (code + tests written; unit tests NOT TESTED here) | `server/spec.js`, `server/scheduler.js`, `server/report.js`, `tests/spec.test.js` | One specification from the decision: vision, requirements, persona, journeys, features with acceptance, non-functional, UX, architecture, data model, API contracts, security, testable acceptance criteria; in `mission.spec`, the chat, the plan brief and the report. | see git log `feat: the company phases` | running `npm test` where Node can run |
| 6 | Advanced technical research & reuse | PASS (code + tests written; unit tests NOT TESTED here) | `server/probe.js`, `server/scheduler.js`, `server/planner.js`, `server/report.js`, `tests/probe.test.js` | One candidate per request is really installed in a sandbox, loaded, licence read from the installed manifest, freshness from the registry date, vulnerabilities from a real `npm audit`; rejected candidates keep the reason; result in `mission.probes`, plan context and report; offline mode skips honestly. | see git log `feat: the company phases` | running `npm test` where Node can run |
| 7 | Dynamic agent workforce | PASS (code + tests written; unit tests NOT TESTED here) | `server/workforce.js`, `server/scheduler.js`, `server/agents/index.js`, `tests/workforce.test.js` | Eight roles with responsibility, inputs, outputs, tools, authority, quality bar, links and accountability; every task dispatched to a role (`task.role`), recorded in `mission.workforce`, announced in the chat; parallel dispatch kept; fallback recorded on the run. | see git log `feat: the company phases` | running `npm test` where Node can run |
| 8 | Model routing & intelligence | PASS (code + tests written; unit tests NOT TESTED here) | `server/routing.js`, `server/config.js`, `server/scheduler.js`, `tests/workforce.test.js` | Task complexity classifier; simple tasks go to `PROVIDER_CHEAP_MODEL` when configured; model, tier, tokens, cost (null without a pricing table) and latency recorded per run; no model call without a configured endpoint. | see git log `feat: the company phases` | running `npm test` where Node can run |
| 9 | Company memory | PASS (code + tests written; unit tests NOT TESTED here) | `server/memory.js`, `server/scheduler.js`, `server/planner.js`, `tests/memory.test.js` | Six kinds under `data/memory/` (founder, venture, product, engineering, execution, learning) with provenance, confidence and history; supersede without deletion; isolated per project; compact digest injected into the planner prompt; written at the end of every mission. | see git log `feat: the company phases` | running `npm test` where Node can run |
| 10 | Product quality constitution | PASS (code + tests written; unit tests NOT TESTED here) | `server/quality.js`, `server/scheduler.js`, `server/report.js`, `tests/quality.test.js` | Two independent scorecards measured from the workspace and the evidence (engineering and product) with a basis per criterion; a rejected product does not end COMPLETED and is returned to the owning phase; the report carries the audit table and reasons. | see git log `feat: the company phases` | running `npm test` where Node can run |
| 11 | Autonomous software execution wiring | IN PROGRESS | `server/scheduler.js` | The full flow runs: request → venture → interview → pathways → spec → technical proof → plan (workforce, memory digest) → research → build → integrate → verify → independent audit → report → memory. | see git log `feat: the company phases` | the ten end-to-end acceptance scenarios are not written yet |
| 12 | Product evolution & business operations | PENDING | — | — | — | — |
| 13 | Independent audit & acceptance | IN PROGRESS | `server/quality.js` | The independent auditor (two scorecards, rejection back to the owning phase) is in and runs in every mission. | see git log `feat: the company phases` | the acceptance suite of Section 4 (E2E) still pending |
| E2E | Ten acceptance scenarios (Section 4) | PENDING | — | — | — | — |

## Environment constraints recorded at PHASE 0

1. **No shell on this device.** `npm test` cannot run here. Test claims for this mission stay
   NOT TESTED until the suite runs where Node can execute it. The live proofs available here are
   `publish_preview` (Docker build + server start) and the deployed app's API in the in-app
   browser.
2. **Container data is ephemeral.** A publish starts with an empty `data/`; anything that must
   outlive it lives in the environment or in the repository.
3. **Uncommitted work from the previous session** (website blueprint quality upgrade, clarify
   fallback, option-card fixes) is in the working tree on this branch. It is not part of these
   commits.
4. **Founder decisions needed before any irreversible step:** pushing branches, publishing to
   production, spending on providers, changing the product vision.

## PHASE 0 deliverables

- `docs/audit/CURRENT_ARCHITECTURE.md`
- `docs/audit/EXISTING_CAPABILITIES.md`
- `docs/audit/TECHNICAL_GAPS.md`
- `docs/audit/EXECUTION_FLOW.md`
- `docs/audit/TEST_BASELINE.md`
- `docs/audit/SECURITY_BASELINE.md`
- `docs/MASTER_EXECUTION_TRACKER.md` (this file)
