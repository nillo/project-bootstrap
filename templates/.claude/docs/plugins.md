# Claude Plugins

This project enables these project plugins in `.claude/settings.json`:

- `security-guidance@claude-code-plugins`
- `code-review@claude-code-plugins`
- `pr-review-toolkit@claude-code-plugins`

Required marketplaces:

- `claude-code-plugins` from `anthropics/claude-code`
- `claude-plugins-official` from `anthropics/claude-plugins-official`

The project settings intentionally omit `extraKnownMarketplaces` because the user-level marketplace registry and project-level settings use different shapes. Keep marketplace installation in the user-level Claude configuration, then keep this project file focused on enabled plugin names.
