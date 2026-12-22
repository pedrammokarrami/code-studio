# Startup Campus — Department Workflows

This document defines how the thirteen rooms of the Startup Campus work
together. A workflow is a real handoff the factory already records: a task's
dependency, an artifact it wrote, an approval the founder answers, or a phase
change in the mission snapshot. Nothing below invents a second queue.

## 1. The main company workflow

```
Founder request
  │
  ▼
strategy ── goal, budget ──► research ── sources ──► strategy
  │                              │
  │                              ▼
  ├──────────────────────────► product ── specification ──► engineering
  │                              │                           │
  │                              ├── journeys ──► design ──► engineering
  │                              │                           │
  │                              └── scope ──► operations ◄── tested build
  │                                                           │
  │                                                           ▼
  └────────────────────────── report ◄── mission report ◄── verify ── audit
```

A mission moves through `intake → venture → interview → pathways → spec →
probes → plan → research → build → integrate → verify → audit → report`. Each
phase opens the room of the department that really produced its output.

## 2. Handoff matrix

| From | To | What is handed over | Real record |
| --- | --- | --- | --- |
| strategy | research | goal, budget, open questions | `mission.venture.goal`, `mission.spec` |
| strategy | product | chosen direction, scope | `mission.pathways.judge.winner` |
| strategy | finance | budget and cost cap | `mission.venture.scores` |
| strategy | every department | priorities and the mission brief | `mission.prompt` |
| research | product | market evidence, competitor map | `mission.research.findings` |
| research | strategy | sourced evidence and pushback | `mission.venture.evidence` |
| research | marketing | positioning evidence | `mission.research.selected` |
| product | engineering | buildable specification | `mission.spec` |
| product | design | journeys, states and acceptance criteria | `mission.spec.journeys`, `mission.spec.ux` |
| product | operations | scope and acceptance count | `mission.spec.acceptance` |
| engineering | operations | tested build and verification checks | task `evidence`, `mission.verification` |
| engineering | data | event schema and instrumentation | `mission.spec.dataModel` |
| engineering | design | components and interface implementation | task files |
| design | engineering | design system and accessible components | design artifacts |
| design | marketing | brand assets and interface screens | design artifacts |
| marketing | sales | qualified leads | campaign/landing artifacts |
| marketing | research | campaign insight | campaign artifacts |
| sales | finance | pipeline and pricing conversations | quote/lead artifacts |
| sales | support | customer commitments | contract/quote artifacts |
| finance | strategy | unit economics and cost evidence | financial model |
| finance | sales | pricing table | pricing artifacts |
| legal | engineering | privacy, consent and licence requirements | `mission.spec.security` |
| legal | marketing | consent copy and terms | policy artifacts |
| legal | operations | policy and obligations | licence record |
| support | product | ticket trends and customer feedback | support artifacts |
| support | research | recurring feedback themes | support artifacts |
| operations | strategy | delivery plan and risks | `mission.report` |
| operations | support | runbook and live checks | verification artifacts |
| creative | design | brand assets, moodboards | creative artifacts |
| creative | marketing | campaign assets, video, deck | creative artifacts |
| data | product | metrics and funnel | dashboard artifacts |
| data | engineering | event schema and instrumentation | `mission.spec.dataModel` |
| data | strategy | dashboards and KPI evidence | dashboard artifacts |

## 3. Approval gates

Approvals are the founder's real decisions and are never simulated:

| Gate | Room that waits | Real field | The founder's choice |
| --- | --- | --- | --- |
| Venture direction | `strategy` | `mission.venture.approval` | keep the founder's idea or build the differentiated option |
| Founder interview | `strategy` | `mission.interview.current` | answer the current question or choose a suggested option |
| Clarification | `strategy` | `mission.clarify.questions` | answer the clarification questions |
| Paused/blocked mission | `operations` | `mission.status` | continue or retry |
| Built project preview | `operations` | `mission.report` | open the preview |

The strategy head leaves the room for the founder's desk when the mission waits
on a blocking approval; the operations head does the same for a paused or
blocked mission. Every other room stays in its own place.

## 4. Artifacts and files

| Department | Virtual record | Real files |
| --- | --- | --- |
| strategy | `venture`, `pathways`, `audit`, `report` | `report.md` |
| research | `research` | task evidence files |
| product | `spec` | task evidence files |
| engineering | `probes`, `verification` | source, test and evidence files |
| design | none of its own | design files from tasks |
| marketing | none of its own | landing/campaign files |
| sales | none of its own | quote/lead files |
| finance | none of its own | pricing/model files |
| legal | none of its own | policy/licence files |
| support | none of its own | help/reply files |
| operations | `verification`, `report` | runbook and check files |
| creative | none of its own | image/video/deck files |
| data | none of its own | schema/dashboard files |

A virtual record opens from the mission snapshot through the same inspector the
chat uses. A real file opens only through
`GET /api/missions/<id>/file?path=…`; a missing file is shown as missing.

## 5. Task dependencies and deliveries

A task that declares `deps` on another task creates a real parcel only while
the dependency is `COMPLETED` and the dependent task is still open. The parcel
travels from the dependency's department door to the dependent task's door.
When the dependent task ends, the parcel disappears. This is the physical form
of the matrix above and is already implemented by `buildWorld`.

## 6. Employee behaviour contract

- A department head stands behind the desks when the room has real work.
- An employee sits at a desk of its own room while its task is running.
- An employee stands idle when its task is completed.
- An employee turns red when a task fails or blocks.
- A department with no output stays dark and nobody stands in it.
- When the journal is disconnected, every monitor says offline and nobody
  pretends to work.

Idle employees may perform a deterministic local break walk to the room's own
doorway and back only while the mission is running, on medium/high tiers and
without reduced motion. The walk never changes the mission state, never leaves
the room and never replaces a real task-driven movement.

## 7. Room-specific interaction map

Each room exposes the same four station families through different equipment:

| Room | Workstations | Meeting | Equipment | Information display |
| --- | --- | --- | --- | --- |
| `strategy` | leadership desks | decision table | strategy board | sign above door |
| `research` | research desks | source bench | market board | sign above door |
| `product` | product desks | prototype bench | specification board | sign above door |
| `engineering` | engineering desks | test bench | build rack | sign above door |
| `design` | design desks | drafting table | design system board | sign above door |
| `marketing` | marketing desks | campaign camera | campaign board | sign above door |
| `sales` | sales desks | CRM terminal | pipeline board | sign above door |
| `finance` | finance desks | ledger cabinet | finance board | sign above door |
| `legal` | legal desks | filing cabinet | compliance board | sign above door |
| `support` | support desks | headset station | triage board | sign above door |
| `operations` | operations desks | planning stand | operations board | sign above door |
| `creative` | creative desks | studio softbox | creative board | sign above door |
| `data` | data desks | data rack | metrics board | sign above door |

Every station opens a real panel built from the mission's own room, actor,
artifact, approval and activity records. No station has a decorative-only
button.
