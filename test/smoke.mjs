import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tmpDir = await mkdtemp(path.join(os.tmpdir(), "pow-bootstrap-"));

try {
  const result = spawnSync(
    process.execPath,
    [
      path.join(repoRoot, "bin", "cli.js"),
      "--project-name",
      "Smoke Test Project",
      "--jira-project",
      "SMOKE",
      "--atlassian-site",
      "smoke-site",
      "--github-repo",
      "proofofwork-agency/smoke-test",
    ],
    {
      cwd: tmpDir,
      encoding: "utf8",
    },
  );

  assert.equal(
    result.status,
    0,
    `CLI exited with ${result.status}\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`,
  );

  for (const target of [
    ".claude",
    ".mcp.json",
    ".env.example",
    ".gitignore",
    "CLAUDE.md",
  ]) {
    assert.ok(existsSync(path.join(tmpDir, target)), `${target} should exist`);
  }

  const claudeMd = await readFile(path.join(tmpDir, "CLAUDE.md"), "utf8");
  assert.match(claudeMd, /Smoke Test Project/);
  assert.doesNotMatch(claudeMd, /\$\{PROJECT_NAME\}/);

  console.log("smoke test passed");
  console.log(result.stdout.trim());
} finally {
  await rm(tmpDir, { recursive: true, force: true });
}
