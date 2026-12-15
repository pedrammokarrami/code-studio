# Security baseline

What the repository protects today, what it does not, and the rules the mission's new engines must
keep.

## What is already in place

- **Keys are write-only.** `GET /api/settings` never returns the provider API key or the SSH
  password (the client sends them with `PUT`; the server keeps them server-side). The README
  states this contract.
- **Secrets never go into argv.** `sshpass` reads the password from the environment
  (`SSHPASS`), documented in the Dockerfile comment and `server/remote/ssh.js`.
- **Path confinement.** `safeJoin(dir, relative)` refuses paths that escape the workspace
  (`workspaces.js`, `tools.js`, preview static serving). Remote patch paths are explicit.
- **Tool run limits.** `POST /api/tools/run` only runs the six carried Replica tools, refuses
  absolute paths and any path that climbs out of the project; the tool's own exit code and output
  are the evidence.
- **Shell-free tool invocation.** `runCommand` spawns argv directly (no shell string), and child
  `node --test` runs drop `NODE_TEST_CONTEXT` so a nested runner cannot be mistaken for a TAP
  child.
- **Remote work has a repair loop with limits** (`server/remote/repair-loop.js`), and the site
  planner scopes commands to explicit ids and checks.
- **The preview proxy strips frame guards** (`x-frame-options`, `content-security-policy`) only for
  responses it forwards inside `/preview/<mission>/`, and rewrites links and redirects so the
  framed site cannot silently leave the preview.
- **The generated site** escapes its own text (the name is stripped of quotes and markup
  characters before it reaches the page or the server's strings), calls no third-party script
  except Google Fonts, and stores its cart in the browser only.

## What is not protected yet

1. **No authentication on the app's HTTP API.** Anyone with the preview link can create missions,
   send messages, read missions, run tools and call `/api/remote/*`. The link is private by
   obscurity, not by auth.
2. **The container's data directory is ephemeral and unencrypted** (plain JSON snapshots on disk).
3. **Remote SSH session** is a stored password or key that the server will use for any site task
   and any `/api/remote/run` call from the API — a powerful endpoint behind no auth.
4. **No rate limiting** on mission creation, chat messages or provider calls.
5. **Provider prompts** send mission text and answers verbatim; there is no redaction pass for
   values that look like secrets.
6. **The auditor / quality engines (new)** will read artefacts and run checks; they must not get
   more authority than the executor they audit.

## Rules the coming phases must keep

- Never log a secret (provider key, SSH password, Telegram token). Agent runs record model name and
  cost, never the request's credentials.
- No paid call or external side effect (publish, message, spend) without the founder's configured
  approval — the route is checked at the point of action, not in a prompt.
- Every model call goes through the validation layer (`completeJson` schema checks) before its
  result is used to write files or run commands.
- Untrusted code (generated projects, tool commands) runs inside the workspace boundary; paths are
  confined; commands are argv arrays.
- A migration of stored data (settings, memory, mission snapshots) is versioned so old snapshots
  still load.
