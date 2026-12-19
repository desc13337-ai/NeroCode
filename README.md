# NeroCode

A desktop workspace for coding with AI. Open a local folder, discuss a change with an agent, inspect the files and run your tests in one window.

[Windows x64 download](https://github.com/desc13337-ai/NeroCode/releases/latest) · [Build from source](#development) · [MIT license](LICENSE)

![NeroCode workspace](docs/screenshots/home.png)

## Who built it

- **[@desc13337-ai](https://github.com/desc13337-ai)** — project owner, product direction, visual references and feedback.
- **ChatGPT (Codex)** — AI assistance with implementation, interface refinement, testing, packaging and documentation.
- **[CrabCode](https://github.com/csanelo/Crab-Code-IDE) by csanelo and contributors** — original MIT-licensed codebase. NeroCode is derived from CrabCode 0.3.4. The editor, agent runtime, terminal, browser and extension system come from that project. The original copyright notice is preserved in [LICENSE](LICENSE).

NeroCode is an independent project with no official affiliation to OpenAI or CrabCode.

## What's new in 0.3.6

- Sign in with multiple ChatGPT accounts via Codex CLI. On Windows, install it with `npm install -g @openai/codex`, then use **Settings → Providers → OpenAI · ChatGPT** for each account.
- Check response times for one model or a provider's entire list. Each check uses real model quota. Right-click a model to rename it.
- Edit sent messages, browse recent chats and restore closed or deleted chats for 14 days in **Settings → General**.
- Configure automatic retries, plan checks, final-only replies and a collapsible activity log.
- Browse compatible plugins from GitHub and enjoy faster sidebar updates.

## Quick start

1. Download **NeroCode-0.3.6-windows-x64.zip** from [Releases](https://github.com/desc13337-ai/NeroCode/releases/latest). The Windows build is unsigned.
2. Extract the entire archive and run **NeroCode.exe**. Keep the adjacent DLLs and resources together.
3. Choose a character and optionally enter your name. Open **Settings → Providers** to configure your model.
4. Use the folder button next to **Projects** in the sidebar to open a folder. The top-right panel icon opens Files, Browser or Terminal.

## Overview

NeroCode adds a redesigned dark workspace, project-grouped chat history, a project gallery, onboarding and eight selectable characters. The character changes the appearance of agent messages. The provider determines which model answers.

**Cowork** stores tasks per project. Choose a Planner, Developer or Reviewer role and send one task at a time to the active chat. Review the result and mark it complete manually. Automatic updates from the upstream project are disabled.

| Agent settings | Cowork | Plugins and Files |
| --- | --- | --- |
| ![Agents](docs/screenshots/agents.png) | ![Cowork](docs/screenshots/cowork.png) | ![Plugins](docs/screenshots/plugins.png) |

## Workspace controls

- Open the paperclip menu to configure Web, Skills, Plugins and MCP for the current conversation. Changes apply to the next request and persist with that conversation. A globally disabled plugin or server must first be enabled in Settings or Plugins.
- These choices filter registered tools and commands. They do not revoke filesystem or terminal access, erase earlier messages or interrupt a request already running.
- The provider dialog floats over the workspace. Its form scrolls independently on smaller displays. Press Escape to return to Settings.

- Drag projects or chats to reorder them. Pinned chats stay above unpinned chats. Click the active folder to collapse it. Hidden projects can be opened again from Projects.
- Use the context menu or Ctrl+M to rename a project, chat or focused editor tab. An editor tab alias leaves the file on disk unchanged.
- Click the × beside a chat to close it. Reopen it from the closed list under its project. Delete is a separate action.
- In Settings → Providers, drag connected providers by the grip. Edit a connection to add or reorder models and promote a model to the default.
- In Settings → Skills, add a global Markdown skill. Skills sync to local projects. Settings → MCP accepts stdio, HTTP and SSE servers. New servers are disabled until you enable them.
- Plugins → Market → NeroCode includes five bundled command plugins for testing, release notes, documentation, code review and project mapping. Installation works offline. Running a command uses the selected model. Community opens the remote catalog and links to GitHub for discovery.

## Core capabilities

| Area                  | Capability                                                                                          |
| --------------------- | --------------------------------------------------------------------------------------------------- |
| Development workspace | Monaco editor, tabs, file tree, search, diagnostics, and pending-change review                      |
| Project operations    | File creation and editing, structured patches, command execution, and repository-aware navigation   |
| Integrated tools      | Terminal sessions, browser inspection, GitHub workflows, Git operations, and SSH projects           |
| AI runtime            | Streaming conversations, tool execution, project context, persistent sessions, and model switching  |
| Extensibility         | Skills, specialist agents, plugins, hooks, MCP servers, language servers, themes, and output styles |
| Desktop delivery      | Native packages for Windows x64, Linux x64, and macOS ARM64                                         |

## Agent runtime

The NeroCode agent operates inside the active project and follows a controlled execution cycle:

1. It collects the user request, project state, relevant files, diagnostics, and conversation context.
2. It selects a model and the tools required for the task.
3. It reads, searches, edits, or executes commands within the current access policy.
4. It streams progress and tool activity to the interface.
5. It presents file changes for review and preserves session context for follow-up work.

For larger repositories, the agent uses targeted search, file working memory, context-budget tracking, conversation persistence, and incremental edits instead of loading the entire project into one prompt. Language-server diagnostics, terminal output, browser captures, and repository state can be incorporated when they are relevant.

### Operating modes

| Mode    | Policy                                                                        |
| ------- | ----------------------------------------------------------------------------- |
| `Agent` | Uses available tools and applies changes within the active project policy.    |
| `Plan`  | Inspects the project with read-only tools and returns an implementation plan. |
| `Ask`   | Uses available tools but requests approval before each mutating operation.    |

Native desktop control is currently available on Windows. Editor, terminal, browser, SSH, MCP, and project tools remain available on supported desktop platforms.

## Agents

NeroCode supports a primary coding agent and focused plugin-defined agents. A specialist agent can define its own role, instructions, model preference, and allowed tool set. This separates tasks such as code review, release preparation, testing, or repository analysis from the main conversation while keeping execution policy under application control.

Agent definitions use Markdown with frontmatter and are discovered from a plugin's `agents/` directory. The main runtime validates tool access before execution and returns subagent results to the active session.

## Skills

Skills are reusable instruction packages selected by the agent when their description matches the task. Project skills are stored at `.crab/skills/<name>/SKILL.md`. `SKILL.md` is the entry point, and the same directory may contain supporting scripts, references, templates, or assets.

To add a skill, ask the agent. Provide a GitHub URL to install an existing skill, or describe the capability you need and ask the agent to create it. After installation or creation, the skill is available to the agent and as a `/<name>` command.

A skill can specify:

- a stable name and task-oriented description;
- instructions and expected output;
- an optional allowlist of tools;
- supporting templates or reference material.

Skills do not run independently. They guide the active agent and remain subject to the current project boundary and selected operating mode.

## Plugins for developers

NeroCode plugins are portable folders that extend the IDE and agent without rebuilding the application. The canonical manifest is `.crab-plugin/plugin.json`; only components used by the plugin need to be present.

| Component     | Location                 | Purpose                                           |
| ------------- | ------------------------ | ------------------------------------------------- |
| Commands      | `commands/**/*.md`       | User-invoked workflows and prompts                |
| Skills        | `skills/<name>/SKILL.md` | Plugin-bundled reusable agent instructions        |
| Agents        | `agents/*.md`            | Focused agents with scoped tools                  |
| Hooks         | `hooks/hooks.json`       | Lifecycle actions around sessions and tool calls  |
| MCP           | `.mcp.json`              | Plugin-provided MCP servers                       |
| LSP           | `.lsp.json`              | Language-server processes and file mappings       |
| Themes        | `themes/*.json`          | Interface themes                                  |
| Output styles | `output-styles/*.md`     | Reusable response styles                          |
| Helpers       | `bin/*`                  | Executables available while the plugin is enabled |

Project skills use `.crab/skills/<name>/SKILL.md`; the path shown in the table is relative to a plugin root.

### Agent-managed plugins

Ask the agent to install a plugin from the marketplace or create a new plugin. The agent can inspect marketplace metadata, install the selected package, create a local plugin structure, and report its available components.

Each enabled plugin exposes its command list to the agent. The agent can discover, load, and invoke these namespaced commands when they match the task. Users can invoke the same commands directly as slash commands.

Local development plugins can be loaded with:

```bash
NeroCode --plugin-dir ./my-NeroCode-plugin
```

Run `/reload-plugins` after changing a local plugin.

### Metadata language

Plugin names and descriptions can provide localized metadata. NeroCode selects the locale configured in the interface and uses neutral fallback text when a translation is unavailable.

The Plugins manager supports local plugins and marketplace sources. Plugin processes and executables are code: review their manifest, hooks, MCP or LSP configuration, and helper programs before enabling them.

A minimal starter is available in [`examples/NeroCode-plugin-starter`](examples/NeroCode-plugin-starter).

## Model Context Protocol

MCP connects the agent to external tools and services through a standard server interface. NeroCode supports local `stdio` servers and remote HTTP or SSE endpoints.

MCP connections can be configured globally or supplied by a plugin. The runtime starts or connects to enabled servers, discovers their tools, validates requests against the active access policy, and exposes approved tools to the selected model. Server failures are isolated from the renderer and reported through the application interface.

To add an MCP server, ask the agent and provide the local command or remote endpoint. The agent can create the connection configuration, validate the server, and make its approved tools available to the current project.

Credentials and environment values should be supplied through local configuration. They must not be committed to plugin packages or the repository.

## Model providers

NeroCode separates provider configuration from conversations. A provider record contains the API family, endpoint, available models, and local authentication data. Users can switch the active provider and model without changing the project.

Supported API families include:

- OpenAI-compatible chat APIs;
- Anthropic Messages;
- Google Gemini;
- AWS Kiro;
- custom compatible endpoints.

The built-in catalog includes OpenAI, Anthropic, Google Gemini, Google Antigravity, Kiro, OpenRouter, Mistral, DeepSeek, Groq, Cerebras, Together AI, Fireworks AI, Perplexity, Cohere, xAI, Moonshot AI, GitHub Models, Hugging Face, OpenCode, and other compatible services. Availability, model names, quotas, and authentication requirements are controlled by each provider.

Provider credentials are stored locally and use operating-system protection where available.

## Architecture

```text
src/
├── main/       Electron main process, agent runtime, integrations, and native services
├── preload/    Typed and restricted IPC bridge
├── renderer/   React interface, editor, chat, browser, and settings
└── shared/     Contracts shared across application processes

build/          Application icons and installer resources
resources/      Runtime resources
scripts/        Validation and release checks
.github/        CI and release automation
```

The main process owns privileged operations such as filesystem access, terminals, browser control, provider requests, MCP, GitHub, and SSH. The renderer has no direct Node.js access and communicates through the preload bridge.

## Security model

- Project-scoped operations are the default.
- Mutating tools are governed by the selected access mode.
- Secrets must remain outside source control and release assets.
- Plugin executables, hooks, and external servers must be reviewed before use.
- Desktop automation should be enabled only for trusted tasks.
- Production distribution should use signed and notarized packages.

## Development

Use Node.js and npm. See the Node version pin in .nvmrc.

    git clone https://github.com/desc13337-ai/NeroCode.git
    cd NeroCode
    npm ci
    npm run dev

Run **npm run typecheck** and **npm run build** to validate the source. Start the compiled app with **npm start**.

## Packaging

On Windows, run **npm run package:win** for the installer. To reproduce the unpacked layout used for the Windows release, run the following after installing dependencies.

    npm run build
    npx electron-builder --win --dir --publish never

The application is generated in **dist/win-unpacked**. Distributable builds are attached to GitHub Releases.
