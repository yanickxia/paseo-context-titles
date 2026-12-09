# Context Titles for Paseo

<img src="assets/icon.png" alt="Context Titles icon" width="72" height="72" />

Context Titles names Agent tabs from their own conversations and names the workspace from the work across its tabs. You can run either naming action automatically or on demand.

## Install

Requires Paseo 0.19.3 or later on the app and daemon, an enabled model provider, and the Paseo CLI on the daemon host. Enable plugins on the target host first.

```sh
paseo plugin add github:yanickxia/paseo-context-titles
```

You can also paste `github:yanickxia/paseo-context-titles` into the plugin source field in Paseo.

Open **Settings → Plugins → Context Titles → Naming settings**. Choose a provider, model, and template for each scope you want to use. Turn on automatic naming for the scopes you want to run on future conversations. The interface follows Paseo’s language setting in English and Simplified Chinese. Both automatic switches are off by default.

## Name on demand

Open **Name** in the workspace header. On compact screens, look for **Name** in the workspace’s **⋯** menu. The same commands are also available by searching for **Context Titles** in Command Center.

- **Name current Tab** generates a title from the focused Agent tab's conversation.
- **Name current Workspace** generates a title from the Agent tabs in the current workspace.

The workspace header shows progress, and the new title is applied in place when generation completes. The two actions use the same provider, model, and template settings as automatic naming. They work with automatic naming off and can update a protected title once. An existing lock still applies to future automatic updates.

## When titles change

- The first meaningful completed turn can trigger an assessment. Short acknowledgements such as “OK”, “继续”, and “谢谢” are skipped.
- After the first assessment, a tab waits for three new meaningful turns and a 15-minute cooldown by default.
- A workspace waits for four new meaningful turns or a newly contributing tab, and a 45-minute cooldown by default. It reads the original goals and recent excerpts from up to 16 active Agent tabs in that workspace.
- The model can keep a title that still describes the work. Titles that existed before the first assessment are protected by default. Enable **Allow updates to existing titles** to let the plugin assess those titles. Once the plugin has assessed a title, an external rename locks that title.

Tab and workspace settings are independent, including the provider, model, reasoning effort, template, cooldown, and turn threshold. The built-in title templates are available in Simplified Chinese and English, and both are editable. Each built-in template ends with the category format, such as `🐛 ｜修复｜侧栏标题显示`. Edit that section in the template to change the format.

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
