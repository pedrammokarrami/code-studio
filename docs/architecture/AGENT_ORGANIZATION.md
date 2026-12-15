# Agent organisation — what exists, and the roles the system is built toward

## What runs today

- **Factory supervisor** (`server/scheduler.js`): owns the phases, dispatches tasks up to the
  concurrency limit, retries within the budget, merges, verifies, reports.
- **Venture analyst** (`server/venture.js`, new): one function, not an agent loop — deterministic
  research over four public sources, deterministic scoring, optional model-written narrative. Its
  input is the request; its output is `mission.venture`; its authority ends at a proposal the
  founder accepts or refuses.
- **Clarify** (`server/clarify.js`): asks the one or two questions the project needs; model-written
  when a provider exists, factory-written otherwise.
- **Blueprint agent** (`server/agents/builtin.js`): materialises a blueprint capability into files.
- **Provider agent** (`server/agents/llm.js`): one OpenAI-compatible model call when configured.
- **CLI drivers** (`server/agents/cli.js`): OpenHands / Goose / OpenCode / JCode / ACP, used only
  when actually installed.
- **QA** (`server/qa.js`): runs the commands, records exit codes and test counts.

## The target organisation (PHASE 7 of the mission)

Every role has a responsibility, inputs, a structured output, allowed tools, an authority level, a
quality bar, links to the other roles and an owner who answers for it. Roles are not prompts with
titles: a role exists only when its output is recorded, checked and attributable.

| Group | Role | Input | Output | Authority | Quality bar |
| --- | --- | --- | --- | --- | --- |
| Leadership | Venture Strategist | founder message, market evidence | `mission.venture` (goal, score, pushback) | proposes; founder decides direction | every score traceable to evidence |
| Leadership | Product Director | venture decision, interview answers | `mission.spec` (vision, features, acceptance) | decides technical product detail | every feature has a testable criterion |
| Leadership | Technical Architect | spec, blueprint catalogue | architecture choice + `mission.planning` | decides standard technical choices | each choice names its rejected alternative |
| Leadership | Project Orchestrator | plan, tasks | dispatch, retries, merges | schedules work | every task ends with evidence |
| Product | Product Researcher | request, venture brief | market/competitor notes | read-only outside the mission | sources with links |
| Product | UX/UI Specialist | spec, blueprint templates | page/flow layouts | UI detail inside the design kit | accessibility + contrast checks pass |
| Engineering | Frontend / Backend / Full-stack / AI / Database / Security / DevOps Engineers | task spec, inputs from dependency tasks | files, tests, commands | writes only its task worktree | task tests green, syntax and boot checks green |
| Business | Market Researcher, Growth Strategist, Content Strategist | venture + product facts | differentiation, GTM, copy | proposes; founder approves external action | claims carry evidence |
| Quality | QA Engineer, Code Reviewer, Security Auditor, Product Auditor | built artefacts | checks, review notes, rejects | can send work back | independent of the author |

## Internal review — how the two brains disagree

The Venture Brain proposes what should be built and why; the Engineering Brain answers with what
the chosen blueprint can really do today (task count, capabilities, cost, time — the feasibility,
cost and time scores). When the Venture Brain asks for something the plan cannot deliver, the
answer is not a conversation transcript: it is the score basis and a cheaper alternative, both kept
in `mission.venture`. The founder sees the disagreement, not a fictional dialogue.

## Rules of assignment

1. One task → one role that owns its output.
2. Independent work runs in parallel; dependent work waits (the existing dependency graph).
3. Never several agents on one trivial task.
4. A role that fails returns to the owner with the reason; the fallback is recorded.
5. The auditor of a piece of work did not build it.
