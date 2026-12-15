# Code Studio: business and technical blueprint

Official addendum to the Master Execution Prompt (Autonomous Software Factory). This document merges
both into one execution plan. Where they conflict, the stricter safety and reuse rule applies.

Core principle: **FIND FIRST. REUSE FIRST. CODE LAST.**

Code Studio is an autonomous software assembly factory. It discovers software that already exists,
evaluates it, downloads it, connects it, configures it, runs it, tests it and delivers a working product.
Writing code is the last resort, not the default.

## 1. Scope of this document

1. Business vision and value proposition (section 2).
2. Engineering rules that apply to every feature, repair and future application (section 3).
3. Target architecture and what is built today (section 4).
4. Requirement register with an honest status for each requirement (section 5).
5. Conflict resolutions between the two source documents (section 6).
6. Acceptance tests A to I with their current status (section 7).
7. Active mission plan: the ordered phases and their exit evidence (section 8).
8. AIGAMERIA benchmark plan (section 9) and deployment rules (section 10).

Status vocabulary, used everywhere in this document and in every mission report:

- **PASS**: verified by an execution result that is recorded.
- **FAIL**: verified failure, with the evidence.
- **BLOCKED**: cannot proceed, with the exact blocker named.
- **NOT TESTED**: no execution evidence. Never shown as PASS.

## 2. Business vision

### 2.1 Product

A user types a request such as "Build a website like Digikala", "Build an online marketplace",
"Complete AIGAMERIA", "Build a mobile application", "Create a SaaS platform" or "Build a game". The user
does not write code, design the architecture, find repositories, install dependencies, configure tools or
coordinate tasks. Code Studio does all of that.

### 2.2 Value

The primary metric is **working software delivered per unit of time**, not lines of code generated. The
optimisation order is: minimum development time, maximum reuse, minimum new code, reliability from proven
components, automatic integration, real execution and preview, automatic testing and recovery, and minimal
user intervention.

### 2.3 Business model

Free-first and self-hosting friendly. Possible later channels: optional hosted execution, managed
deployment, premium third-party services and enterprise integrations. Nothing that costs money or needs a
provider account is activated without explicit user authorisation. The core product must not depend on a
single commercial AI provider.

## 3. Engineering rules

### 3.1 Find first, reuse first, code last

Applies to Code Studio itself, every application it builds, every feature, every repair and every
integration. Search happens before implementation, never after a failure. The search covers, in order:
the project's own repositories, GitHub, GitLab, official SDKs, package registries (npm, PyPI, crates.io),
official APIs, open-source templates, UI component libraries, backend frameworks, and automation and
testing tools.

### 3.2 Reuse priority

1. A working module inside the target project.
2. A compatible module in the project's other repositories.
3. An official project or vendor SDK.
4. An established open-source repository.
5. An established package or component.
6. An existing service or API.
7. A small adapter or integration code.
8. New implementation, only as the last resort.

When a complete, compatible project exists, it is the foundation. Repositories are not combined merely
because they are available.

### 3.3 Permitted new code

New code is allowed only when no suitable implementation exists, a small adapter is needed to connect
existing modules, a verified compatibility problem cannot be solved by configuration, or a specific
defect cannot be fixed through a supported mechanism. Before writing code, the agent records what was
searched, which candidates were evaluated, why each was rejected, why new code is necessary, and the
minimum implementation. Working modules are not replaced without measurable justification.

## 4. Architecture

### 4.1 Pipeline

User, then chat, then mission understanding, then task decomposition, then resource discovery, then
resource evaluation, then the assembly engine, then the execution runtime, then preview, then automated
testing, then the repair agent when needed, then integration, then final delivery.

### 4.2 Components and their reuse decisions

The full decision record, with licences and rejected candidates, is in `ARCHITECTURE.md`. Summary:

| Component | Decision today | Reused from |
| --- | --- | --- |
| Chat interface | Purpose-built, no framework | none (see ARCHITECTURE.md) |
| Coding agents | Adapters around each agent's own CLI, with a built-in fallback | OpenHands, Goose, OpenCode, JCode, ACP (adapters only) |
| Orchestration | Own scheduler over the dependency graph | LangGraph and Temporal were evaluated and rejected for a single container |
| Durable state | Atomic JSON snapshot, append-only event log, leases | Temporal and Redis rejected: they need extra servers |
| Discovery | Live calls to GitHub, npm, crates.io, MCP Registry and PyPI, plus a curated catalogue | Registries directly; Sourcegraph and Repomix are not yet called |
| Isolation | One git worktree and branch per task | Docker-in-Docker is not available in the container |
| Model access | One OpenAI-compatible adapter, set in Settings | Any compatible endpoint |
| Testing | `node:test` for the factory and generated projects | Playwright, Vitest and pytest are documented options, not installed |

### 4.3 Assembly versus blueprints: the current gap

Today the factory builds three fully wired reference blueprints: the task-management application
(`server/blueprints/taskflow/`), a workout and training log (`server/blueprints/fitness/`, matched in
Persian and English) and, for every request neither of them nor a provider covers, the general web
application (`server/blueprints/general/`). A request a blueprint covers is planned from it; a request
only a configured model endpoint can plan is planned through that endpoint; everything else is built as
the general web application — real, tested code whose domain is recorded in the report, never a BLOCKED
mission. No API key is needed for any of the three. The Assembly Engine described in section 3.5 of the
Master Prompt (clone an existing project, inspect it, install it, configure it, run it) exists for the
audit endpoint and the demo, and is not wired into missions. That is the largest open item and the core
of Code Studio.

### 4.4 Assembly Engine target design

The engine is a set of steps the scheduler runs on a task, using existing tools only:

1. Candidate selection from the research record, ranked by the reuse priority (3.2), with licence,
   maintenance, release history, known vulnerabilities and compatibility recorded for each.
2. Acquisition: `git clone` of the candidate at a pinned commit, or an install of a pinned package
   version, into the mission's workspace. The origin URL and commit are recorded.
3. Inspection: detection of the stack from its manifests (package.json, pyproject, Cargo.toml) and its
   README install instructions. Installation scripts are read before they run.
4. Installation and configuration: lockfile-based install, environment from Settings, branding through
   configuration files only.
5. Execution: the project's own build and start commands. Preview means the started application.
6. Validation: the candidate's own test suite plus the primary user flows as HTTP checks, with real exit
   codes.
7. Adaptation, only if needed: a minimal patch, produced by the repair procedure in section 4.6.

### 4.5 Nested modules

Modules call each other through documented interfaces (HTTP APIs, CLIs, SDKs, MCP tools) and not by
importing each other's source. The runtime must detect cycles, duplicate modules, version conflicts,
missing dependencies, incompatible interfaces and resource exhaustion. Today the planner produces module,
task and acceptance levels with file ownership, and the graph detects cycles and blocking. Calling
between separately assembled modules is not built.

### 4.6 Repair agent

A specialist, not the primary engine. Procedure, in order:

1. Reproduce the failure.
2. Identify the exact failing step.
3. Search for an existing fix or supported integration.
4. Try configuration or reuse first.
5. If needed, generate the smallest patch.
6. Run the relevant tests.
7. Verify that existing functionality still passes.
8. Save the repair evidence.

It must never rewrite a whole application to fix one feature. Today, failed tasks are retried by the
scheduler with the failure in their history. There is no separate repair role yet.

## 5. Requirement register

Each row states what is true of the code now. "Partial" means the mechanism exists but the requirement is
not met in full.

### 5.1 Product and interface

| ID | Requirement | Status | Evidence / gap |
| --- | --- | --- | --- |
| P1 | One chat, one message submits a mission | Implemented | `public/`, `POST /api/missions` |
| P2 | Mission status, current operation, progress | Implemented | mission bar, SSE stream |
| P3 | Discovered repositories shown to the user | Partial | research records exist; the chat does not yet list each discovered repository |
| P4 | Download and install progress shown | Not started | no download or install phase exists |
| P5 | Preview of the assembled application | Partial | boot smoke test only; no in-app preview of a running application |
| P6 | Test results and errors shown with recovery | Implemented | mission inspector, task evidence |
| P7 | Advanced details secondary and expandable | Implemented | sheets for mission, report, files, settings |
| P8 | Natural change requests ("change the colours") | Partial | a chat message resumes or extends a mission; no change-request workflow on delivered products |

### 5.2 Discovery and evaluation

| ID | Requirement | Status | Evidence / gap |
| --- | --- | --- | --- |
| D1 | Search GitHub, npm, crates.io, MCP Registry, PyPI | Implemented | `server/research.js` (`REGISTRIES`), results cached for 24 hours |
| D2 | Search GitLab and official SDK registries | Not started | not called |
| D3 | Search the project's own repositories first | Not started | research does not read sibling repositories |
| D4 | Licence classification (permissive, copyleft, unknown, review) | Implemented | `licenseRisk()` |
| D5 | Maintenance, release history, known vulnerabilities, dependency health | Not started | the record has stars and last push only; no vulnerability lookup |
| D6 | Build and test evidence for a candidate | Not started | candidates are not cloned or built during research |
| D7 | Recorded reason for every selection and rejection | Partial | selected items carry a reason; rejections are not recorded |
| D8 | Stars are a secondary signal only | Implemented | ranking uses stars for display; no selection uses them alone |
| D9 | Curated catalogue of known tools | Implemented | `CURATED` in `server/research.js` |
| D10 | Registry outage reported, never filled with invented results | Implemented | `errors` with the registry name |

### 5.3 Assembly and execution

| ID | Requirement | Status | Evidence / gap |
| --- | --- | --- | --- |
| A1 | Clone or download an existing implementation | Not started | no assembly of external repositories |
| A2 | Inspect a candidate's structure and install instructions | Not started | |
| A3 | Resolve dependencies and configure a candidate | Not started | |
| A4 | Execute a candidate and validate its behaviour | Not started | the generated blueprint is run; external candidates are not |
| A5 | Nested module execution with dependency resolution | Partial | planner and graph handle module dependencies; no runtime calls between modules |
| A6 | Cycle, duplicate, version-conflict and missing-dependency detection | Partial | cycle and missing-dependency checks in the graph; version conflicts not checked |
| A7 | Parallel execution of independent tasks | Implemented | scheduler with `concurrency`, verified in the suite |
| A8 | Isolated workspace per task (worktree or equivalent) | Implemented | `server/workspaces.js` |
| A9 | Workers never overwrite each other | Implemented | disjoint file ownership asserted by the suite, merges checked |
| A10 | Agent drivers for coding agents | Partial | adapters for OpenHands, Goose, OpenCode, JCode and ACP; only the built-in and provider drivers are exercised |
| A11 | Repair agent | Partial | retries with history; no repair role or minimal-patch procedure |

### 5.4 Persistence and recovery

| ID | Requirement | Status | Evidence / gap |
| --- | --- | --- | --- |
| R1 | Mission state survives refresh, restart and worker interruption | Implemented | atomic snapshot and event log in `server/store.js`; leases recovered on boot; store tests |
| R2 | Persisted mission record: request, graph, status, commits, tests, logs, checkpoints | Partial | request, graph, status, commits, tests, logs and history are stored; resource versions and checkpoints are not |
| R3 | Resume from the last valid checkpoint, not from the start | Implemented | tasks already completed are not re-run; in-flight tasks are re-queued |
| R4 | Retry only the failed task | Implemented | scheduler retry budget per task |
| R5 | Switch to an alternative tool or implementation after failure | Not started | the driver is fixed per mission |
| R6 | Provider interruption: save state, pause, resume | Partial | provider errors stop the mission as BLOCKED with the reason; resume is manual |

### 5.5 Security and supply chain

| ID | Requirement | Status | Evidence / gap |
| --- | --- | --- | --- |
| S1 | Licence verification | Partial | classification only; no licence file or header check of candidates |
| S2 | Dependency vulnerability check | Partial | the generated project's audit runs in verification; candidates are not audited |
| S3 | Repository provenance, version pinning, lockfiles | Partial | origin and version recorded for research results; no pinned clones yet |
| S4 | Secret scanning | Not started | |
| S5 | SBOM generation | Not started | |
| S6 | Sandboxed execution of untrusted code | Partial | agents write files in worktrees; the generated project runs only its own tests; there is no container sandbox |
| S7 | Install scripts inspected before running | Not started | no external install scripts run yet |
| S8 | Keys never logged or returned | Implemented | Settings keys are write-only |

### 5.6 Quality gates and evidence

| ID | Requirement | Status | Evidence / gap |
| --- | --- | --- | --- |
| Q1 | Task accepted only with file changes, passing tests, merge | Implemented | `server/scheduler.js`, `server/integrator.js` |
| Q2 | Mission verified only by real command exit codes | Implemented | `server/qa.js` |
| Q3 | Build, type check, unit, integration, E2E, API, security, regression gates | Partial | build, unit, integration and boot checks; no type check, no E2E, no regression suite across missions |
| Q4 | Existing tests preserved, never removed to pass | Implemented | rule enforced in the Repair section and in review |
| Q5 | Status vocabulary PASS, FAIL, BLOCKED, NOT TESTED | Partial | evidence is a boolean `verified` per task and per check (`scheduler.js`, `qa.js`, `report.js`); there is no NOT TESTED value, so an unexecuted item reads as "no". Add the four-value status to the report schema |

### 5.7 Git and delivery

| ID | Requirement | Status | Evidence / gap |
| --- | --- | --- | --- |
| G1 | Git is the source of truth; history preserved | Implemented | one repository per mission, commits per task |
| G2 | Never force-push, never edit main during development | Implemented | the factory works on a mission branch; the factory's own work is on `main` uncommitted |
| G3 | Every imported resource has origin and version recorded | Partial | research records origin and version; imports not yet made |
| G4 | Clean working tree at acceptance | NOT TESTED | the factory's own work is not yet committed |

### 5.8 Deployment

| ID | Requirement | Status | Evidence / gap |
| --- | --- | --- | --- |
| X1 | Target environment identified before changes | Not started | |
| X2 | Backups before changes | Not started | |
| X3 | Approval before production deployment | Implemented by policy | the factory never deploys; the user does it |
| X4 | Health endpoints verified on the live application | Partial | `/api/health` checked in the boot smoke test, locally only |
| X5 | Rollback readiness | Not started | |

## 6. Conflicts resolved in favour of the stricter rule

| Conflict | Resolution |
| --- | --- |
| The Master Prompt asks for Python or Rust choices to be evaluated; the addendum asks for the smallest runtime | Node.js stays. It is already in the container, the factory has zero runtime dependencies, and no candidate is smaller for this job |
| The Master Prompt says "use existing agents"; the addendum says "use the vibe agent only for repair" | Coding agents do the building through adapters; the repair procedure is a separate, narrower role (4.6) |
| The Master Prompt allows an orchestration engine if demonstrated; the addendum forbids custom workflow engines | The scheduler stays, because it is about 500 lines over the graph primitives and no candidate runs in one container. It is reviewed against this rule before any growth |
| The addendum's timing target (60 minutes) versus "do not fake completion" | The target is a budget. Work that does not finish in it stays open in this document, with a checkpoint, and is not reported as done |
| "Preview" in the Master Prompt means a report; the addendum requires a running application | A running application is required before any mission claims a preview. Until then P5 stays Partial |

## 7. Acceptance tests

Status after this change. No test below has been executed by this change: the work was documentation and
a register, and the execution environment has no shell to run the factory's suite. Each test lists the
evidence it needs.

| Test | Requirement | Status | Evidence needed |
| --- | --- | --- | --- |
| A. Repository discovery | Search real registries for a common application | NOT TESTED | a mission whose report lists GitHub and npm results with URLs |
| B. Reuse | Clone or install an existing implementation instead of generating one | NOT TESTED (not built, A1) | a candidate cloned at a pinned commit, its build passing |
| C. Nested modules | One module calls another through a documented interface | NOT TESTED (not built, A5) | an HTTP call from one assembled module to another, with its response |
| D. Preview | The assembled application starts and serves its primary page | NOT TESTED | the start command, a 200 response on its page, and a screenshot |
| E. Repair | A reproduced integration defect is fixed with the smallest patch | NOT TESTED (not built, A11) | the failing test, the patch diff, and the passing run |
| F. Persistence | A mission resumes from its checkpoint after a restart | NOT TESTED in the live container | a restart during a run and the resumed task list; store tests cover the mechanism only |
| G. Regression | A repair leaves previously passing tests passing | NOT TESTED | the suite before and after, with counts |
| H. AIGAMERIA | An audit and improvement mission on the correct repository | BLOCKED (section 9) | the repository is identified and reachable |
| I. Deployment | Readiness, backup, health checks, rollback | BLOCKED (not built, X1 to X5) | backup and rollback commands run, a live health check |

## 8. Active mission plan

Phases follow the Master Prompt (section 16) and this addendum (section 8 of the addendum). Each phase
exits only with the evidence named for it.

| Phase | Work | Exit evidence | State |
| --- | --- | --- | --- |
| 0. Audit | Read the factory, its docs, the project list, the AIGAMERIA candidates | Written audit in this document and `ARCHITECTURE.md` | Done for the factory; AIGAMERIA audit pending |
| 1. Blueprint | This document, a register with a status for each requirement, a link from the main README | `docs/CODE_STUDIO_BUSINESS_TECHNICAL_BLUEPRINT.md`, README link | Done with this change |
| 2. Research completion | D2, D3, D5, D6, D7: GitLab and SDK registries, the project's own repositories, maintenance and vulnerability fields, recorded rejections | Research records for a sample request, with each rejection and its reason | Not started |
| 3. Acquisition | A1 to A3: pinned clone or install, stack detection, install-script inspection, origin and version recorded | A cloned candidate with its commit hash, install log and exit code | Not started |
| 4. Execution and preview | A4, P5, X4 locally: start the candidate, check its primary page and API | A 200 response, the start log, and a screenshot in the chat | Not started |
| 5. Nested modules | A5, A6: one module calling another over HTTP, version and interface checks | A cross-module request and its response in the evidence | Not started |
| 6. Repair | A11, Test E: the repair procedure with a minimal-patch rule and a regression check | Test E and G evidence | Not started |
| 7. Security | S1 to S7 with existing tools where available: a licence scan, an audit, a secret scan, an SBOM | Scanner output with exit codes | Not started |
| 8. Persistence | Test F in the live container, including a deliberate interruption | Resumed task list after restart | Not started |
| 9. AIGAMERIA | Section 9 | Benchmark report with PASS, FAIL, BLOCKED and NOT TESTED per item | BLOCKED until the repository is confirmed |
| 10. Deployment | Section 10, only with authorisation | Backup, health check and rollback evidence | Not started |

Phase 2 is the next code change, because it makes discovery real for any request, which the other
phases depend on.

## 9. AIGAMERIA benchmark

AIGAMERIA is the first major real-world benchmark. The mission is to complete the existing product, not
rebuild it.

Identification comes first. The project list on this device shows several AIGAMERIA-related folders:
"AIGAMERIA Hub" (a plain folder holding repositories), "Aigameria-chatbot", "aigameria--backend-v2" and
"Aigameria-matches-". The addendum warns against confusing AIGAMERIA-Hub with Aigeria-v3-ui or AIPETROS.
The correct repository and its deployment target must be confirmed by the user before any change is made.

Areas to audit, in the order of the addendum: frontend, UI and UX, backend, API integration, the AI core,
agent integration, the social phone, profile and account features, database, authentication, deployment
and production stability.

Benchmark measurements, recorded in the mission report: problems found; ready-made resources found;
existing features reused; new code written; defects fixed; build results; test results; remaining issues;
deployment readiness. A claim of "all fixed" requires evidence for every acceptance requirement. Without
that evidence the report says NOT TESTED or BLOCKED.

## 10. Deployment rules

Deployment is automated up to the point of production. The factory identifies the target, inspects the
existing deployment configuration, backs up relevant files and data, builds, runs the acceptance tests,
prepares the deployment, and then stops for approval. After approval it deploys with the existing
infrastructure, checks health endpoints and important user flows on the live application, inspects the
server logs, and confirms rollback is ready. A successful deploy command is not evidence on its own.

The factory never deletes production data, never replaces a live application without authorisation,
never pushes to `main` without authorisation, and never uses a paid service without approval.

## 11. Honest limits

- The factory builds one reference blueprint end to end. Other requests are assembled only when a
  provider is configured, and that path is not yet a true assembly of external repositories.
- Discovery calls real registries, but does not clone, install or run what it finds.
- Preview, nested modules, repair and deployment are not built as described in sections 4.4 to 4.6 and 10.
- No acceptance test in section 7 has been executed by this change.
- The Master Prompt's 60-minute initial build target is not met by this change. This change is the
  blueprint and the register; the build target is measured on the phases in section 8.
