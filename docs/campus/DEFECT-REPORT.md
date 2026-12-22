# Startup Campus — Defect and Limitation Report

**Current verdict: PARTIAL** — no real Chromium acceptance run has completed
on this QA branch yet. This file is replaced by
`scripts/campus-acceptance.mjs` with the real defects and limits it finds.

## Known limits before the run

| Status | Severity | Area | Detail |
| --- | --- | --- | --- |
| PARTIAL | medium | New campus modules | The QA branch is based on `07d852a` before the architecture, 3D-assets, interactions, digital-employee and visual-design branches are integrated. Their absence is reported PARTIAL, never claimed as passing; `--require-campus` turns it into FAIL on the integration branch. |
| PARTIAL | medium | Browser evidence | The Playwright run needs a Chromium with SwiftShader. It has not run on this branch yet; the workflow will write the real report, screenshots and log. |
| Limit | low | Software WebGL | Headless Chromium uses SwiftShader, not a hardware GPU. Frame numbers from this run are not a device GPU benchmark; existing physical-device evidence stays in `evidence/room-aaa/`. |
| Limit | low | Touch emulation | iPhone, iPad and Android are real viewports with touch enabled, not physical devices. Physical-device validation remains the documented limitation already in the repository. |
| Design | none | Locked rooms | A department without real work is dark and empty by design; opening its room sheet and saying no output exists is correct, not a missing interaction. |
| Design | none | Real data only | A room with no actors or artifacts has no actor/artifact button to press. The acceptance report says what was exercised; it never invents a control. |

## Defect policy

- A defect is recorded only from a real browser run or a real failing check.
- This QA branch does not fix production defects; it reports them with exact
  check names, details and evidence paths.
- A decorative-only implementation is reported as a failure of the interaction
  criterion when its button does nothing.
- A missing module is PARTIAL on the QA branch and FAIL on the integration
  branch when `--require-campus` is used.

The real run replaces this file and writes `evidence/campus/defects.json`.
