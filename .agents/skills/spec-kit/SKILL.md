---
name: spec-kit
description: GitHub Spec Kit's spec-driven development process, vendored verbatim - constitution, specify, clarify, plan, tasks, implement, converge, analyze and checklist, plus the bug-fix and idea-assessment extensions. Use when the user wants to build a feature from a written specification, plan before coding, break a spec into tasks, fix a bug through assess/fix/test reports, decide whether an idea is worth building, or names a `speckit-*` command.
metadata:
  internal: true
---

# Spec Kit

The processes of [github/spec-kit](https://github.com/github/spec-kit) (MIT),
vendored unmodified in this folder: define what to build and why, turn the
specification into a plan and tasks, then implement it and converge.

Three independent entry points, not mandatory phases:

| What the user needs | Steps, in order | Outcome |
| --- | --- | --- |
| Build a feature or app | `constitution` once per project, then `specify`, `clarify`, `plan`, `tasks`, `implement`, `converge` | A specification carried through plan, tasks and code |
| Diagnose and repair broken behavior | `bug/assess`, `bug/fix`, `bug/test` | An assessed cause, a scoped fix, recorded verification |
| Decide whether an idea deserves investment | `assess/intake`, `assess/research`, `assess/define`, `assess/shape`, `assess/decide` | An evidence-backed go, needs-clarification or kill |

Run one step at a time and review its result before the next. Repeat
`implement` and `converge` until convergence reports `Converged`.

## Running it here

The `specify` CLI is not installed on this device and there is no shell, so
nothing is generated for you: read the vendored step and do what it says with
the repository's own files. Four substitutions:

| In the vendored step | Here |
| --- | --- |
| the `scripts:` frontmatter, `{SCRIPT}`, `resolve-template` | read `templates/<name>.md` in this folder as the template (no preset layers to compose) |
| `__SPECKIT_COMMAND_SPECIFY__` and friends | the sibling step in `commands/<name>.md` |
| `before_*` / `after_*` hooks in `.specify/extensions.yml` | only when the repository has that file; otherwise skip silently |
| `$ARGUMENTS` | what the user wrote with the command |

The steps mention git branch creation through the git extension. Here you
create or switch a branch only when the user asks, as this project's git rules
say; a spec directory is never named after a branch.

## Where the artifacts go

`.specify/` and `specs/` belong to the repository being built, never to the
workspace root, because every project here is its own git repository:

```
<repo>/
  .specify/memory/constitution.md      the project's principles and governance
  .specify/feature.json                { "feature_directory": "specs/003-user-auth" }
  specs/003-user-auth/
    spec.md                            what and why, testable, no tech stack
    plan.md                            stack, architecture, phases
    tasks.md                           the numbered task list that implement follows
    checklists/requirements.md          the spec quality checklist
```

The bug and assessment extensions keep their reports under `.specify/bugs/<slug>/`
and `.specify/assessments/<slug>/`, named as their step says; the final verdict
is `verified`, `partial` or `failed` for a bug, `go`, `needs-clarification` or
`kill` for an idea.

## Files

| Path | What it is |
| --- | --- |
| `commands/constitution.md` | the project constitution, once per project |
| `commands/specify.md` | the feature specification and its quality checklist |
| `commands/clarify.md` | resolves the `[NEEDS CLARIFICATION]` markers |
| `commands/plan.md` | the technical plan from the spec |
| `commands/tasks.md` | the task list from the plan |
| `commands/implement.md` | executes the tasks |
| `commands/converge.md` | closes the gap between spec and code |
| `commands/analyze.md` | consistency analysis across spec, plan and tasks |
| `commands/checklist.md` | a requirements checklist for one area |
| `templates/` | the five document templates the steps fill in |
| `extensions/bug/commands/` | `assess`, `fix`, `test` |
| `extensions/assess/commands/` | `intake`, `research`, `define`, `shape`, `decide` |

`README.md` beside this file records what was vendored, from which commit, and
what was left out. Both the core steps and the extensions' are the upstream
files byte for byte: do not edit them, re-vendor instead. The methodology itself
is in the upstream repository's `spec-driven.md` and its docs site.
