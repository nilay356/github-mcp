/**
 * GitHub REST API client.
 *
 * GITHUB_TOKEN is optional: public repos work without it (60 req/hour),
 * with a token you get 5000 req/hour plus access to private repos.
 * Get one at https://github.com/settings/tokens (no scopes needed for public data).
 */

const GITHUB_API = "https://api.github.com";
const MAX_FILE_CHARS = 20_000;

export class GithubError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GithubError";
  }
}

function headers(token?: string): Record<string, string> {
  const h: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "github-mcp",
  };
  if (token) h["Authorization"] = `Bearer ${token}`;
  return h;
}

/** Low-level GET helper. Throws GithubError with user-friendly messages. */
export async function api(path: string, token?: string): Promise<unknown> {
  const res = await fetch(`${GITHUB_API}${path}`, { headers: headers(token) });

  if (!res.ok) {
    const body = await res.text();
    if (res.status === 404) {
      throw new GithubError(`Not found: ${path} (check owner/repo/path spelling).`);
    }
    if (res.status === 403 || res.status === 429) {
      const reset = res.headers.get("x-ratelimit-reset");
      const hint = reset
        ? ` Rate limit resets at ${new Date(Number(reset) * 1000).toISOString()}.`
        : "";
      const msg = snippet(body) || res.statusText;
      throw new GithubError(
        `GitHub rate limit or access denied (${res.status}): ${msg}.${hint} Set GITHUB_TOKEN for higher limits.`
      );
    }
    throw new GithubError(`GitHub API error (${res.status}): ${snippet(body, 200)}`);
  }

  return res.json() as Promise<unknown>;
}

function snippet(body: string, max = 300): string {
  try {
    const data = JSON.parse(body) as { message?: string };
    if (data && typeof data.message === "string") return data.message.slice(0, max);
  } catch {
    // not JSON — fall through to raw text
  }
  return body.slice(0, max);
}

export interface RepoInfo {
  full_name: string;
  description: string | null;
  html_url: string;
  stargazers_count: number;
  forks_count: number;
  open_issues_count: number;
  default_branch: string;
  language: string | null;
  license: { name: string } | null;
  [key: string]: unknown;
}

export async function getRepo(owner: string, repo: string, token?: string): Promise<RepoInfo> {
  const data = (await api(
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
    token
  )) as RepoInfo;
  return data;
}

export interface SearchReposResult {
  total_count: number;
  items: Array<{
    full_name: string;
    html_url: string;
    description: string | null;
    stargazers_count: number;
    language: string | null;
  }>;
  [key: string]: unknown;
}

export async function searchRepos(
  query: string,
  perPage = 5,
  token?: string
): Promise<SearchReposResult> {
  const data = (await api(
    `/search/repositories?q=${encodeURIComponent(query)}&per_page=${perPage}`,
    token
  )) as SearchReposResult;
  return data;
}

export interface IssueInfo {
  number: number;
  title: string;
  html_url: string;
  state: string;
  user: { login: string } | null;
  comments: number;
  created_at: string;
  [key: string]: unknown;
}

export async function listIssues(
  owner: string,
  repo: string,
  state: "open" | "closed" | "all" = "open",
  token?: string
): Promise<IssueInfo[]> {
  const data = (await api(
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues?state=${state}&per_page=30`,
    token
  )) as IssueInfo[];
  return data;
}

export interface FileInfo {
  path: string;
  sha: string;
  size: number;
  text: string;
  truncated: boolean;
}

interface ContentsResponse {
  type: string;
  path: string;
  sha: string;
  size: number;
  content?: string;
  encoding?: string;
  message?: string;
}

export async function getFile(
  owner: string,
  repo: string,
  path: string,
  ref?: string,
  token?: string
): Promise<FileInfo> {
  const cleanPath = path.replace(/^\/+/, "");
  const segments = cleanPath.split("/").map((s) => encodeURIComponent(s)).join("/");
  let apiPath =
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${segments}`;
  if (ref) apiPath += `?ref=${encodeURIComponent(ref)}`;

  const data = (await api(apiPath, token)) as ContentsResponse | ContentsResponse[];
  if (Array.isArray(data)) {
    throw new GithubError(
      `Path "${path}" is a directory, not a file. Use get-repo to browse the repo instead.`
    );
  }
  if (data.type !== "file" || !data.content) {
    throw new GithubError(
      `Path "${path}" is not a downloadable file (type: ${data.type}).`
    );
  }
  const text = Buffer.from(data.content.replace(/\s/g, ""), "base64").toString("utf-8");
  const truncated = text.length > MAX_FILE_CHARS;
  return {
    path: data.path,
    sha: data.sha,
    size: data.size,
    text: truncated ? text.slice(0, MAX_FILE_CHARS) : text,
    truncated,
  };
}
