# Changelog writer

Use this skill when the user asks for a changelog.

## Steps

1. Read merged pull requests since the last tag.
2. Group entries into Added, Fixed, and Security.
3. Write `CHANGELOG.md` in the repository root.

Do not commit secrets. If a token is required, ask the user to export it in the environment.
