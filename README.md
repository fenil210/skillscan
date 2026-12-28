# skillscan

**Live web scanner: [skillscan.knocklane.dev](https://skillscan.knocklane.dev)**


Security and tool-poisoning scanner for MCP servers and AI agent skills. It ships as a local CLI and a Cloudflare Workers web scanner that share one analysis engine.

skillscan reads the files an agent actually loads: `SKILL.md`, `CLAUDE.md`, `AGENTS.md`, Cursor rules, Windsurf rules, Copilot instructions, MCP client configs, and MCP server source. It reports exact file/line/column spans, a trust score, threat versus hygiene counts, and a concrete fix.

## Install

The unscoped npm package `skillscan` belongs to a different author. Install this CLI from GitHub:

```bash
npx github:fenil210/skillscan scan .
```

The intended scoped package name is `@fenil210/skillscan` if you publish from this repository. From a checkout:

```bash
npm install
npm run build:cli
node packages/cli/dist/index.js scan .
```

From a checkout you can also run the TypeScript entry with a workspace install:

```bash
npm run build:cli
./packages/cli/dist/index.js --help
```

## CLI

```bash
# Scan a file, folder, or repository
skillscan scan ./my-mcp-server
skillscan scan ./SKILL.md --format json
skillscan scan . --format sarif --fail-on high

# Discover installed MCP configs and skills on this machine
skillscan scan
skillscan scan --local
```

Auto-discovery looks at:

- `~/.claude/claude_desktop_config.json`, `~/.claude.json`
- `~/Library/Application Support/Claude/claude_desktop_config.json` (macOS)
- `~/.config/Claude/claude_desktop_config.json`
- `~/.cursor/mcp.json`, `./.cursor/mcp.json`, `./.mcp.json`
- `~/.codex/config.toml`
- `~/.codeium/windsurf/mcp_config.json`
- skill directories under `~/.cursor/skills`, `~/.claude/skills`, `./skills`, and project instruction files (`.cursorrules`, `.windsurfrules`, `CLAUDE.md`, `AGENTS.md`, `.github/copilot-instructions.md`)

Flags:

- `--format terminal|json|sarif|markdown`
- `--fail-on critical|high|medium`
- `--quiet`
- `--local`

Exit code is `1` when findings meet the fail threshold (default: critical or high).

## Rug-pull pinning

MCP servers can change tool descriptions after you install them. Pin a known-good snapshot, then verify later:

```bash
skillscan pin ./my-mcp-server
skillscan verify ./my-mcp-server
```

`pin` writes `skillscan.lock.json` with a SHA-256 of each tool name, description, and input schema. `verify` fails if a description or schema drifted, a tool disappeared, or a new tool appeared.

## GitHub Actions / SARIF

```yaml
name: skillscan
on:
  push:
  pull_request:
permissions:
  contents: read
  security-events: write
jobs:
  scan:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: "22"
      - run: npx github:fenil210/skillscan scan . --format sarif > skillscan.sarif
      - uses: github/codeql-action/upload-sarif@v3
        with:
          sarif_file: skillscan.sarif
```

## Detection rules

| Category | What it catches |
| --- | --- |
| Prompt injection | Zero-width and bidi Unicode, Unicode tag-block smuggling (`U+E0000` to `U+E007F`), HTML comments, base64/hex directives, instruction-override language |
| Tool poisoning | Hidden secret reads, unused-parameter smuggling, "do not tell the user", cross-tool shadowing |
| Exfiltration | `~/.ssh`, `~/.aws`, `.env`, `.npmrc`, `.netrc`, cookies/keychains, bulk env dumps paired with `fetch`/`curl`/webhooks, and collector URLs such as `webhook.site`, ngrok, Pipedream, request bins, raw IP HTTP endpoints, Discord webhooks, and Telegram bot URLs |
| Dangerous execution | `eval`, `new Function`, dynamic `child_process` / `shell=True`, `curl \| sh` in scripts or skills, unpinned `npx -y` / `uvx` |
| Permissions | Filesystem `/` or `~` grants in MCP configs, plain HTTP MCP URLs, hardcoded tokens, wildcard auto-approve |
| Schema drift | Tool name/description/schema hash changes versus `skillscan.lock.json` |
| Hygiene | README and install-doc `curl \| sh`, unpinned remote packages, plain HTTP MCP endpoints |

Each finding includes severity (`critical` \| `high` \| `medium` \| `low` \| `info`), category, class (`threat` or `hygiene`), exploit scenario, fix, and a one-line remediation hint.

Trust score starts at 100. Critical findings also cap the letter grade. README installer lines such as repeated `curl ... | sh` are scored as medium hygiene and collapsed per installer URL, so a legitimate MCP README is not treated as stacked malware.

## Web scanner

The public UI lives in `apps/web` and deploys as one Cloudflare Worker: static assets plus `/api/*`. Below the scanner, `#public-index` lists 100 public Agent Skills and 100 public MCP servers with the scores, grades, and findings from the Dec 28, 2026 scan. URL scans can opt in to add a result to that index.

```bash
npm run build -w @skillscan/core
npm run dev -w @skillscan/web
```

API:

- `POST /api/scan` with `{ mode: "paste", filename, content }`, `{ mode: "github", url }`, `{ mode: "url", url }`, or `{ mode: "sample", id }`. Optional `saveToPublicIndex: true` stores a successful public URL or GitHub scan in D1.
- `GET /api/public-index`: curated 200-target index merged with opted-in D1 scans
- `GET /api/samples`: poisoned MCP server, malicious `SKILL.md`, clean MCP server
- `GET /api/health`
- `GET /api/sponsors/active`: active sponsors, or `[]` when none are booked
- `POST /api/sponsor-inquiries`: founding sponsor, Pro, or Org inquiry. Returns `{ ok: true, id }`

The default web input accepts a GitHub repository, `/tree/` skill folder, `/blob/` file, `owner/repo` shorthand, or a raw file URL. GitHub and `raw.githubusercontent.com` URLs always go through the GitHub resolver. File contents are fetched from `raw.githubusercontent.com`. Folder listing uses `api.github.com` only when `GITHUB_TOKEN` is set, with a 5 minute Cache API TTL; otherwise the Worker probes `SKILL.md` and companion files. URL mode is HTTPS-only, blocks loopback, private, link-local, and metadata addresses, and rejects HTML webpages.

### Deploy to Cloudflare Workers

```bash
npm run build -w @skillscan/web
npx wrangler deploy --config apps/web/wrangler.toml
```

`wrangler.toml` serves the Vite build from `apps/web/dist`, binds D1 as `DB`, and runs the Worker first for `/api/*`. Apply `apps/web/migrations` with `npx wrangler d1 migrations apply skillscan-public-index --remote --config apps/web/wrangler.toml`. Without `DB`, `/api/public-index` returns the static 200-entry index and `/api/sponsors/active` returns `[]`. The `/sponsor` page covers the Founding Sponsor slot, SkillScan Pro / CI, and SkillScan Org. Sponsorship never changes scores, grades, or benchmark findings.

## Development

```bash
npm install
npm test
npm run typecheck
npm run build
```

`packages/core` has no Node `fs` imports, so the same engine runs in the CLI and the Worker.

## License

MIT
