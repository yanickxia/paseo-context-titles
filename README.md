# Context Titles for Paseo

Context Titles automatically names Agent tabs from their own conversations and names the workspace from the work across its tabs.

## Install

Requires Paseo 0.19.3 or later on the app and daemon, an enabled model provider, and the Paseo CLI on the daemon host. Enable plugins on the target host first.

```sh
paseo plugin add github:yanickxia/paseo-context-titles
```

You can also paste `github:yanickxia/paseo-context-titles` into the plugin source field in Paseo.

Open **Settings → Plugins → Context Titles → 自动命名**. Choose a provider, model, and template for each scope you want to use. Enable that scope and save. The settings screen is in Simplified Chinese. Both scopes are off by default.

## When titles change

- The first meaningful completed turn can trigger an assessment. Short acknowledgements such as “OK”, “继续”, and “谢谢” are skipped.
- After the first assessment, a tab waits for three new meaningful turns and a 15-minute cooldown by default.
- A workspace waits for four new meaningful turns or a newly contributing tab, and a 45-minute cooldown by default. It reads the original goals and recent excerpts from up to 16 active Agent tabs in that workspace.
- The model can keep a title that still describes the work. Titles that existed before the first assessment are protected by default. Enable **允许更新已有标题** to let the plugin assess those titles. Once the plugin has assessed a title, an external rename locks that title.

Tab and workspace settings are independent, including the provider, model, reasoning effort, template, cooldown, and turn threshold. The built-in title templates are available in Simplified Chinese and English, and both are editable.

## Data

The selected provider receives the current title and a bounded extract of the relevant user and assistant messages. Workspace requests also include the project name. Tool output, reasoning, raw attachments, archived sessions, and background agents are excluded. Local plugin state records title, scheduling, and deduplication information. The plugin uses the Paseo SDK for workspace titles and the Paseo CLI for Agent names.

## Develop

```sh
npm ci
npm run typecheck
npm run lint
npm test
paseo plugin add "$PWD"
```

Inspired by [Auto Session Title](https://github.com/pharder56k/paseo-auto-session-title) and [Tab Namer](https://github.com/stv1024/paseo-tab-namer).

[MIT License](LICENSE)
