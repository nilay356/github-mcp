/**
 * End-to-end smoke test for github-mcp.
 *
 * Spawns `dist/index.js` over stdio, connects with the MCP client SDK,
 * and checks that all tools, resources, and prompts are registered.
 *
 * Run: npm run smoke
 *
 * No auth needed: only reads the public ghrepo://octocat/Hello-World
 * resource. Does not call tools requiring auth.
 */

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const failures = [];
function check(label, ok, detail = "") {
  const status = ok ? "PASS" : "FAIL";
  console.log(`  [${status}] ${label}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures.push(label);
}

const transport = new StdioClientTransport({
  command: process.execPath,
  args: ["dist/index.js"],
  env: { ...process.env },
  stderr: "pipe",
});
transport.stderr?.on("data", (d) => process.stderr.write(`[server] ${d}`));

const client = new Client({ name: "smoke-test", version: "0.0.1" });
await client.connect(transport);

console.log("server info:", await client.getServerVersion());

// --- tools ---
const tools = await client.listTools();
const toolNames = tools.tools.map((t) => t.name);
console.log("tools:", toolNames.join(", "));
check("4 tools registered", toolNames.length === 4, `got ${toolNames.length}`);
for (const expected of ["get-repo", "search-repos", "list-issues", "get-file"]) {
  check(`tool present: ${expected}`, toolNames.includes(expected));
}

// --- resources ---
// The ghrepo://{owner}/{repo} template returns a public repo summary.
const repoRes = await client.readResource({ uri: "ghrepo://octocat/Hello-World" });
check("ghrepo://{owner}/{repo} resource returns content", repoRes.contents.length > 0);

// --- prompts ---
const prompts = await client.listPrompts();
const promptNames = prompts.prompts.map((p) => p.name);
console.log("prompts:", promptNames.join(", "));
check("2 prompts registered", promptNames.length === 2);
for (const expected of ["review-pr", "triage-issue"]) {
  check(`prompt present: ${expected}`, promptNames.includes(expected));
}

// --- prompt rendering ---
const review = await client.getPrompt({ name: "review-pr", arguments: { owner: "octocat", repo: "Hello-World", number: "1" } });
check("review-pr prompt renders", review.messages.some((m) => m.content.text?.includes("octocat/Hello-World")));

const triage = await client.getPrompt({ name: "triage-issue", arguments: { owner: "octocat", repo: "Hello-World", number: "1" } });
check("triage-issue prompt renders", triage.messages.some((m) => m.content.text?.includes("octocat/Hello-World")));

await client.close();
await transport.close();

console.log(failures.length === 0 ? "\nSMOKE TEST PASSED" : `\nSMOKE TEST FAILED (${failures.length}): ${failures.join(", ")}`);
process.exit(failures.length === 0 ? 0 : 1);
