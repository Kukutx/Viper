# DevMate Agent Instructions

## Environment

- Windows native + PowerShell.
- Use PowerShell-compatible commands.
- Do not use bash/Linux commands unless explicitly requested.

## Coding Style

- Make surgical, minimal changes.
- Do not refactor unrelated code.
- Match the existing project style.
- Prefer simple solutions over abstractions.
- Ask before adding new production dependencies.

## Verification

- After code changes, run the smallest relevant check first.
- For this VS Code extension, prefer:
  - `npm run lint`
  - `npm run check`
  - `npm run test:unit`
  - `npm run test:vscode-host` (opens real VS Code windows; when the VS Code host changed)
  - `npm run candidate`
  - `npm run smoke:runtime`
  - `npm run package:vsix`

## Working in this repository

- DevMate is the `devmate/` folder of the Kukutx/Viper monorepo. Its workflows are `.github/workflows/devmate*.yml` at the monorepo root; the root `manifest.json` and `versions.json` are the copies Obsidian reads, kept equal to the ones here by `node ../tools/obsidian-manifest.mjs --write`. Release tags stay the bare version.
- DevMate 4 is the only architecture. Never add fallback, migration or compatibility code for 3.x state, configuration or APIs.
- Runtime source lives in `runtime/` (engines in `runtime/engines/`, process and policy helpers in `runtime/platform/`); hosts in `vscode-host/` and `obsidian-plugin/`; the MCP App UI in `workbench/`.
- Every operation is defined once, in `runtime/operations/`, and registered with the registry in `runtime/service.mjs`, which authorizes every call. MCP, the CLI and the workbench reach it from there. Add a tool there, not in a host.
- The connector tools on the Mesh port (`runtime/mesh/connector-tools.mjs`) are the one dispatch that does not go through the registry of `runtime/service.mjs`: they call the Mesh core only and reach no DevMate operation.
- Prefer official SDKs and protocols over hand-written equivalents.
- Review your diff before finishing substantive code changes.
- Stay on the current branch. Do not create branches or pull requests unless the user asks.
- Owner-approved version: 4.2.0. On 2026-11-29 the owner told the integrator "行 你自己按照推荐来 然后把所有能方便 增强 完善 的都做了 包括devmate 让其更好 更能解决痛点和简单容易上手 避免 以后新电脑 或者新用户难用" ("fine, go by your recommendation, and do everything that makes it easier, stronger and more complete, DevMate included: better, solving the pain points, simple and easy to start with, so that a new computer or a new user does not find it hard"), and, told that 4.2.0 would be released, "继续按照你的推荐完成吧加油" ("go on and finish it as you recommend"); the integrator set 4.2.0 by that recommendation. The version number changes only when the owner says so, and this line changes with it, by the owner's word alone. Never raise it, tag, push or publish on your own: finish the work in local commits and release once, with the owner's approval. Every release costs CI runs, store publishes and updates on installed copies.

## Safety

- Never touch secrets, env files, or unrelated config unless requested.
- DevMate has one owner per installation (every person who installs it is the owner of their own) and no other identity: never add members, caller roles or per-project grants. Every caller proves who it is, on this computer's port as on a public one: the owner key (the command line and DevMate's own hosts), the credential of an MCP client (`devmate client add`, one per client, revocable), the owner's OAuth sign-in, or the key in a public address without sign-in. Reaching a port proves nothing: other accounts of the same computer reach loopback too (a coding agent's sandbox users, a container, a program behind a local proxy). Never bring back "no credential means the owner", on any port. `auth.mode: none` stays the default for a public route: it means the key in the address protects it, not that whoever arrives is the owner.
- Do not reintroduce retired personal task tools or team-specific work-session APIs.
- What is shared and how far (project access, credential-file protection, a folder taken out of sharing) is decided by the owner at their computer. Keep it so: a caller on the MCP surface may narrow these, never widen them, and may never answer an agent's approval or question. The only exception is the full access profile (`access.update`), which the owner alone switches on, at their computer; never make it the default or reachable through MCP. Full access is the owner's only. A `devmate` command that a connected client or a delegated agent starts through DevMate's shell tool carries the `DEVMATE_CLIENT_COMMAND` marker and is that client, not the owner at the computer. A command a coding agent's own sandbox runs as another account (Codex's elevated sandbox on Windows) cannot read the owner key in the instance directory, so it reaches no runtime as the owner; one that runs as the owner's own account (an unelevated sandbox, WSL, the sandbox of Linux and macOS) can, and is outside what DevMate keeps apart (SECURITY.md).
- Handing a task to a coding agent spends the owner's subscription with that agent. By default the owner confirms it first, at their computer (`devmate delegation ask`), and that holds in both access profiles: full access does not let a caller on the MCP surface answer this confirmation or change the setting. Never make `allow` the default, and never make the setting changeable through MCP.
