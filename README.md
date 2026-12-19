# github-mcp

An MCP server that gives any AI agent the power to **explore GitHub repositories**, **search repos**, **list issues**, and **read files**. Built on the [GitHub REST API](https://docs.github.com/en/rest) via `fetch` — no API key required for public repos.

`GITHUB_TOKEN` is **optional**: public repos work without it (60 req/hour), a token raises limits to 5000 req/hour and enables private repos.

## What it can do

| Kind | Name | What it does |
| --- | --- | --- |
| Tool | `get-repo` | Get repo metadata: description, stars, forks, open issues, language |
| Tool | `search-repos` | Search GitHub repositories by keyword |
| Tool | `list-issues` | List issues/PRs for a repo, filterable by state |
| Tool | `get-file` | Fetch a file's content (base64-decoded, truncated to ~20000 chars) |
| Resource | `ghrepo://{owner}/{repo}` | Repo summary as a browsable resource |
| Prompt | `review-pr` | Review a pull request (which tools to call) |
| Prompt | `triage-issue` | Triage an issue (which tools to call) |

## Quick start

```sh
npm install
npm run build        # compiles src/ → dist/
npm run smoke        # end-to-end test (registration + prompt checks)
```

### Optional: GitHub token

1. Go to [https://github.com/settings/tokens](https://github.com/settings/tokens)
2. Generate a token (no scopes needed for public data)
3. Set it as an environment variable:

```sh
# Linux / macOS
export GITHUB_TOKEN="your_token_here"

# Windows (PowerShell)
$env:GITHUB_TOKEN="your_token_here"
```

## Run it

**stdio (default — what OpenCode, Claude Desktop, etc. use):**
```sh
node dist/index.js
```

**Or over HTTP (Streamable HTTP transport):**
```sh
node dist/index.js --http --port 3000
# endpoint: http://127.0.0.1:3000/mcp
```

## Connect it to an MCP client

### OpenCode

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "github-mcp": {
        "type": "local",
        "command": ["node", "dist/index.js"],
        "cwd": "."
      }
    }
  }
}
```

> ⚠️ `GITHUB_TOKEN` is optional. If set in your environment, it is picked up automatically (the config above intentionally omits `environment` so your real token is never clobbered). Only needed for higher rate limits or private repos.

### Claude Desktop

Edit `claude_desktop_config.json` (Claude → Settings → Developer → Edit Config):

```json
{
  "mcpServers": {
    "github-mcp": {
      "command": "node",
      "args": ["C:\\path\\to\\github-mcp\\dist\\index.js"],
      "env": {
        "GITHUB_TOKEN": "your_token_here"
      }
    }
  }
}
```

## Example usage

When connected, the AI agent can do things like:

- **"Tell me about octocat/Hello-World"** → uses `get-repo` tool
- **"Find TypeScript MCP servers on GitHub"** → uses `search-repos` tool
- **"List open issues in my repo"** → uses `list-issues` tool
- **"Show me the README of this repo"** → uses `get-file` tool
- **"Review PR #12"** → uses `review-pr` prompt
- **"Triage issue #5"** → uses `triage-issue` prompt

## Project layout

```
src/
  index.ts          entry point (arg parsing, stdio vs HTTP)
  server.ts         builds the MCP server: all tools, resources, prompts
  http.ts           optional Streamable HTTP transport
  lib/
    github.ts       GitHub REST API client (fetch-based)
scripts/
  smoke-test.mjs    end-to-end test
.env.example        template for environment variables
```

## Commands

| Command | Purpose |
| --- | --- |
| `npm run build` | Compile TypeScript to `dist/` |
| `npm run dev` | Run with hot reload (via `tsx watch`) |
| `npm run smoke` | End-to-end test over stdio |
| `npm run inspector` | Launch the MCP Inspector UI |
