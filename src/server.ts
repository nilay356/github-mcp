/**
 * Builds the github-mcp server: tools, resources, and prompts.
 *
 * Tools: get-repo, search-repos, list-issues, get-file (GitHub REST API).
 * Resources: ghrepo://{owner}/{repo} repo summary.
 * Prompts: review-pr and triage-issue.
 */

import { z } from "zod";
import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult, Resource } from "@modelcontextprotocol/sdk/types.js";

import {
  getRepo,
  searchRepos,
  listIssues,
  getFile,
  GithubError,
} from "./lib/github.js";

export const SERVER_INFO = {
  name: "github-mcp",
  version: "0.1.0",
} as const;

/**
 * Resolve the GitHub token from environment. Optional — public repos work
 * without it (60 req/hour), a token raises limits to 5000 req/hour.
 */
export function resolveToken(): string | undefined {
  return process.env.GITHUB_TOKEN;
}

function textResult(text: string, isError = false): CallToolResult {
  return { content: [{ type: "text", text }], ...(isError ? { isError } : {}) };
}

function formatRepoSummary(r: {
  full_name: string;
  description: string | null;
  html_url: string;
  stargazers_count: number;
  forks_count: number;
  open_issues_count: number;
  default_branch: string;
  language: string | null;
}): string {
  const lines: string[] = [];
  lines.push(`# ${r.full_name}`);
  if (r.description) lines.push(r.description);
  lines.push(`🔗 ${r.html_url}`);
  lines.push(`⭐ ${r.stargazers_count} stars · 🍴 ${r.forks_count} forks · 🐛 ${r.open_issues_count} open issues`);
  lines.push(`🌐 Language: ${r.language ?? "unknown"} · 🌿 Default branch: ${r.default_branch}`);
  return lines.join("\n");
}

export function createServer(token?: string): McpServer {
  const server = new McpServer({
    name: SERVER_INFO.name,
    version: SERVER_INFO.version,
  });

  // ---------------------------------------------------------------------------
  // Tools
  // ---------------------------------------------------------------------------

  server.registerTool(
    "get-repo",
    {
      title: "Get Repository",
      description:
        "Get metadata for a GitHub repository: description, stars, forks, open issues, default branch, and primary language.",
      inputSchema: {
        owner: z.string().min(1).describe("Repository owner (e.g., 'octocat')"),
        repo: z.string().min(1).describe("Repository name (e.g., 'Hello-World')"),
      },
    },
    async ({ owner, repo }) => {
      try {
        const r = await getRepo(owner, repo, token);
        return textResult(formatRepoSummary(r));
      } catch (err) {
        if (err instanceof GithubError) return textResult(err.message, true);
        throw err;
      }
    }
  );

  server.registerTool(
    "search-repos",
    {
      title: "Search Repositories",
      description:
        "Search GitHub repositories by keyword. Returns matching repos with descriptions, star counts, and URLs.",
      inputSchema: {
        query: z.string().min(1).max(200).describe("Search keywords (e.g., 'mcp server typescript')"),
        per_page: z
          .number()
          .min(1)
          .max(20)
          .optional()
          .default(5)
          .describe("Number of results to return (1-20, default 5)"),
      },
    },
    async ({ query, per_page }) => {
      try {
        const result = await searchRepos(query, per_page, token);
        const lines: string[] = [];
        lines.push(`Found ${result.total_count} repos for "${query}" (showing ${result.items.length}):\n`);
        for (const item of result.items) {
          lines.push(`**${item.full_name}** ⭐ ${item.stargazers_count}`);
          lines.push(`🔗 ${item.html_url}`);
          if (item.description) lines.push(item.description);
          if (item.language) lines.push(`🌐 ${item.language}`);
          lines.push("");
        }
        return textResult(lines.join("\n"));
      } catch (err) {
        if (err instanceof GithubError) return textResult(err.message, true);
        throw err;
      }
    }
  );

  server.registerTool(
    "list-issues",
    {
      title: "List Issues",
      description:
        "List issues (and pull requests) for a GitHub repository, filterable by state. Returns number, title, state, author, and URL for each.",
      inputSchema: {
        owner: z.string().min(1).describe("Repository owner (e.g., 'octocat')"),
        repo: z.string().min(1).describe("Repository name (e.g., 'Hello-World')"),
        state: z
          .enum(["open", "closed", "all"])
          .optional()
          .default("open")
          .describe("Issue state filter (default open)"),
      },
    },
    async ({ owner, repo, state }) => {
      try {
        const issues = await listIssues(owner, repo, state, token);
        if (issues.length === 0) {
          return textResult(`No ${state} issues found in ${owner}/${repo}.`);
        }
        const lines: string[] = [];
        lines.push(`Issues in ${owner}/${repo} (state=${state}, ${issues.length} shown):\n`);
        for (const issue of issues) {
          lines.push(`#${issue.number} [${issue.state}] ${issue.title}`);
          lines.push(`   👤 ${issue.user?.login ?? "unknown"} · 💬 ${issue.comments} comments · ${issue.html_url}`);
        }
        return textResult(lines.join("\n"));
      } catch (err) {
        if (err instanceof GithubError) return textResult(err.message, true);
        throw err;
      }
    }
  );

  server.registerTool(
    "get-file",
    {
      title: "Get File",
      description:
        "Fetch a file's content from a GitHub repository (base64-decoded). Optionally pin a branch, tag, or commit SHA via ref.",
      inputSchema: {
        owner: z.string().min(1).describe("Repository owner (e.g., 'octocat')"),
        repo: z.string().min(1).describe("Repository name (e.g., 'Hello-World')"),
        path: z.string().min(1).describe("File path in the repo (e.g., 'README.md' or 'src/index.ts')"),
        ref: z.string().optional().describe("Branch, tag, or commit SHA (defaults to the repo default branch)"),
      },
    },
    async ({ owner, repo, path, ref }) => {
      try {
        const file = await getFile(owner, repo, path, ref, token);
        const lines: string[] = [];
        lines.push(`# ${file.path} (${owner}/${repo})`);
        lines.push(`📏 ${file.size} bytes · 🔑 ${file.sha.slice(0, 7)}`);
        if (file.truncated) lines.push(`⚠️ Truncated to ~20000 characters.`);
        lines.push("");
        lines.push("---");
        lines.push(file.text);
        return textResult(lines.join("\n"));
      } catch (err) {
        if (err instanceof GithubError) return textResult(err.message, true);
        throw err;
      }
    }
  );

  // ---------------------------------------------------------------------------
  // Resources
  // ---------------------------------------------------------------------------

  server.registerResource(
    "ghrepo",
    new ResourceTemplate("ghrepo://{owner}/{repo}", {
      list: async (): Promise<{ resources: Resource[] }> => ({ resources: [] }),
    }),
    {
      title: "GitHub Repository",
      description: "Summary of a GitHub repository, e.g. ghrepo://octocat/Hello-World",
      mimeType: "text/plain",
    },
    async (uri, variables) => {
      const raw = (v: unknown): string => (Array.isArray(v) ? String(v[0]) : String(v));
      const owner = raw(variables.owner);
      const repo = raw(variables.repo);
      try {
        const r = await getRepo(owner, repo, token);
        return {
          contents: [{ uri: uri.toString(), mimeType: "text/plain", text: formatRepoSummary(r) }],
        };
      } catch (err) {
        const msg = err instanceof GithubError ? err.message : String(err);
        return { contents: [{ uri: uri.toString(), mimeType: "text/plain", text: msg }] };
      }
    }
  );

  // ---------------------------------------------------------------------------
  // Prompts
  // ---------------------------------------------------------------------------

  server.registerPrompt(
    "review-pr",
    {
      title: "Review a Pull Request",
      description: "Review a GitHub pull request: fetch the diff context and list issues to check.",
      argsSchema: {
        owner: z.string().describe("Repository owner"),
        repo: z.string().describe("Repository name"),
        number: z.string().describe("Pull request number"),
      },
    },
    async ({ owner, repo, number }) => {
      return {
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: `Review pull request #${number} in ${owner}/${repo}.\n\nSteps:\n1. Use the list-issues tool on ${owner}/${repo} (state=all) to find PR #${number} and read its title and discussion.\n2. Use the get-file tool to fetch the files touched by the PR (start with the repo's README and entry point to understand context).\n3. Report: what the PR changes, potential bugs or edge cases, missing tests, and whether it is safe to merge.`,
            },
          },
        ],
      };
    }
  );

  server.registerPrompt(
    "triage-issue",
    {
      title: "Triage an Issue",
      description: "Triage a GitHub issue: gather context and suggest severity, labels, and next steps.",
      argsSchema: {
        owner: z.string().describe("Repository owner"),
        repo: z.string().describe("Repository name"),
        number: z.string().describe("Issue number"),
      },
    },
    async ({ owner, repo, number }) => {
      return {
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: `Triage issue #${number} in ${owner}/${repo}.\n\nSteps:\n1. Use the list-issues tool on ${owner}/${repo} (state=all) to find issue #${number} and read its title, body, and comments.\n2. Use the get-file tool to fetch the code files relevant to the issue (start with the README to understand the project).\n3. Report: a one-line summary, likely severity (critical/major/minor), suggested labels, reproduction steps if applicable, and recommended next steps for the maintainer.`,
            },
          },
        ],
      };
    }
  );

  return server;
}
