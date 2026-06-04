# Claude Plugins

This project enables these project plugins in `.claude/settings.json`:

- `security-guidance@claude-code-plugins`
- `code-review@claude-code-plugins`
- `pr-review-toolkit@claude-code-plugins`

Required marketplaces:

- `claude-code-plugins` from `anthropics/claude-code`
- `claude-plugins-official` from `anthropics/claude-plugins-official`

Project `.claude/settings.json` may declare `extraKnownMarketplaces` so teammates are prompted to add and trust these marketplaces after they trust the repo. Declaring a marketplace does **not** silently install plugin code — Claude Code prompts for trust/install on session start. The bootstrapper can write `extraKnownMarketplaces` + `enabledPlugins` for you when you opt in to the marketplace flags; otherwise add marketplaces in your user-level Claude configuration and keep this file focused on enabled plugin names.

The default public marketplace the bootstrapper wires (opt-in) is `claude-plugins-official` from `anthropics/claude-plugins-official`.
