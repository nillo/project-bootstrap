import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tmpRoot = await mkdtemp(path.join(os.tmpdir(), "pow-bootstrap-"));

try {
  await testBaseScaffold();
  await testAutoDetectsNextjsAndSecurityPacks();
  await testExplicitPack();
  await testDefaultDoesNotDetect();
  await testEngagedRunCanSelectNoPacks();
  await testListPacks();
  await testPackCollision();
  await testSkillInstallDualAgent();
  await testNonfreeSkillSkipped();
  await testPermitTextDoesNotPassLicenseGuard();
  await testSkillCollision();
  await testListSkills();
  await testListSkillsSkipsBrokenSymlinks();
  await testSkillSourceRejectsLeadingDashSpec();
  await testSkillSourceRejectsLeadingDashRef();
  await testMarketplaceWiring();
  await testAgentsMd();
  if (process.env.RUN_NETWORK_TESTS === "1") {
    await testListSkillsAnthropicNetwork();
  }

  console.log("smoke tests passed");
} finally {
  await rm(tmpRoot, { recursive: true, force: true });
}

async function testBaseScaffold() {
  const targetDir = await makeTarget("base");
  const result = runBootstrap(targetDir);

  assertSuccess(result);

  for (const target of [
    ".claude",
    ".mcp.json",
    ".env.example",
    ".gitignore",
    "CLAUDE.md",
  ]) {
    assert.ok(existsSync(path.join(targetDir, target)), `${target} should exist`);
  }

  const claudeMd = await readFile(path.join(targetDir, "CLAUDE.md"), "utf8");
  assert.match(claudeMd, /Smoke Test Project/);
  assert.doesNotMatch(claudeMd, /\$\{PROJECT_NAME\}/);

  assert.ok(
    !existsSync(path.join(targetDir, ".claude", ".bootstrap-manifest.json")),
    "default scaffold should not write a bootstrap manifest",
  );
  assert.ok(
    !existsSync(path.join(targetDir, ".claude", "docs", "security-baseline.md")),
    "default scaffold should not install optional packs",
  );
  assert.ok(
    !existsSync(path.join(targetDir, ".agents")),
    "default scaffold should not write Codex skills",
  );

  const settings = await readJson(path.join(targetDir, ".claude", "settings.json"));
  assert.ok(
    !settings.extraKnownMarketplaces,
    "default scaffold should not declare marketplaces",
  );
  assert.ok(
    !existsSync(path.join(targetDir, "AGENTS.md")),
    "default scaffold should not write AGENTS.md",
  );
}

async function testMarketplaceWiring() {
  const targetDir = await makeTarget("marketplace");
  const result = runBootstrap(targetDir, ["--marketplace"]);
  assertSuccess(result);

  const settings = await readJson(path.join(targetDir, ".claude", "settings.json"));
  assert.ok(
    settings.extraKnownMarketplaces?.["claude-plugins-official"],
    "--marketplace should declare claude-plugins-official",
  );
  assert.equal(
    settings.extraKnownMarketplaces["claude-code-plugins"].source.repo,
    "anthropics/claude-code",
  );
  assert.ok(
    settings.enabledPlugins["security-guidance@claude-code-plugins"],
    "existing enabledPlugins should be preserved",
  );

  const manifest = await readJson(
    path.join(targetDir, ".claude", ".bootstrap-manifest.json"),
  );
  assert.deepEqual(
    [...manifest.marketplaces].sort(),
    ["claude-code-plugins", "claude-plugins-official"],
  );
}

async function testAgentsMd() {
  const targetDir = await makeTarget("agents-md");
  const result = runBootstrap(targetDir, ["--agents-md"]);
  assertSuccess(result);

  assert.ok(
    existsSync(path.join(targetDir, "AGENTS.md")),
    "AGENTS.md should be written",
  );
  const agentsMd = await readFile(path.join(targetDir, "AGENTS.md"), "utf8");
  assert.match(agentsMd, /Smoke Test Project/);
  assert.doesNotMatch(agentsMd, /\$\{PROJECT_NAME\}/);
}

async function testAutoDetectsNextjsAndSecurityPacks() {
  const targetDir = await makeTarget("nextjs");
  await writeJson(path.join(targetDir, "package.json"), {
    dependencies: {
      next: "15.0.0",
      react: "19.0.0",
    },
    devDependencies: {
      typescript: "5.8.0",
    },
  });

  const result = runBootstrap(targetDir, ["--detect"]);
  assertSuccess(result);

  assert.ok(
    existsSync(path.join(targetDir, ".claude", "skills", "nextjs", "SKILL.md")),
    "nextjs skill should be installed",
  );
  assert.ok(
    existsSync(path.join(targetDir, ".claude", "docs", "security-baseline.md")),
    "security baseline doc should be installed",
  );
  assert.match(result.stdout, /Optional packs selected:/);

  const manifest = await readJson(
    path.join(targetDir, ".claude", ".bootstrap-manifest.json"),
  );
  assert.deepEqual(
    manifest.packs.map((pack) => pack.name),
    ["security", "nextjs"],
  );
  assert.deepEqual(manifest.signals.dependencies, ["next", "react", "typescript"]);
  assert.ok(
    manifest.packs
      .find((pack) => pack.name === "nextjs")
      .reasons.includes("dependency:next"),
  );

  const settings = await readJson(path.join(targetDir, ".claude", "settings.json"));
  assert.ok(settings.permissions.allow.includes("Bash(pnpm audit *)"));
}

async function testExplicitPack() {
  const targetDir = await makeTarget("explicit");
  const result = runBootstrap(targetDir, ["--pack", "nextjs"]);

  assertSuccess(result);

  const manifest = await readJson(
    path.join(targetDir, ".claude", ".bootstrap-manifest.json"),
  );
  assert.deepEqual(
    manifest.packs.map((pack) => pack.name),
    ["nextjs"],
  );
  assert.deepEqual(manifest.packs[0].reasons, ["explicit"]);
}

async function testDefaultDoesNotDetect() {
  const targetDir = await makeTarget("default-no-detect");
  await writeJson(path.join(targetDir, "package.json"), {
    dependencies: {
      next: "15.0.0",
    },
  });

  const result = runBootstrap(targetDir);
  assertSuccess(result);

  assert.ok(
    !existsSync(path.join(targetDir, ".claude", "skills", "nextjs", "SKILL.md")),
    "nextjs pack should not be installed when detection is disabled",
  );

  assert.ok(
    !existsSync(path.join(targetDir, ".claude", ".bootstrap-manifest.json")),
    "default scaffold should not write a bootstrap manifest",
  );
}

async function testEngagedRunCanSelectNoPacks() {
  const targetDir = await makeTarget("minimal-profile");
  const result = runBootstrap(targetDir, ["--profile", "minimal"]);
  assertSuccess(result);

  const manifest = await readJson(
    path.join(targetDir, ".claude", ".bootstrap-manifest.json"),
  );
  assert.deepEqual(manifest.packs, []);
  assert.equal(manifest.defaults.profile, "minimal");
  assert.equal(manifest.defaults.effectiveDetect, false);
}

async function testListPacks() {
  const targetDir = await makeTarget("list");
  const result = spawnSync(process.execPath, [
    path.join(repoRoot, "bin", "cli.js"),
    "--list-packs",
  ], {
    cwd: targetDir,
    encoding: "utf8",
  });

  assertSuccess(result);
  assert.match(result.stdout, /nextjs/);
  assert.match(result.stdout, /security/);
}

async function testPackCollision() {
  const targetDir = await makeTarget("collision-target");
  const fixtureRoot = path.join(tmpRoot, "repo-fixture");
  await cp(path.join(repoRoot, "bin"), path.join(fixtureRoot, "bin"), {
    recursive: true,
  });
  await cp(path.join(repoRoot, "templates"), path.join(fixtureRoot, "templates"), {
    recursive: true,
  });

  const collisionPackDir = path.join(
    fixtureRoot,
    "templates",
    "packs",
    "collision",
  );
  await mkdir(path.join(collisionPackDir, ".claude", "docs"), {
    recursive: true,
  });
  await writeJson(path.join(collisionPackDir, "pack.json"), {
    name: "collision",
    description: "Collision test pack.",
    provides: ["collision-test"],
  });
  await writeFile(
    path.join(collisionPackDir, ".claude", "docs", "gotchas.md"),
    "different content\n",
    "utf8",
  );

  const result = runBootstrap(targetDir, ["--pack", "collision"], fixtureRoot);

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Pack file collision/);
}

async function testSkillInstallDualAgent() {
  const targetDir = await makeTarget("skill-dual-agent");
  const skillSource = await makeSkillSource("dual-agent-source");
  await writeSkill(skillSource, ["skills", "code-audit"], {
    description: "Review code changes for implementation risks.",
    license: "Apache-2.0",
    body: "Audit implementation changes.",
  });

  const result = runBootstrap(targetDir, [
    "--skill-source",
    skillSource,
    "--skill",
    "code-audit",
  ]);
  assertSuccess(result);

  assert.ok(
    existsSync(path.join(targetDir, ".claude", "skills", "code-audit", "SKILL.md")),
    "Claude skill should be installed",
  );
  assert.ok(
    existsSync(path.join(targetDir, ".agents", "skills", "code-audit", "SKILL.md")),
    "Codex skill should be installed",
  );

  const manifest = await readJson(
    path.join(targetDir, ".claude", ".bootstrap-manifest.json"),
  );
  assert.equal(manifest.skills.length, 1);
  assert.equal(manifest.skills[0].name, "code-audit");
  assert.equal(manifest.skills[0].license, "apache-2.0");
  assert.ok("resolvedCommit" in manifest.skills[0]);
  assert.deepEqual(manifest.skills[0].installedInto, [
    ".claude/skills/code-audit",
    ".agents/skills/code-audit",
  ]);
}

async function testNonfreeSkillSkipped() {
  const targetDir = await makeTarget("skill-nonfree");
  const skillSource = await makeSkillSource("nonfree-source");
  await writeSkill(skillSource, ["skills", "source-available"], {
    description: "Source-available only skill.",
    license: "source-available",
    body: "This should be skipped by default.",
  });

  const result = runBootstrap(targetDir, [
    "--skill-source",
    skillSource,
    "--skill",
    "source-available",
  ]);
  assertSuccess(result);
  assert.match(result.stderr, /Skipping skill source-available/);
  assert.ok(
    !existsSync(
      path.join(targetDir, ".claude", "skills", "source-available", "SKILL.md"),
    ),
    "nonfree skill should be skipped by default",
  );

  const manifest = await readJson(
    path.join(targetDir, ".claude", ".bootstrap-manifest.json"),
  );
  assert.deepEqual(manifest.skills, []);
}

async function testPermitTextDoesNotPassLicenseGuard() {
  const targetDir = await makeTarget("skill-permit-license");
  const skillSource = await makeSkillSource("permit-source");
  await writeSkill(skillSource, ["skills", "misleading-license"], {
    description: "Skill with misleading license text.",
    license: "",
    body: "This should be skipped by default.",
  });
  await writeFile(
    path.join(skillSource, "skills", "misleading-license", "LICENSE.txt"),
    "This proprietary license does not permit redistribution or commercial use.",
    "utf8",
  );

  const result = runBootstrap(targetDir, [
    "--skill-source",
    skillSource,
    "--skill",
    "misleading-license",
  ]);
  assertSuccess(result);
  assert.match(result.stderr, /Skipping skill misleading-license/);
  assert.ok(
    !existsSync(
      path.join(targetDir, ".claude", "skills", "misleading-license", "SKILL.md"),
    ),
    "license text containing permit should not be classified as MIT",
  );

  const manifest = await readJson(
    path.join(targetDir, ".claude", ".bootstrap-manifest.json"),
  );
  assert.deepEqual(manifest.skills, []);
}

async function testSkillCollision() {
  const targetDir = await makeTarget("skill-collision");
  const skillSource = await makeSkillSource("collision-source");
  await writeSkill(skillSource, ["skills", "test"], {
    description: "Collides with base test skill.",
    license: "MIT",
    body: "Different test skill content.",
  });

  const result = runBootstrap(targetDir, [
    "--skill-source",
    skillSource,
    "--skill",
    "test",
    "--agents",
    "claude",
  ]);

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Skill file collision/);
}

async function testListSkills() {
  const targetDir = await makeTarget("list-skills");
  const skillSource = await makeSkillSource("list-source");
  await writeSkill(skillSource, ["skills", "direct-skill"], {
    description: "A direct skill.",
    license: "ISC",
    body: "Direct skill content.",
  });
  await writeSkill(skillSource, ["skills", ".curated", "curated-skill"], {
    description: "A curated skill.",
    license: "BSD-3-Clause",
    body: "Curated skill content.",
  });

  const result = spawnSync(process.execPath, [
    path.join(repoRoot, "bin", "cli.js"),
    "--skill-source",
    skillSource,
    "--list-skills",
  ], {
    cwd: targetDir,
    encoding: "utf8",
  });

  assertSuccess(result);
  assert.match(result.stdout, /direct-skill/);
  assert.match(result.stdout, /curated-skill/);
  assert.ok(
    !existsSync(path.join(targetDir, ".claude")),
    "--list-skills should not scaffold files",
  );
}

async function testListSkillsSkipsBrokenSymlinks() {
  const targetDir = await makeTarget("list-skills-broken-symlink");
  const skillSource = await makeSkillSource("broken-symlink-source");
  await writeSkill(skillSource, ["skills", "valid-skill"], {
    description: "A valid skill.",
    license: "MIT",
    body: "Valid skill content.",
  });
  await mkdir(path.join(skillSource, "skills", ".experimental"), {
    recursive: true,
  });
  await symlink(
    path.join(skillSource, "missing-top-level"),
    path.join(skillSource, "skills", "broken-top-level"),
    "dir",
  );
  await symlink(
    path.join(skillSource, "missing-nested"),
    path.join(skillSource, "skills", ".experimental", "broken-nested"),
    "dir",
  );

  const result = spawnSync(process.execPath, [
    path.join(repoRoot, "bin", "cli.js"),
    "--skill-source",
    skillSource,
    "--list-skills",
  ], {
    cwd: targetDir,
    encoding: "utf8",
  });

  assertSuccess(result);
  assert.match(result.stdout, /valid-skill/);
  assert.doesNotMatch(result.stdout, /broken-top-level/);
  assert.doesNotMatch(result.stdout, /broken-nested/);
}

async function testSkillSourceRejectsLeadingDashSpec() {
  const targetDir = await makeTarget("skill-leading-dash-source");
  const result = runBootstrap(targetDir, [
    "--skill-source",
    "-upload-pack=x.git",
    "--skill",
    "anything",
  ]);

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Invalid skill source/);
}

async function testSkillSourceRejectsLeadingDashRef() {
  const targetDir = await makeTarget("skill-leading-dash-ref");
  const result = runBootstrap(targetDir, [
    "--skill-source",
    "anthropics/skills#--upload-pack=x",
    "--skill",
    "anything",
  ]);

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Invalid skill source ref/);
}

async function testListSkillsAnthropicNetwork() {
  const targetDir = await makeTarget("list-skills-anthropic-network");
  const result = spawnSync(process.execPath, [
    path.join(repoRoot, "bin", "cli.js"),
    "--list-skills",
    "--skill-source",
    "anthropics/skills",
  ], {
    cwd: targetDir,
    encoding: "utf8",
    maxBuffer: 1024 * 1024,
  });

  assertSuccess(result);
  const listedSkills = result.stdout
    .split("\n")
    .filter((line) => line.startsWith("- "));
  assert.ok(
    listedSkills.length >= 10,
    `Expected at least 10 skills from anthropics/skills, got ${listedSkills.length}\n${result.stdout}`,
  );
}

async function makeTarget(name) {
  const targetDir = path.join(tmpRoot, name);
  await mkdir(targetDir, { recursive: true });
  return targetDir;
}

async function makeSkillSource(name) {
  const sourceDir = path.join(tmpRoot, name);
  await mkdir(path.join(sourceDir, "skills"), { recursive: true });
  return sourceDir;
}

async function writeSkill(sourceDir, relativeParts, skill) {
  const skillDir = path.join(sourceDir, ...relativeParts);
  await mkdir(skillDir, { recursive: true });
  await writeFile(
    path.join(skillDir, "SKILL.md"),
    `---\nname: ${relativeParts.at(-1)}\ndescription: ${skill.description}\nlicense: ${skill.license}\n---\n\n${skill.body}\n`,
    "utf8",
  );
}

function runBootstrap(targetDir, extraArgs = [], root = repoRoot) {
  return spawnSync(
    process.execPath,
    [
      path.join(root, "bin", "cli.js"),
      "--project-name",
      "Smoke Test Project",
      "--jira-project",
      "SMOKE",
      "--atlassian-site",
      "smoke-site",
      "--github-repo",
      "proofofwork-agency/smoke-test",
      ...extraArgs,
    ],
    {
      cwd: targetDir,
      encoding: "utf8",
    },
  );
}

function assertSuccess(result) {
  assert.equal(
    result.status,
    0,
    `CLI exited with ${result.status}\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`,
  );
}

async function readJson(filePath) {
  return JSON.parse(await readFile(filePath, "utf8"));
}

async function writeJson(filePath, value) {
  await writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}
