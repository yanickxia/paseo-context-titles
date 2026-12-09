# Context Titles

Context Titles names Agent tabs from their own conversations and Workspace titles from the conversations across their Agent tabs.

Configure each scope under **Settings → Plugins → Context Titles → 命名设置**. Select a provider and model enabled on this host, then choose or edit a title template. Automatic naming starts disabled. If replacing an existing naming plugin, disable its matching automation before enabling Context Titles for that scope.

Use the workspace header’s **命名** menu to generate a title for the current Agent tab or workspace. Both actions use their respective scope’s settings and also appear in Command Center. Manual actions work during cooldown and with automation off. They can update a protected title once.

The first meaningful completed turn can trigger an evaluation. Later Tab evaluations require at least 3 new meaningful turns and a 15-minute cooldown by default. Workspace evaluations require at least 4 new meaningful turns or a new contributing Tab and a 45-minute cooldown. When the turn threshold is reached during cooldown, Context Titles waits until the cooldown ends. The model keeps the current title when it still describes the work. The Workspace uses original goals and recent excerpts from up to 16 active Agent tabs, with a shared context budget. Background agents and archived tabs are excluded from that input.

Existing custom titles are kept until you enable **允许更新已有标题**. After Context Titles evaluates a title, a later external rename locks automatic updates for that title. The selected model receives excerpts of user and assistant messages for the selected scope. Tool output, reasoning, and raw attachments are excluded.
