#!/usr/bin/env node
import { promises as fs } from "node:fs";
import path from "node:path";
import process from "node:process";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";

const usage = `Usage: pow-bootstrap [--force] [--project-name NAME] [--jira-project KEY] [--atlassian-site NAME] [--github-repo OWNER/REPO]

Scaffolds Claude project automation, MCP templates, environment examples, and a starter CLAUDE.md into the current directory.
Existing target files are not overwritten unless --force is passed.`;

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
    force: false,
    values: {
      PROJECT_NAME: process.env.PROJECT_NAME ?? "",
      JIRA_PROJECT: process.env.JIRA_PROJECT ?? "",
      ATLASSIAN_SITE_NAME: process.env.ATLASSIAN_SITE_NAME ?? "",
      GITHUB_REPO: process.env.GITHUB_REPO ?? "",
    },
  };

  parseArgs(process.argv.slice(2), options);
  await promptForMissingInputs(options.values);

  const missingInputs = getMissingInputs(options.values);
  if (missingInputs.length > 0) {
    console.error(`Missing required inputs: ${missingInputs.join(", ")}`);
    console.error("Provide them with flags or environment variables.");
    process.exit(1);
  }

  const binDir = path.dirname(fileURLToPath(import.meta.url));
  const templatesDir = path.join(binDir, "..", "templates");
  const targetDir = process.cwd();
  const targets = [
    path.join(targetDir, ".claude"),
    path.join(targetDir, ".mcp.json"),
    path.join(targetDir, ".env.example"),
    path.join(targetDir, ".gitignore"),
    path.join(targetDir, "CLAUDE.md"),
  ];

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

async function renderFile(src, dest, values) {
  await fs.mkdir(path.dirname(dest), { recursive: true });
  const template = await fs.readFile(src, "utf8");
  await fs.writeFile(dest, renderTemplate(template, values), "utf8");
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

main().catch((error) => {
  console.error(error.message || String(error));
  process.exit(1);
});
