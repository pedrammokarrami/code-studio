# Memory architecture

## What exists today

| Kind | Where | Scope | Survives |
| --- | --- | --- | --- |
| Mission snapshot | `data/missions/<id>/mission.json` | one mission | until the container's data dir is reset |
| Event log | `data/missions/<id>/events.jsonl` | one mission | same |
| Venture record | `mission.venture` (inside the snapshot) | one mission | same |
| Clarify record | `mission.clarify` | one mission | same |
| Learning store | `data/learning/aigameria-site.json` | site tasks only | same |
| Settings | `data/settings.json` + environment | instance | environment survives a publish |

The Venture Brain adds the first structured *decision* record: goal, evidence with links, seven
scores with facts, differentiation, pushback and the founder's approval answer. It is written
before anything is planned and never overwritten afterwards (the approval decision is the only
field added later).

## Target memory model (PHASE 9 of the mission)

Six kinds, each with provenance (which mission, which source, which event), a confidence and a
history; isolated per project; injected into prompts as a compact summary, never raw history:

```
data/memory/
  founder.json      vision, preferences, constraints, decisions confirmed by the founder
  venture.json      markets, customers, competitors, opportunities, business models
  product.json      requirements, features, product decisions, changes
  engineering.json  architecture, technology choices, dependencies, technical decisions
  execution.json    tasks, tests, failures, commits, progress
  learning.json     past mistakes, what worked, lessons
```

Every record looks like:

```json
{
  "id": "mem_…",
  "kind": "venture",
  "project": "mission-id-or-project-id",
  "fact": "…",
  "source": { "mission": "msn_…", "event": "venture", "url": "https://…" },
  "confidence": 0.8,
  "recordedAt": "ISO",
  "history": [{ "at": "ISO", "change": "created|superseded", "note": "…" }]
}
```

## Rules

- **Nothing is replaced silently.** A newer fact supersedes an older one by appending to its
  history; the old value stays retrievable.
- **Unknown stays unknown.** A claim from a model without a source is stored with low confidence
  and marked as such.
- **Isolation.** A mission only reads its own memory plus the project it belongs to; a site mission
  for `aigameria.com` never mixes with a user's shop mission.
- **Summary, not dump.** Before a model call, the engine builds a short digest (founder
  preferences + relevant decisions for this kind of request), capped in size.
- **The founder decides direction.** A stored "decision" is only a direction after the founder
  accepted it (the Venture approval is the first example: `approval.decision === 'accept'`).

## What the Venture Brain already contributes to memory

For the first time a mission remembers *why*: the real goal, the evidence it was judged on, the
scores, the alternatives and the founder's choice. When the memory engine arrives, these records
move under `venture.json` with `project = mission id`, and the founder's repeated ideas can be
compared with earlier verdicts.
