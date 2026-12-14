# spec-kit (vendored)

[github/spec-kit](https://github.com/github/spec-kit): Spec Kit gives a coding
agent structured processes, reusable templates and documented outcomes. This
folder is a copy of its process definitions, taken so the same workflow can run
here without the `specify` CLI.

- Source: https://github.com/github/spec-kit, branch `main`, commit
  `425e9b14305d3e19547f36b9371c849c96fe6a74`.
- Licence: MIT, see [LICENSE](LICENSE) in this folder.
- Taken unmodified: `templates/commands/*.md` as `commands/`,
  `templates/*-template.md` as `templates/`,
  `extensions/bug/commands/*.md` and `extensions/assess/commands/*.md` under
  `extensions/`. `SKILL.md` is the only file written here.

Not taken, because they need the CLI, a shell or a network catalog: the
`specify` CLI itself, `scripts/` (the template and branch resolvers), the
preset, workflow, workflow-step and bundle engines, the extension and preset
catalogs, and the agent integration wiring that turns a command into a slash
command. `SKILL.md` says what replaces each of them here.

To update: download the same paths from the upstream commit, and change the
commit in this file and in the project README that lists this pack.
