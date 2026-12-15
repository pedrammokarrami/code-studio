# Security model

Baseline: `docs/audit/SECURITY_BASELINE.md`. This file states the model the new engines must keep.

## Trust boundaries

1. **The founder** — the only principal who may change the vision, approve a direction change,
   spend money, publish, or send external messages.
2. **The factory process** — trusted to read the request, call public sources, write inside the
   mission workspace and store mission data.
3. **Public sources** — untrusted input: GitHub, npm, Hacker News and Wikipedia responses are data,
   never instructions. Titles, descriptions and extracts are quoted as evidence and truncated; they
   are not executed and not used to drive file paths or commands.
4. **A configured model endpoint** — untrusted output: its text is validated (length, shape) and
   only used for narrative fields (`goal`, `differentiation`, `reasons`, `proposal`). It never sets
   a score, never changes `approval.decision`, never writes a file.
5. **Generated projects** — built inside their own mission workspace; the preview serves them from
   inside `/preview/<mission>/`.

## Rules added by the Venture Brain

- **No vision change without approval.** The Venture Brain may propose a differentiated direction;
  planning only receives it (`ventureBrief`) when `approval.decision === 'accept'`, set from the
  founder's own message through `readApprovalDecision`. Ambiguous replies keep the original idea.
- **Scores are computed, not generated.** `scoreOpportunity` is a pure function over evidence
  facts; a model call cannot supply numbers.
- **Evidence is honest.** A source that fails is stored `{ ok: false, error }` and the chat says it
  was unreachable; nothing is filled in from memory.
- **Public requests carry no secrets.** Search terms come from the request and the blueprint
  vocabulary; the GitHub token (when present) is sent only as an `Authorization` header to
  `api.github.com`, never in a query string and never to another host.
- **Timeouts and size limits.** Every source call has a 6.5 s timeout; all four run in parallel;
  stored items are capped (5 items per source, 160–300 char fields).
- **Model calls stay bounded.** `maxTokens: 900`, 45 s timeout, schema-checked JSON, failure
  recorded — the mission continues with factory-written text.

## Still open from the baseline (not this phase's scope)

- No authentication on the HTTP API (anyone with the preview link can talk to it).
- No rate limiting on mission creation or provider calls.
- Container data is ephemeral and plain JSON on disk.
- The remote SSH session is a stored credential usable by `/api/remote/*` without auth.

These stay listed in `docs/audit/SECURITY_BASELINE.md` and must be closed before any public
deployment.
