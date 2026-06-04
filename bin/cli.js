#!/usr/bin/env node
import { promises as fs } from "node:fs";
import { execFile } from "node:child_process";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { createInterface } from "node:readline/promises";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

const execFileAsync = promisify(execFile);

const usage = `Usage: pow-bootstrap [--force] [--project-name NAME] [--jira-project KEY] [--atlassian-site NAME] [--github-repo OWNER/REPO] [--detect] [--pack NAME] [--profile NAME] [--list-packs] [--skill-source SPEC] [--skill NAME] [--agents LIST] [--list-skills] [--allow-nonfree] [--marketplace] [--agents-md]

Scaffolds Claude project automation, MCP templates, environment examples, and a starter CLAUDE.md into the current directory.
Existing target files are not overwritten unless --force is passed.`;

const defaultSkillSource = "anthropics/skills";
const defaultSkillAgents = ["claude", "codex"];
const allowedSkillLicenses = [
  "apache-2.0",
  "bsd-2-clause",
  "bsd-3-clause",
  "isc",
  "mit",
];
const agentSkillDirs = {
  claude: [".claude", "skills"],
  codex: [".agents", "skills"],
};
const marketplacePatch = {
  extraKnownMarketplaces: {
    "claude-plugins-official": {
      source: { source: "github", repo: "anthropics/claude-plugins-official" },
    },
    "claude-code-plugins": {
      source: { source: "github", repo: "anthropics/claude-code" },
    },
  },
};

const requiredInputs = [
  ["PROJECT_NAME", "Project name"],
  ["JIRA_PROJECT", "Jira project key"],
  ["ATLASSIAN_SITE_NAME", "Atlassian site name"],
  ["GITHUB_REPO", "GitHub repository (owner/repo)"],
];

const flagToInput = new Map([
  ["--project-name", "PROJECT_NAME"],
  ["--jira-project", "JIRA_PROJECT"],
  ["--atlassian-site", "ATLASSIAN_SITE_NAME"],
  ["--github-repo", "GITHUB_REPO"],
]);

async function main() {
  const options = {
    detect: false,
    force: false,
    agentsMd: false,
    agents: [...defaultSkillAgents],
    allowNonfree: false,
    listPacks: false,
    listSkills: false,
    marketplace: false,
    packs: [],
    profile: "",
    skillSource: defaultSkillSource,
    skillSourceProvided: false,
    skills: [],
    values: {
      PROJECT_NAME: process.env.PROJECT_NAME ?? "",
      JIRA_PROJECT: process.env.JIRA_PROJECT ?? "",
      ATLASSIAN_SITE_NAME: process.env.ATLASSIAN_SITE_NAME ?? "",
      GITHUB_REPO: process.env.GITHUB_REPO ?? "",
    },
  };

  parseArgs(process.argv.slice(2), options);

  const binDir = path.dirname(fileURLToPath(import.meta.url));
  const templatesDir = path.join(binDir, "..", "templates");
  const targetDir = process.cwd();
  const catalog = await loadCatalog(templatesDir);

  if (options.listPacks) {
    await printPackList(templatesDir, catalog);
    return;
  }

  if (options.listSkills) {
    await withSkillSource(options, async (source) => {
      const skills = await discoverSkills(source.path);
      printSkillList(skills);
    });
    return;
  }

  await promptForMissingInputs(options.values);

  const missingInputs = getMissingInputs(options.values);
  if (missingInputs.length > 0) {
    console.error(`Missing required inputs: ${missingInputs.join(", ")}`);
    console.error("Provide them with flags or environment variables.");
    process.exit(1);
  }

  const packFeatureEngaged = isPackFeatureEngaged(options);
  const skillFeatureEngaged = isSkillFeatureEngaged(options);
  const signals = options.detect ? await detectSignals(targetDir) : emptySignals();
  const selection = packFeatureEngaged
    ? await selectPacks(templatesDir, catalog, signals, options)
    : { detectEnabled: false, packs: [] };
  const skillSelection = skillFeatureEngaged
    ? await selectSkills(options)
    : emptySkillSelection(options);
  const targets = [
    path.join(targetDir, ".claude"),
    path.join(targetDir, ".mcp.json"),
    path.join(targetDir, ".env.example"),
    path.join(targetDir, ".gitignore"),
    path.join(targetDir, "CLAUDE.md"),
  ];
  if (skillFeatureEngaged && options.agents.includes("codex")) {
    targets.push(path.join(targetDir, ".agents"));
  }
  if (options.agentsMd) {
    targets.push(path.join(targetDir, "AGENTS.md"));
  }

  if (options.force) {
    for (const target of targets) {
      await fs.rm(target, { recursive: true, force: true });
    }
  } else {
    for (const target of targets) {
      if (await pathExists(target)) {
        console.error(`Refusing to overwrite existing path: ${target}`);
        console.error("Re-run with --force to replace scaffold-managed files.");
        process.exit(1);
      }
    }
  }

  await renderTree(
    path.join(templatesDir, ".claude"),
    path.join(targetDir, ".claude"),
    options.values,
  );

  if (packFeatureEngaged) {
    for (const selectedPack of selection.packs) {
      await mergePack(selectedPack, targetDir, options.values);
    }

    await applySettingsPatches(
      path.join(targetDir, ".claude", "settings.json"),
      selection.packs,
    );
  }

  if (skillFeatureEngaged) {
    await installSelectedSkills(skillSelection, targetDir);
  }

  if (options.marketplace) {
    await applyMarketplaceConfig(path.join(targetDir, ".claude", "settings.json"));
  }

  if (packFeatureEngaged || skillFeatureEngaged || options.marketplace) {
    await writeBootstrapManifest(
      path.join(targetDir, ".claude", ".bootstrap-manifest.json"),
      options,
      signals,
      selection,
      skillSelection,
    );
  }

  await renderFile(
    path.join(templatesDir, ".mcp.json.template"),
    path.join(targetDir, ".mcp.json"),
    options.values,
  );
  await renderFile(
    path.join(templatesDir, ".env.example"),
    path.join(targetDir, ".env.example"),
    options.values,
  );
  await renderFile(
    path.join(templatesDir, "gitignore"),
    path.join(targetDir, ".gitignore"),
    options.values,
  );
  await renderFile(
    path.join(templatesDir, "CLAUDE.md.template"),
    path.join(targetDir, "CLAUDE.md"),
    options.values,
  );
  if (options.agentsMd) {
    await renderFile(
      path.join(templatesDir, "AGENTS.md.template"),
      path.join(targetDir, "AGENTS.md"),
      options.values,
    );
  }

  const packSummary = formatPackSummary(selection.packs);
  if (packSummary) {
    console.log(`Optional packs selected: ${packSummary}.`);
    if (options.detect) {
      console.log("Pack auto-detection was enabled by --detect.");
    }
  } else if (packFeatureEngaged) {
    console.log("Optional pack feature engaged; no packs selected.");
  }
  const skillSummary = formatSkillSummary(skillSelection.skills);
  if (skillSummary) {
    console.log(`External skills installed: ${skillSummary}.`);
  } else if (skillFeatureEngaged) {
    console.log("External skill feature engaged; no skills installed.");
  }
  if (options.marketplace) {
    console.log(
      `Marketplaces declared in .claude/settings.json: ${Object.keys(marketplacePatch.extraKnownMarketplaces).join(", ")}.`,
    );
  }
  if (options.agentsMd) {
    console.log("Wrote AGENTS.md (Codex project instructions).");
  }

  console.log(`Scaffold complete for ${options.values.PROJECT_NAME}.

Next steps:
1. Fill JIRA_EMAIL and JIRA_API_TOKEN in your local .env file.
2. Verify .mcp.json uses ATLASSIAN_SITE_NAME=${options.values.ATLASSIAN_SITE_NAME}.
3. Review .claude/settings.json before enabling project automation.
4. Connect the repository remote when ready: ${options.values.GITHUB_REPO}.`);
}

function parseArgs(args, options) {
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];

    if (arg === "--force") {
      options.force = true;
      continue;
    }

    if (arg === "--detect" || arg === "--auto-detect") {
      options.detect = true;
      continue;
    }

    if (arg === "--list-packs") {
      options.listPacks = true;
      continue;
    }

    if (arg === "--list-skills") {
      options.listSkills = true;
      continue;
    }

    if (arg === "--allow-nonfree") {
      options.allowNonfree = true;
      continue;
    }

    if (arg === "--marketplace") {
      options.marketplace = true;
      continue;
    }

    if (arg === "--agents-md") {
      options.agentsMd = true;
      continue;
    }

    if (arg === "--pack") {
      const value = args[i + 1] ?? "";
      if (value === "" || value.startsWith("--")) {
        console.error(`Missing value for argument: ${arg}`);
        console.error(usage);
        process.exit(1);
      }
      options.packs.push(...splitPackNames(value));
      i += 1;
      continue;
    }

    if (arg === "--skill-source") {
      const value = args[i + 1] ?? "";
      if (value === "" || value.startsWith("--")) {
        console.error(`Missing value for argument: ${arg}`);
        console.error(usage);
        process.exit(1);
      }
      options.skillSource = value;
      options.skillSourceProvided = true;
      i += 1;
      continue;
    }

    if (arg === "--skill") {
      const value = args[i + 1] ?? "";
      if (value === "" || value.startsWith("--")) {
        console.error(`Missing value for argument: ${arg}`);
        console.error(usage);
        process.exit(1);
      }
      options.skills.push(...splitNames(value));
      i += 1;
      continue;
    }

    if (arg === "--agents") {
      const value = args[i + 1] ?? "";
      if (value === "" || value.startsWith("--")) {
        console.error(`Missing value for argument: ${arg}`);
        console.error(usage);
        process.exit(1);
      }
      options.agents = parseAgents(value);
      i += 1;
      continue;
    }

    if (arg === "--profile") {
      const value = args[i + 1] ?? "";
      if (value === "" || value.startsWith("--")) {
        console.error(`Missing value for argument: ${arg}`);
        console.error(usage);
        process.exit(1);
      }
      options.profile = value;
      i += 1;
      continue;
    }

    if (arg === "-h" || arg === "--help") {
      console.log(usage);
      process.exit(0);
    }

    if (flagToInput.has(arg)) {
      const value = args[i + 1] ?? "";
      if (value === "" || value.startsWith("--")) {
        console.error(`Missing value for argument: ${arg}`);
        console.error(usage);
        process.exit(1);
      }
      options.values[flagToInput.get(arg)] = value;
      i += 1;
      continue;
    }

    console.error(`Unknown argument: ${arg}`);
    console.error(usage);
    process.exit(1);
  }
}

function splitPackNames(value) {
  return splitNames(value);
}

function splitNames(value) {
  return value
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean);
}

function parseAgents(value) {
  const agents = splitNames(value);
  if (agents.length === 0) {
    throw new Error("--agents requires at least one target");
  }

  for (const agent of agents) {
    if (!agentSkillDirs[agent]) {
      throw new Error(`Unknown agent target: ${agent}`);
    }
  }

  return dedupeStrings(agents);
}

function isPackFeatureEngaged(options) {
  return options.detect || options.packs.length > 0 || Boolean(options.profile);
}

function isSkillFeatureEngaged(options) {
  return options.skillSourceProvided || options.skills.length > 0;
}

async function promptForMissingInputs(values) {
  if (!process.stdin.isTTY) {
    return;
  }

  const rl = createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  try {
    for (const [key, label] of requiredInputs) {
      if (!values[key]) {
        values[key] = await rl.question(`${label}: `);
      }
    }
  } finally {
    rl.close();
  }
}

function getMissingInputs(values) {
  return requiredInputs
    .map(([key]) => key)
    .filter((key) => !values[key]);
}

async function pathExists(target) {
  try {
    await fs.access(target);
    return true;
  } catch (error) {
    if (error && error.code === "ENOENT") {
      return false;
    }
    throw error;
  }
}

async function renderTree(srcDir, destDir, values) {
  const entries = await fs.readdir(srcDir, { withFileTypes: true });

  for (const entry of entries) {
    const src = path.join(srcDir, entry.name);
    const dest = path.join(destDir, entry.name);

    if (entry.isDirectory()) {
      await renderTree(src, dest, values);
      continue;
    }

    if (entry.isFile()) {
      await renderFile(src, dest, values);
    }
  }
}

async function renderFile(src, dest, values, options = {}) {
  await fs.mkdir(path.dirname(dest), { recursive: true });
  const template = await fs.readFile(src, "utf8");
  const rendered = renderTemplate(template, values);

  if (options.failOnCollision && (await pathExists(dest))) {
    const collision = await findFileCollision(dest, rendered);
    if (collision) {
      throw new Error(
        `${options.collisionLabel || "Pack file"} collision at ${collision} from ${options.sourceLabel || src}`,
      );
    }
    return;
  }

  await fs.writeFile(dest, rendered, "utf8");
}

function renderTemplate(template, values) {
  return template
    .split("${PROJECT_NAME}")
    .join(values.PROJECT_NAME)
    .split("${JIRA_PROJECT}")
    .join(values.JIRA_PROJECT)
    .split("${ATLASSIAN_SITE_NAME}")
    .join(values.ATLASSIAN_SITE_NAME)
    .split("${GITHUB_REPO}")
    .join(values.GITHUB_REPO);
}

async function loadCatalog(templatesDir) {
  const catalogPath = path.join(templatesDir, "catalog.json");
  if (!(await pathExists(catalogPath))) {
    return { profiles: {}, packs: [] };
  }

  const catalog = JSON.parse(await fs.readFile(catalogPath, "utf8"));
  return {
    profiles: catalog.profiles || {},
    packs: Array.isArray(catalog.packs) ? catalog.packs : [],
  };
}

async function printPackList(templatesDir, catalog) {
  const packNames = new Set(catalog.packs.map((entry) => entry.pack));
  const packsDir = path.join(templatesDir, "packs");

  if (await pathExists(packsDir)) {
    const entries = await fs.readdir(packsDir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isDirectory()) {
        packNames.add(entry.name);
      }
    }
  }

  console.log("Available packs:");
  for (const packName of [...packNames].sort()) {
    const pack = await loadPack(templatesDir, packName);
    const provides = pack.provides.length
      ? ` Provides: ${pack.provides.join(", ")}.`
      : "";
    console.log(`- ${pack.name}: ${pack.description}${provides}`);
  }

  const profileEntries = Object.entries(catalog.profiles);
  if (profileEntries.length > 0) {
    console.log("\nAvailable profiles:");
    for (const [name, profile] of profileEntries.sort(([a], [b]) =>
      a.localeCompare(b),
    )) {
      const packs = Array.isArray(profile.packs)
        ? profile.packs.join(", ")
        : "";
      console.log(`- ${name}: ${profile.description || ""} Packs: ${packs}`);
    }
  }
}

async function selectPacks(templatesDir, catalog, signals, options) {
  const selected = new Map();

  function addPack(name, reason) {
    if (!selected.has(name)) {
      selected.set(name, []);
    }
    selected.get(name).push(reason);
  }

  const profile = options.profile ? catalog.profiles[options.profile] : null;

  if (options.profile) {
    if (!profile) {
      throw new Error(`Unknown profile: ${options.profile}`);
    }
    for (const packName of profile.packs || []) {
      addPack(packName, `profile:${options.profile}`);
    }
  }

  const detectEnabled = options.detect && (!profile || profile.detect !== false);
  if (detectEnabled) {
    for (const entry of catalog.packs) {
      const reason = matchPack(entry.when || {}, signals);
      if (reason) {
        addPack(entry.pack, reason);
      }
    }
  }

  for (const packName of options.packs) {
    addPack(packName, "explicit");
  }

  const packs = [];
  for (const [name, reasons] of selected.entries()) {
    const pack = await loadPack(templatesDir, name);
    packs.push({ ...pack, reasons: dedupeStrings(reasons) });
  }

  return { detectEnabled, packs };
}

async function loadPack(templatesDir, packName) {
  validatePackName(packName);

  const packDir = path.join(templatesDir, "packs", packName);
  const packJsonPath = path.join(packDir, "pack.json");
  if (!(await pathExists(packJsonPath))) {
    throw new Error(`Unknown pack: ${packName}`);
  }

  const packJson = JSON.parse(await fs.readFile(packJsonPath, "utf8"));
  return {
    name: packJson.name || packName,
    description: packJson.description || "",
    dir: packDir,
    provides: Array.isArray(packJson.provides) ? packJson.provides : [],
    settingsPatch: packJson.settingsPatch || null,
  };
}

function validatePackName(packName) {
  if (!/^[a-z0-9][a-z0-9_-]*$/i.test(packName)) {
    throw new Error(`Invalid pack name: ${packName}`);
  }
}

function matchPack(when, signals) {
  if (when.always) {
    return "always";
  }

  for (const depName of when.anyDep || []) {
    if (signals.dependencyNames.includes(depName)) {
      return `dependency:${depName}`;
    }
  }

  for (const pattern of when.anyFile || []) {
    const matchedFile = signals.files.find((file) => globMatches(pattern, file));
    if (matchedFile) {
      return `file:${pattern}`;
    }
  }

  return "";
}

async function mergePack(pack, targetDir, values) {
  const claudeDir = path.join(pack.dir, ".claude");
  if (!(await pathExists(claudeDir))) {
    return;
  }

  await renderPackTree(
    claudeDir,
    path.join(targetDir, ".claude"),
    values,
    pack.name,
  );
}

async function renderPackTree(srcDir, destDir, values, packName) {
  const entries = await fs.readdir(srcDir, { withFileTypes: true });

  for (const entry of entries) {
    const src = path.join(srcDir, entry.name);
    const dest = path.join(destDir, entry.name);

    if (entry.isDirectory()) {
      await renderPackTree(src, dest, values, packName);
      continue;
    }

    if (entry.isFile()) {
      await renderFile(src, dest, values, {
        collisionLabel: "Pack file",
        failOnCollision: true,
        sourceLabel: `pack:${packName}`,
      });
    }
  }
}

async function applySettingsPatches(settingsPath, packs) {
  const patches = packs
    .map((pack) => pack.settingsPatch)
    .filter((patch) => patch && Object.keys(patch).length > 0);

  if (patches.length === 0) {
    return;
  }

  const settings = JSON.parse(await fs.readFile(settingsPath, "utf8"));
  for (const patch of patches) {
    mergeSettings(settings, patch);
  }
  await fs.writeFile(settingsPath, `${JSON.stringify(settings, null, 2)}\n`, "utf8");
}

function mergeSettings(target, patch, trail = []) {
  for (const [key, value] of Object.entries(patch)) {
    const nextTrail = [...trail, key];

    if (!(key in target)) {
      target[key] = cloneJson(value);
      continue;
    }

    const existing = target[key];
    if (Array.isArray(existing) && Array.isArray(value)) {
      target[key] = dedupeJsonValues([...existing, ...value]);
      continue;
    }

    if (isPlainObject(existing) && isPlainObject(value)) {
      mergeSettings(existing, value, nextTrail);
      continue;
    }

    if (JSON.stringify(existing) === JSON.stringify(value)) {
      continue;
    }

    throw new Error(`settingsPatch collision at ${nextTrail.join(".")}`);
  }
}

async function selectSkills(options) {
  return withSkillSource(options, async (source) => {
    const availableSkills = await discoverSkills(source.path);
    const availableByName = new Map(
      availableSkills.map((skill) => [skill.name, skill]),
    );
    const selectedSkills = [];

    for (const skillName of dedupeStrings(options.skills)) {
      validateSkillName(skillName);
      const skill = availableByName.get(skillName);
      if (!skill) {
        throw new Error(`Unknown skill: ${skillName}`);
      }

      if (!skill.license.allowed && !options.allowNonfree) {
        console.warn(
          `Skipping skill ${skillName}: license ${skill.license.value} is not recognized as OSS. Pass --allow-nonfree to install it.`,
        );
        continue;
      }

      selectedSkills.push({
        ...skill,
        installedInto: installTargetsForAgents(options.agents, skill.name),
        ref: source.ref,
        resolvedCommit: source.resolvedCommit,
        source: source.input,
      });
    }

    return {
      agents: options.agents,
      source: {
        input: source.input,
        ref: source.ref,
        resolvedCommit: source.resolvedCommit,
        type: source.type,
      },
      skills: selectedSkills,
    };
  });
}

function emptySkillSelection(options) {
  return {
    agents: options.agents,
    source: {
      input: options.skillSource,
      ref: null,
      resolvedCommit: null,
      type: null,
    },
    skills: [],
  };
}

async function withSkillSource(options, callback) {
  const sourceSpec = await parseSkillSourceSpec(options.skillSource);
  let sourceDir = sourceSpec.path;
  let tempDir = "";

  try {
    if (sourceSpec.type === "git") {
      tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "pow-skills-"));
      sourceDir = path.join(tempDir, "source");
      await cloneSkillSource(sourceSpec, sourceDir);
    }

    const resolvedCommit = await resolveGitCommit(sourceDir);
    return await callback({
      input: sourceSpec.input,
      path: sourceDir,
      ref: sourceSpec.ref,
      resolvedCommit,
      type: sourceSpec.type,
    });
  } finally {
    if (tempDir) {
      await fs.rm(tempDir, { recursive: true, force: true });
    }
  }
}

async function parseSkillSourceSpec(rawSpec) {
  const input = rawSpec || defaultSkillSource;
  const { base, ref } = splitRef(input);
  const expandedBase = expandHome(base);

  if (isLocalSkillSource(expandedBase) || (await pathExists(expandedBase))) {
    return {
      input,
      path: path.resolve(expandedBase),
      ref,
      type: "local",
    };
  }

  return {
    cloneUrl: toGitCloneUrl(base),
    input,
    path: null,
    ref,
    type: "git",
  };
}

function splitRef(spec) {
  const hashIndex = spec.lastIndexOf("#");
  if (hashIndex <= 0 || hashIndex === spec.length - 1) {
    return { base: spec, ref: null };
  }

  return {
    base: spec.slice(0, hashIndex),
    ref: spec.slice(hashIndex + 1),
  };
}

function expandHome(value) {
  if (value === "~") {
    return os.homedir();
  }

  if (value.startsWith("~/")) {
    return path.join(os.homedir(), value.slice(2));
  }

  return value;
}

function isLocalSkillSource(spec) {
  return (
    path.isAbsolute(spec) ||
    spec.startsWith(".") ||
    spec.startsWith("..") ||
    spec.startsWith("/")
  );
}

function toGitCloneUrl(spec) {
  assertNotFlag(spec, "skill source");

  if (/^https:\/\/[^\s]+$/i.test(spec)) {
    return spec;
  }

  if (/^ssh:\/\/[^\s]+$/i.test(spec)) {
    return spec;
  }

  if (/^git@[^:\s]+:[^\s]+$/i.test(spec)) {
    return spec;
  }

  if (/^[^/\s]+\/[^/\s]+$/.test(spec)) {
    return `https://github.com/${spec}.git`;
  }

  throw new Error(`Unsupported skill source: ${spec}`);
}

async function cloneSkillSource(sourceSpec, destDir) {
  const args = ["clone", "--depth", "1"];
  if (sourceSpec.ref) {
    assertNotFlag(sourceSpec.ref, "skill source ref");
    args.push("--branch", sourceSpec.ref);
  }
  assertNotFlag(sourceSpec.cloneUrl, "skill source");
  args.push("--", sourceSpec.cloneUrl, destDir);
  await runGit(args, process.cwd());
}

function assertNotFlag(value, label) {
  if (typeof value !== "string" || value.startsWith("-")) {
    throw new Error(`Invalid ${label}: must not start with '-'`);
  }
}

async function resolveGitCommit(sourceDir) {
  try {
    const { stdout } = await runGit(["rev-parse", "HEAD"], sourceDir);
    return stdout.trim() || null;
  } catch {
    return null;
  }
}

async function runGit(args, cwd) {
  return execFileAsync("git", args, {
    cwd,
    maxBuffer: 1024 * 1024,
  });
}

async function discoverSkills(sourceDir) {
  const skillsRoot = path.join(sourceDir, "skills");
  if (!(await pathExists(skillsRoot))) {
    throw new Error(`Skill source has no skills directory: ${sourceDir}`);
  }

  const skills = [];
  const firstLevel = await fs.readdir(skillsRoot, { withFileTypes: true });
  for (const entry of firstLevel) {
    if (entry.isSymbolicLink() || !entry.isDirectory()) {
      continue;
    }

    const entryDir = path.join(skillsRoot, entry.name);
    const skill = await readSkill(entry.name, entryDir, sourceDir);
    if (skill) {
      skills.push(skill);
      continue;
    }

    const secondLevel = await readSkillDirEntries(entryDir);
    for (const nestedEntry of secondLevel) {
      if (nestedEntry.isSymbolicLink() || !nestedEntry.isDirectory()) {
        continue;
      }

      const nestedDir = path.join(entryDir, nestedEntry.name);
      const nestedSkill = await readSkill(nestedEntry.name, nestedDir, sourceDir);
      if (nestedSkill) {
        skills.push(nestedSkill);
      }
    }
  }

  return skills.sort((a, b) => a.name.localeCompare(b.name));
}

async function readSkillDirEntries(dirPath) {
  try {
    return await fs.readdir(dirPath, { withFileTypes: true });
  } catch (error) {
    if (error && (error.code === "ENOENT" || error.code === "ENOTDIR")) {
      return [];
    }
    throw error;
  }
}

async function readSkill(name, skillDir, sourceDir) {
  const skillMdPath = path.join(skillDir, "SKILL.md");
  if (!(await pathExists(skillMdPath))) {
    return null;
  }

  const skillMd = await fs.readFile(skillMdPath, "utf8");
  const frontmatter = parseFrontmatter(skillMd);
  const license = await detectSkillLicense(skillDir, sourceDir, frontmatter);

  return {
    description: frontmatter.description || "",
    dir: skillDir,
    license,
    name,
  };
}

function parseFrontmatter(markdown) {
  if (!markdown.startsWith("---\n")) {
    return {};
  }

  const endIndex = markdown.indexOf("\n---", 4);
  if (endIndex === -1) {
    return {};
  }

  const frontmatter = {};
  for (const line of markdown.slice(4, endIndex).split("\n")) {
    const match = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!match) {
      continue;
    }

    const [, key, rawValue] = match;
    frontmatter[key] = rawValue.trim().replace(/^["']|["']$/g, "");
  }

  return frontmatter;
}

async function detectSkillLicense(skillDir, sourceDir, frontmatter) {
  const candidates = [
    frontmatter.license,
    frontmatter.LICENSE,
    await readOptionalLicense(path.join(skillDir, "LICENSE.txt")),
    await readOptionalLicense(path.join(skillDir, "LICENSE")),
    await readOptionalLicense(path.join(sourceDir, "LICENSE.txt")),
    await readOptionalLicense(path.join(sourceDir, "LICENSE")),
  ].filter(Boolean);

  for (const candidate of candidates) {
    const licenseId = normalizeLicense(candidate);
    if (licenseId !== "unknown") {
      return {
        allowed: allowedSkillLicenses.includes(licenseId),
        source: candidate,
        value: licenseId,
      };
    }
  }

  return {
    allowed: false,
    source: null,
    value: "unknown",
  };
}

async function readOptionalLicense(filePath) {
  if (!(await pathExists(filePath))) {
    return "";
  }

  return fs.readFile(filePath, "utf8");
}

function normalizeLicense(value) {
  const text = String(value).toLowerCase();
  if (
    /\bsource[\s-]*available\b/i.test(text) ||
    /\bproprietary\b/i.test(text) ||
    /\ball rights reserved\b/i.test(text) ||
    /\bnon[\s-]*commercial\b/i.test(text) ||
    /\bnoncommercial\b/i.test(text)
  ) {
    return "source-available";
  }
  if (
    /\bapache-2\.0\b/i.test(text) ||
    /\bapache license,?\s+version 2\.0\b/i.test(text)
  ) {
    return "apache-2.0";
  }
  if (
    /\bmit\b/i.test(text) ||
    /\bpermission is hereby granted\b/i.test(text)
  ) {
    return "mit";
  }
  if (/\bbsd-2-clause\b/i.test(text)) {
    return "bsd-2-clause";
  }
  if (
    /\bbsd-3-clause\b/i.test(text) ||
    /\bredistribution and use in source and binary forms\b/i.test(text)
  ) {
    return "bsd-3-clause";
  }
  if (
    /\bisc\b/i.test(text) ||
    /\bisc license\b/i.test(text)
  ) {
    return "isc";
  }
  return "unknown";
}

function printSkillList(skills) {
  console.log("Available skills:");
  for (const skill of skills) {
    const description = skill.description ? `: ${skill.description}` : "";
    console.log(`- ${skill.name}${description} [${skill.license.value}]`);
  }
}

async function installSelectedSkills(selection, targetDir) {
  for (const skill of selection.skills) {
    for (const installTarget of skill.installedInto) {
      await copySkillTree(
        skill.dir,
        path.join(targetDir, installTarget),
        skill.name,
      );
    }
  }
}

async function copySkillTree(srcDir, destDir, skillName) {
  const entries = await fs.readdir(srcDir, { withFileTypes: true });
  await fs.mkdir(destDir, { recursive: true });

  for (const entry of entries) {
    const src = path.join(srcDir, entry.name);
    const dest = path.join(destDir, entry.name);

    if (entry.isDirectory()) {
      await copySkillTree(src, dest, skillName);
      continue;
    }

    if (entry.isFile()) {
      const content = await fs.readFile(src);
      const collision = await findFileCollision(dest, content);
      if (collision) {
        throw new Error(`Skill file collision at ${collision} from skill:${skillName}`);
      }
      if (!(await pathExists(dest))) {
        await fs.mkdir(path.dirname(dest), { recursive: true });
        await fs.writeFile(dest, content);
      }
    }
  }
}

async function findFileCollision(dest, content) {
  if (!(await pathExists(dest))) {
    return "";
  }

  const existing = await fs.readFile(dest);
  const nextContent = Buffer.isBuffer(content) ? content : Buffer.from(content);
  return existing.equals(nextContent) ? "" : dest;
}

function installTargetsForAgents(agents, skillName) {
  return agents.map((agent) => path.join(...agentSkillDirs[agent], skillName));
}

function validateSkillName(skillName) {
  if (!/^[a-z0-9][a-z0-9_-]*$/i.test(skillName)) {
    throw new Error(`Invalid skill name: ${skillName}`);
  }
}

async function applyMarketplaceConfig(settingsPath) {
  const settings = JSON.parse(await fs.readFile(settingsPath, "utf8"));
  mergeSettings(settings, marketplacePatch);
  await fs.writeFile(settingsPath, `${JSON.stringify(settings, null, 2)}\n`, "utf8");
}

async function writeBootstrapManifest(
  manifestPath,
  options,
  signals,
  selection,
  skillSelection = emptySkillSelection(options),
) {
  const manifest = {
    version: 1,
    defaults: {
      detect: options.detect,
      effectiveDetect: selection.detectEnabled,
      profile: options.profile || null,
      explicitPacks: options.packs,
      allowNonfreeSkills: options.allowNonfree,
      skillAgents: options.agents,
      skillSource: options.skillSource,
    },
    signals: {
      dependencies: signals.dependencyNames,
      lockfiles: signals.lockfiles,
      filesScanned: signals.files.length,
      hasGithubWorkflows: signals.hasGithubWorkflows,
    },
    packs: selection.packs.map((pack) => ({
      name: pack.name,
      description: pack.description,
      provides: pack.provides,
      reasons: pack.reasons,
    })),
    skills: skillSelection.skills.map((skill) => ({
      name: skill.name,
      source: skill.source,
      ref: skill.ref,
      resolvedCommit: skill.resolvedCommit,
      installedInto: skill.installedInto,
      license: skill.license.value,
    })),
    marketplaces: options.marketplace
      ? Object.keys(marketplacePatch.extraKnownMarketplaces)
      : [],
  };

  await fs.writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
}

async function detectSignals(targetDir) {
  const packageJson = await readPackageJson(path.join(targetDir, "package.json"));
  const dependencyNames = Object.keys({
    ...(packageJson.dependencies || {}),
    ...(packageJson.devDependencies || {}),
  }).sort();
  const files = await listProjectFiles(targetDir);
  const lockfiles = [
    "package-lock.json",
    "pnpm-lock.yaml",
    "yarn.lock",
    "bun.lock",
    "bun.lockb",
  ].filter((lockfile) => files.includes(lockfile));

  return {
    dependencyNames,
    files,
    lockfiles,
    hasGithubWorkflows: files.some((file) =>
      file.startsWith(".github/workflows/"),
    ),
  };
}

function emptySignals() {
  return {
    dependencyNames: [],
    files: [],
    lockfiles: [],
    hasGithubWorkflows: false,
  };
}

async function readPackageJson(packageJsonPath) {
  if (!(await pathExists(packageJsonPath))) {
    return {};
  }

  try {
    return JSON.parse(await fs.readFile(packageJsonPath, "utf8"));
  } catch (error) {
    throw new Error(`Unable to parse package.json: ${error.message}`);
  }
}

async function listProjectFiles(targetDir) {
  const files = [];
  await walkProject(targetDir, "", files);
  return files.sort();
}

async function walkProject(rootDir, relativeDir, files) {
  const currentDir = path.join(rootDir, relativeDir);
  const entries = await fs.readdir(currentDir, { withFileTypes: true });

  for (const entry of entries) {
    const relativePath = toPosixPath(path.join(relativeDir, entry.name));

    if (entry.isDirectory()) {
      if (shouldSkipSignalDir(entry.name)) {
        continue;
      }
      await walkProject(rootDir, relativePath, files);
      continue;
    }

    if (entry.isFile()) {
      files.push(relativePath);
    }
  }
}

function shouldSkipSignalDir(name) {
  return new Set([
    ".claude",
    ".git",
    ".next",
    ".worktrees",
    "build",
    "dist",
    "node_modules",
  ]).has(name);
}

function globMatches(pattern, filePath) {
  return matchGlobSegments(
    toPosixPath(pattern).split("/"),
    toPosixPath(filePath).split("/"),
  );
}

function matchGlobSegments(patternSegments, fileSegments) {
  if (patternSegments.length === 0) {
    return fileSegments.length === 0;
  }

  const [segment, ...restPattern] = patternSegments;
  if (segment === "**") {
    if (matchGlobSegments(restPattern, fileSegments)) {
      return true;
    }
    return (
      fileSegments.length > 0 &&
      matchGlobSegments(patternSegments, fileSegments.slice(1))
    );
  }

  if (fileSegments.length === 0) {
    return false;
  }

  return (
    matchGlobSegment(segment, fileSegments[0]) &&
    matchGlobSegments(restPattern, fileSegments.slice(1))
  );
}

function matchGlobSegment(pattern, value) {
  const escaped = pattern
    .split("*")
    .map((part) => part.replace(/[.+^${}()|[\]\\]/g, "\\$&"))
    .join("[^/]*");
  return new RegExp(`^${escaped}$`).test(value);
}

function toPosixPath(filePath) {
  return filePath.split(path.sep).join("/");
}

function formatPackSummary(packs) {
  return packs
    .map((pack) => `${pack.name} (${pack.reasons.join(", ")})`)
    .join(", ");
}

function formatSkillSummary(skills) {
  return skills
    .map((skill) => `${skill.name} (${skill.installedInto.join(", ")})`)
    .join(", ");
}

function dedupeStrings(values) {
  return [...new Set(values)];
}

function dedupeJsonValues(values) {
  const seen = new Set();
  const result = [];

  for (const value of values) {
    const key = JSON.stringify(value);
    if (!seen.has(key)) {
      seen.add(key);
      result.push(value);
    }
  }

  return result;
}

function isPlainObject(value) {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value)
  );
}

function cloneJson(value) {
  return JSON.parse(JSON.stringify(value));
}

main().catch((error) => {
  console.error(error.message || String(error));
  process.exit(1);
});
