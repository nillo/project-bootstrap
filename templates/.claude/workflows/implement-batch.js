export const meta = {
  name: "implement-batch",
  description:
    "Implement a list of Jira stories in dependency-ordered waves: independent stories build in parallel (one git worktree each), dependents wait for their blockers to merge first. Within a wave builds run concurrently but merges are serialized (a branch-protected main can't be raced). Mirrors the /implement skill (claim -> In Progress -> developer/qa/review gates -> PR + green CI -> merge -> Jira transition) but keeps intermediate state in script vars instead of the main context. Autonomous through merge: on green CI it squash-merges and transitions Jira; if branch protection rejects the merge it fail-stops that one story (leaving the green PR open) without killing the wave. Project specifics (key, CI matrix, package manager, base branch) are auto-detected at runtime, so this works in any project scaffolded from project-bootstrap.",
  phases: [
    { title: "Select", detail: "detect project config; resolve story list (args or capped Jira auto-select)" },
    { title: "Plan", detail: "Jira 'is blocked by' links + inference, Kahn-layered into topological waves" },
    { title: "Implement", detail: "git-ops setup -> developer (TDD) -> qa (detected verify matrix) -> parallel review lenses -> repair/re-qa circuit breaker, parallel within a wave" },
    { title: "Release", detail: "per-story commit/push/PR + poll CI green, then serialized squash-merge on green with branch-protection fallback, Jira transition, worktree cleanup" },
  ],
};

// ---------------------------------------------------------------------------
// Generic, project-agnostic batch implementer. Ships in project-bootstrap so
// every scaffolded project gets it. Unlike a project-specific copy, it does NOT
// hardcode the CI matrix, package manager, base branch, or project key — a
// detectConfig agent resolves those at runtime (Select). For a regulated repo,
// the security lens additionally reads the project's CLAUDE.md and enforces any
// documented must-not-violate / compliance invariants.
//
// Bootstrap tokens: the two strings below are written DOUBLE-QUOTED on purpose
// so JS does not interpolate them and bootstrap.sh's render_tree (Perl) can
// substitute the real values. If this file is copied manually (not bootstrapped)
// the placeholders survive and detectConfig falls back to reading the repo.
// ---------------------------------------------------------------------------
const PROJECT_TOKEN = "${JIRA_PROJECT}"; // -> real key when scaffolded; literal placeholder if copied by hand
const SITE_TOKEN = "${ATLASSIAN_SITE_NAME}"; // -> Atlassian site slug when scaffolded

const MAX_AUTO = 3; // capped auto-select when no keys are given
const FIX_ROUNDS = 2; // repair + re-qa circuit-breaker rounds per story
const KEY_CANDIDATE = /[A-Z][A-Z0-9]*-\d+/g; // any Jira-style key in a free-form arg string
const COMMIT_COAUTHOR = "Co-Authored-By: Claude <noreply@anthropic.com>";

const JIRA_RULES =
  "Use the mcp__jira__* MCP tools for ALL Jira interactions (load them via ToolSearch if needed); never curl/fetch/HTTP. " +
  "Search via POST /rest/api/3/search/jql. Fetch via GET /rest/api/3/issue/{key}. " +
  "Transitions: GET /rest/api/3/issue/{key}/transitions then POST the chosen transition id (never hardcode ids; status vocabulary varies). " +
  "Comments use ADF (type:doc, version:1). 'is blocked by' = an issuelink whose type.name=='Blocks' AND inwardIssue is populated (the inwardIssue is the blocker).";

// Generic security-sensitivity signals (no project-specific rules baked in).
const SENSITIVE_SIGNALS = [
  "authn/authz: auth, login, session, jwt, oauth, sso, rbac, permission, guard, middleware",
  "secrets & credentials: api key, token, password, .env, credential, private/signing key",
  "payments / billing / money amounts: payment, billing, charge, invoice, refund, ledger, currency",
  "database schema & migrations: migration, ALTER, DROP, DELETE, destructive SQL, soft-delete",
  "personal / sensitive data (PII): personal data, GDPR, email, address, identity, export",
  "external boundaries: webhook, third-party API, file upload, deserialization, SSRF-prone fetch",
  "cryptography: hashing, encryption, token generation, password storage",
];

// ---------------------------------------------------------------------------
// Schemas (forced structured output). additionalProperties:false everywhere.
// ---------------------------------------------------------------------------
const CONFIG_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["project", "ciMatrix", "baseBranch"],
  properties: {
    project: { type: "string" }, // resolved Jira project key (e.g. ABC)
    packageManager: { type: "string" }, // pnpm | npm | yarn | bun | unknown
    installCmd: { type: "string" }, // e.g. "pnpm install --frozen-lockfile"
    ciMatrix: { type: "string" }, // full shell chain that constitutes the verify gate
    ciCheck: { type: ["string", "null"] }, // required status-check name to poll, or null if the repo has no CI
    baseBranch: { type: "string" }, // e.g. main
    jiraBrowse: { type: ["string", "null"] }, // https://<site>.atlassian.net/browse, or null
    productOwnerId: { type: ["string", "null"] }, // accountId for post-merge reassignment, or null
    notes: { type: ["string", "null"] },
  },
};

const KEYS_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["keys"],
  properties: { keys: { type: "array", items: { type: "string" } } },
};

const GRAPH = {
  type: "object",
  additionalProperties: false,
  required: ["adjacency", "externalBlockers", "inferredEdges"],
  properties: {
    adjacency: { type: "object", additionalProperties: { type: "array", items: { type: "string" } } },
    externalBlockers: { type: "object", additionalProperties: { type: "string" } },
    inferredEdges: { type: "array", items: { type: "array", items: { type: "string" } } },
  },
};

const SETUP = {
  type: "object",
  additionalProperties: false,
  required: ["key", "ready", "claimed", "branch", "worktree", "slug", "acceptanceCriteria", "sensitive"],
  properties: {
    key: { type: "string" },
    ready: { type: "boolean" },
    claimed: { type: "boolean" },
    previousStatus: { type: "string" },
    branch: { type: "string" },
    worktree: { type: "string" },
    slug: { type: "string" },
    baseSha: { type: "string" },
    installed: { type: "boolean" },
    acceptanceCriteria: { type: "array", items: { type: "string" } },
    criteriaSource: { type: "string", enum: ["checkbox", "numbered", "none"] },
    changedAreaHints: { type: "array", items: { type: "string" } },
    sensitive: { type: "boolean" },
    sensitiveReasons: { type: "array", items: { type: "string" } },
    stopReason: { type: ["string", "null"] },
  },
};

const DEV_RESULT = {
  type: "object",
  additionalProperties: false,
  required: ["key", "files", "summary", "selfCheckPassed"],
  properties: {
    key: { type: "string" },
    files: { type: "array", items: { type: "string" } },
    summary: { type: "string" },
    testsAdded: { type: "array", items: { type: "string" } },
    verification: { type: "string" },
    selfCheckPassed: { type: "boolean" },
    notes: { type: ["string", "null"] },
  },
};

const QA = {
  type: "object",
  additionalProperties: false,
  required: ["key", "passed", "failures"],
  properties: {
    key: { type: "string" },
    passed: { type: "boolean" },
    matrix: { type: "object", additionalProperties: { type: "boolean" } },
    criteriaVerified: { type: "integer" },
    criteriaTotal: { type: "integer" },
    failures: { type: "array", items: { type: "string" } },
    readyForReview: { type: "boolean" },
  },
};

const REVIEW = {
  type: "object",
  additionalProperties: false,
  required: ["key", "lens", "verdict", "blockers"],
  properties: {
    key: { type: "string" },
    lens: { type: "string", enum: ["quality", "compliance"] },
    verdict: { type: "string", enum: ["APPROVED", "CHANGES_REQUESTED"] },
    blockers: { type: "array", items: { type: "string" } },
    warnings: { type: "array", items: { type: "string" } },
    invariantsChecked: { type: ["array", "null"], items: { type: "string" } },
  },
};

const PREPARE = {
  type: "object",
  additionalProperties: false,
  required: ["key", "committed", "pushed", "ciStatus"],
  properties: {
    key: { type: "string" },
    committed: { type: "boolean" },
    commitSha: { type: ["string", "null"] },
    pushed: { type: "boolean" },
    branch: { type: "string" },
    prNumber: { type: ["integer", "null"] },
    prUrl: { type: ["string", "null"] },
    ciStatus: { type: "string", enum: ["green", "red", "timeout", "pending"] },
    ciFailures: { type: "array", items: { type: "string" } },
    mergeable: { type: "string", enum: ["MERGEABLE", "BEHIND", "CONFLICTING", "UNKNOWN"] },
  },
};

const MERGE = {
  type: "object",
  additionalProperties: false,
  required: ["key", "merged", "mergeBlockedByProtection"],
  properties: {
    key: { type: "string" },
    merged: { type: "boolean" },
    mergeMethod: { type: "string", enum: ["squash", "none"] },
    mergeBlockedByProtection: { type: "boolean" },
    mergeError: { type: ["string", "null"] },
    jiraTransitioned: { type: "boolean" },
    jiraTargetStatus: { type: ["string", "null"] },
    reassignedToProductOwner: { type: "boolean" },
    worktreeRemoved: { type: "boolean" },
    prLeftOpen: { type: "boolean" },
  },
};

// ---------------------------------------------------------------------------
// Pure helpers — no I/O, no Date.now()/Math.random()/new Date() (those throw in
// workflow scripts and would break resume). Variation across items uses indices.
// ---------------------------------------------------------------------------
function parseArgs(raw) {
  let text = "";
  if (Array.isArray(raw)) text = raw.join(" ");
  else if (raw == null) text = "";
  else if (typeof raw === "object") text = JSON.stringify(raw);
  else text = String(raw);
  const planOnly = /(^|\s)(--plan-only|--dry-run)(\s|$)/.test(text);
  const costOptimized = /(^|\s)--cost-optimized(\s|$)/.test(text);
  const found = text.match(KEY_CANDIDATE) || [];
  const candidates = Array.from(new Set(found.map((k) => k.toUpperCase())));
  return { candidates, planOnly, costOptimized };
}

function keysForProject(project, candidates) {
  const re = new RegExp("^" + project + "-\\d+$");
  return candidates.filter((k) => re.test(k));
}

function kahnLayers(nodes, adjacency) {
  const inSet = new Set(nodes);
  const blockers = {};
  for (const n of nodes) blockers[n] = ((adjacency && adjacency[n]) || []).filter((b) => inSet.has(b) && b !== n);
  const done = new Set();
  const waves = [];
  let remaining = nodes.slice();
  while (remaining.length) {
    const layer = remaining.filter((n) => blockers[n].every((b) => done.has(b)));
    if (layer.length === 0) return null; // cycle
    layer.sort();
    waves.push(layer);
    layer.forEach((n) => done.add(n));
    remaining = remaining.filter((n) => !done.has(n));
  }
  return waves;
}

function contextBlock(cfg, key, setup) {
  const crit = (setup.acceptanceCriteria || []).map((c, i) => `  ${i + 1}. ${c}`).join("\n");
  const link = cfg.jiraBrowse ? `${cfg.jiraBrowse}/${key}` : key;
  return [
    `Story: ${key}`,
    `Worktree: ${setup.worktree}  (branch ${setup.branch}, cut from origin/${cfg.baseBranch})`,
    `Acceptance criteria (${(setup.acceptanceCriteria || []).length}):`,
    crit || "  (none captured)",
    `Security/compliance-sensitive: ${setup.sensitive ? "YES — " + (setup.sensitiveReasons || []).join("; ") : "no"}`,
    `Jira: ${link}`,
    `Package manager: ${cfg.packageManager || "auto"}. Follow this repo's CONTRIBUTING/CLAUDE.md conventions and read .claude/docs/gotchas.md if present.`,
  ].join("\n");
}

// ---- prompt builders (pure) ----
function detectConfigPrompt() {
  return (
    `Detect this repository's automation config. Read-only — do not modify anything. ${JIRA_RULES}\n` +
    `Resolve and return:\n` +
    `- project: the Jira project key. Bootstrap hint (use it ONLY if it is a real key, not a literal placeholder): "${PROJECT_TOKEN}". Otherwise read .claude/settings.json -> env.JIRA_PROJECT.\n` +
    `- jiraBrowse: "https://<site>.atlassian.net/browse" where <site> is the Atlassian site. Bootstrap hint: "${SITE_TOKEN}". Otherwise read .mcp.json (ATLASSIAN_SITE_NAME) or .env.example. null if unknown.\n` +
    `- baseBranch: the default branch CI runs against. Inspect .github/workflows/*.yml (on.pull_request.branches / on.push.branches) and \`git remote show origin\`. Default "main".\n` +
    `- ciMatrix: the exact shell chain that constitutes the "verify/green" gate. PREFER the steps of the PR/CI workflow in .github/workflows/*.yml (join the run steps with " && "). If there is no CI workflow, compose a sensible gate from package.json scripts in this order if present: install, typecheck/tsc, lint, format:check, test, build. Use the detected package manager.\n` +
    `- ciCheck: the required status-check name to poll (the CI job name, e.g. "verify" or "build"). null if the repo has NO CI workflow.\n` +
    `- packageManager + installCmd: from package.json "packageManager" and the lockfile (pnpm-lock.yaml -> pnpm, yarn.lock -> yarn, package-lock.json -> npm, bun.lockb -> bun). installCmd is the frozen/CI install (e.g. "pnpm install --frozen-lockfile", "npm ci").\n` +
    `- productOwnerId: a product-owner Jira accountId for post-merge reassignment if the project documents one (e.g. in .claude/skills/implement/SKILL.md or settings); else null.\n` +
    `Return the CONFIG schema.`
  );
}

function autoSelectPrompt(cfg) {
  return (
    `Auto-select up to ${MAX_AUTO} ${cfg.project} stories to implement. ${JIRA_RULES}\n` +
    `Search POST /rest/api/3/search/jql with jql:\n` +
    `  project = ${cfg.project} AND status in ("Ready for Implementation","To Do") AND statusCategory != Done ORDER BY priority DESC, created ASC\n` +
    `For each candidate (in order) fetch the issue and apply the blocker check: keep it only if it has NO unresolved blocker ` +
    `(no issuelink with type.name=="Blocks" + populated inwardIssue whose status != Done). Stop once you have ${MAX_AUTO} unblocked candidates.\n` +
    `Do NOT claim, transition, assign, or comment on anything here — selection only. Return { keys: [ordered ${cfg.project}-N keys] } (empty array if none).`
  );
}

function depGraphPrompt(cfg, keys) {
  return (
    `Build a dependency graph for these ${cfg.project} stories: ${JSON.stringify(keys)}. ${JIRA_RULES}\n` +
    `For EACH key: GET /rest/api/3/issue/{key} and read issuelinks.\n` +
    `Edge "A is blocked by B" iff a link on A has type.name=="Blocks" AND inwardIssue==B (B is the blocker).\n` +
    `adjacency: { key: [blockerKeys that are ALSO in the input set] } — cross-set edges only.\n` +
    `externalBlockers: { key: blockerKey } for any blocker NOT in the input set whose status != Done.\n` +
    `inferredEdges: additionally infer [from,to] edges from explicit "depends on ${cfg.project}-x"/"after ${cfg.project}-x" phrasing in descriptions/criteria, ONLY between in-set keys; fold them into adjacency and list them here.\n` +
    `Do not modify anything. Return the GRAPH schema.`
  );
}

function setupPrompt(cfg, key, wave) {
  return (
    `You are git-ops. Claim and prepare story ${key} in project ${cfg.project}. ${JIRA_RULES}\n` +
    `1. GET /rest/api/3/issue/${key}. Record current status as previousStatus.\n` +
    `2. Blocker re-check: if any issuelink type.name=="Blocks" with populated inwardIssue has status != Done, set ready:false, claimed:false, stopReason "blocked by <KEY>" and STOP.\n` +
    `3. If status is already "In Progress" (or equivalent claimed status): set ready:false, stopReason "already In Progress" and STOP (status is the lock).\n` +
    `4. Refinement gate (STRICT): criteria may be checkbox items ("- [ ]") OR a numbered/ordered list. If NONE, set ready:false, criteriaSource "none", stopReason "no acceptance criteria", add a Jira comment, and STOP. Otherwise capture them into acceptanceCriteria + set criteriaSource.\n` +
    `5. Claim: transition forward to In Progress (resolve transition id dynamically), assign to yourself, add ADF comment "CLAIMED — implement-batch wave ${wave}". Set claimed:true.\n` +
    `6. Worktree (from repo root; never edit the root checkout): slug = lowercase summary, non [a-z0-9] -> '-', cut to 30 (derive it yourself; no clock/random). branch = feature/${key}-{slug}. ` +
    `mkdir -p .worktrees && git fetch origin && git worktree add ".worktrees/${key}" -b "feature/${key}-{slug}" "origin/${cfg.baseBranch}". Record baseSha = git rev-parse origin/${cfg.baseBranch}. ` +
    `Then cd ".worktrees/${key}" && ${cfg.installCmd || "install dependencies with the project's package manager"}; set installed.\n` +
    `7. Sensitivity triage: set sensitive:true (and list sensitiveReasons) if the description / file-path hints match ANY of:\n   - ${SENSITIVE_SIGNALS.join("\n   - ")}\n   Populate changedAreaHints with expected packages/paths.\n` +
    `On any abort after claiming, restore previousStatus and unassign. Return the SETUP schema (worktree=".worktrees/${key}").`
  );
}

function devPrompt(cfg, ctx, setup) {
  return (
    `${ctx}\n\nImplement ${setup.key} test-first in the worktree ${setup.worktree}. RED -> GREEN -> REFACTOR per acceptance criterion. ` +
    `Follow this repo's existing conventions and patterns (read neighbouring code, CLAUDE.md, and .claude/docs/gotchas.md). ` +
    `Before returning, run the local gates on the changed area (typecheck/lint/test as available) and set selfCheckPassed. ` +
    `Return DEV_RESULT with files (all changed paths), summary per criterion, testsAdded, and verification output.`
  );
}

function qaPrompt(cfg, ctx, worktree) {
  return (
    `${ctx}\n\nQA gate for the changes in ${worktree}. Run the FULL verify matrix exactly as CI does, in order, recording each step's pass/fail into matrix{}:\n` +
    `  ${cfg.ciMatrix}\n` +
    `Then verify each acceptance criterion (set criteriaVerified/criteriaTotal). passed = true ONLY if every matrix step passed AND every criterion is verified. ` +
    `List concrete failures (command + file:line). Return the QA schema.`
  );
}

function reviewerLensPrompt(cfg, ctx, files) {
  return (
    `${ctx}\n\nRead-only code review (lens "quality"). Changed files: ${JSON.stringify(files)}.\n` +
    `Check code quality, architectural consistency with the existing codebase, and spec fidelity (all acceptance criteria met). You have edit tools but MUST NOT modify any file — report every needed change as a blocker instead. ` +
    `Return REVIEW with lens "quality", verdict APPROVED or CHANGES_REQUESTED, one concrete blocker per must-fix (file:line). invariantsChecked may be null.`
  );
}

function securityLensPrompt(cfg, ctx, files, reasons) {
  return (
    `${ctx}\n\nSecurity + compliance audit (lens "compliance"). Read-only. Changed files: ${JSON.stringify(files)}. Triggered by: ${(reasons || []).join("; ") || "sensitive paths"}.\n` +
    `(a) Security review of the triggered categories (authn/authz, secrets, injection, payments, destructive migrations, PII, crypto, external boundaries) using OWASP-style judgement.\n` +
    `(b) Read this project's CLAUDE.md (and any docs it references). If it documents "must-not-violate" / compliance / invariant rules, evaluate EACH explicitly and report a per-rule verdict in invariantsChecked. If it documents none, focus on (a) and set invariantsChecked to a short note of what you checked.\n` +
    `Return REVIEW with lens "compliance": APPROVED only if nothing is violated; otherwise CHANGES_REQUESTED with one blocker per issue (file:line). You have edit tools but MUST NOT modify any file — report every needed change as a blocker instead.`
  );
}

function fixPrompt(cfg, ctx, blockers, worktree, round) {
  return (
    `${ctx}\n\nReviewers raised blockers — fix them in ${worktree} and re-run verification (round ${round}/${FIX_ROUNDS}):\n` +
    blockers.map((b, i) => `  ${i + 1}. ${b}`).join("\n") +
    `\nReturn DEV_RESULT with updated files + verification output.`
  );
}

function reqaPrompt(cfg, ctx, worktree, round) {
  return (
    `${ctx}\n\nRe-validate after the blocker fix (round ${round}/${FIX_ROUNDS}). Re-run the full matrix in ${worktree}:\n  ${cfg.ciMatrix}\n` +
    `Return the QA schema (passed + per-step matrix + failures).`
  );
}

function preparePrompt(cfg, setup, dev) {
  const ciPoll = cfg.ciCheck
    ? `4. Poll CI: gh pr checks <pr> roughly every 30s up to ~20 min until the "${cfg.ciCheck}" check concludes. ciStatus = green if it passed, red if it failed (capture ciFailures), timeout if it never concluded, pending if still queued at give-up.`
    : `4. This repo has NO required CI check. The QA matrix already gated locally — set ciStatus "green". Still capture ciFailures [] and mergeable.`;
  return (
    `You are git-ops. Open a PR for ${setup.key} from its worktree ${setup.worktree}. Never touch the root checkout. ${JIRA_RULES}\n` +
    `1. cd ${setup.worktree}; git add -A; commit:\n     feat(${setup.key}): {concise summary}\n\n     - {key change}\n\n     Jira: ${setup.key}\n     ${COMMIT_COAUTHOR}\n` +
    `2. git push -u origin ${setup.branch}\n` +
    `3. gh pr create --base ${cfg.baseBranch} --title "[${setup.key}] {summary}" --body with a Summary, the Jira link${cfg.jiraBrowse ? " " + cfg.jiraBrowse + "/" + setup.key : ""}, and a Verification line. Record prNumber + prUrl. Add a Jira comment with the PR URL.\n` +
    `${ciPoll}\n` +
    `5. Capture mergeable from: gh pr view <pr> --json mergeStateStatus (MERGEABLE/BEHIND/CONFLICTING/UNKNOWN).\n` +
    `Return the PREPARE schema. Changed files: ${JSON.stringify(dev.files)}.`
  );
}

function mergePrompt(cfg, setup, prep) {
  const reassign = cfg.productOwnerId
    ? `On reaching the acceptance/review status, reassign to the product owner: PUT /rest/api/3/issue/${setup.key}/assignee body {"accountId":"${cfg.productOwnerId}"}; set reassignedToProductOwner.`
    : `If the project documents a product-owner accountId, reassign the issue to them and set reassignedToProductOwner; otherwise leave the assignee.`;
  return (
    `You are git-ops. Merge PR #${prep.prNumber} for ${setup.key}. main may be branch-protected. ${JIRA_RULES}\n` +
    `1. Re-confirm green${cfg.ciCheck ? ` (gh pr checks ${prep.prNumber})` : ""}. If not green, set merged:false, mergeBlockedByProtection:false, mergeError:"ci not green", prLeftOpen:true and STOP.\n` +
    `2. If gh pr view ${prep.prNumber} --json mergeStateStatus is BEHIND: in ${setup.worktree} run git fetch origin && git rebase origin/${cfg.baseBranch}, push, re-poll CI to green (bounded). If CONFLICTING: do NOT auto-resolve — set merged:false, mergeError:"merge conflict", prLeftOpen:true and STOP.\n` +
    `3. Attempt: gh pr merge ${prep.prNumber} --squash --delete-branch.\n` +
    `   - Success -> merged:true, mergeMethod:"squash".\n` +
    `   - If rejected for branch protection / required reviews / required status (stderr matches protected|required|not mergeable|review): set merged:false, mergeBlockedByProtection:true, prLeftOpen:true. DO NOT force or bypass.\n` +
    `4. On merged:true — transition Jira FORWARD to the project's post-merge status (e.g. Review then Acceptance, or Done's predecessor); resolve transition ids dynamically; do NOT transition to a terminal Done status (a human signs that off). ${reassign} Set jiraTransitioned:true ONLY when the forward transition actually applied; record jiraTargetStatus.\n` +
    `5. Cleanup from repo root: git worktree remove "${setup.worktree}" --force (fallback: rm -rf "${setup.worktree}" && git worktree prune). Set worktreeRemoved.\n` +
    `Return the MERGE schema.`
  );
}

// ---------------------------------------------------------------------------
// Body. Orchestration/Jira agents run as the DEFAULT workflow agent (widest
// toolset = Bash for git/gh + Jira MCP); code roles use their agentType. Named
// .worktrees/<key> are created/managed explicitly by the agents and persist
// across setup -> dev -> qa -> prepare -> merge (so we do NOT use the ephemeral
// isolation:"worktree" option).
// ---------------------------------------------------------------------------
const { candidates, planOnly, costOptimized } = parseArgs(args);
const model = costOptimized ? "sonnet" : undefined;

phase("Select");
const cfg = await agent(detectConfigPrompt(), { label: "detect-config", phase: "Select", schema: CONFIG_SCHEMA, model });
if (!cfg || !cfg.project) {
  log("Could not detect the project config (no Jira project key). Aborting.");
  return { selected: [], waves: [], completed: [], stopped: { stage: "select", reason: "no project config" } };
}
log(`Project ${cfg.project} | base origin/${cfg.baseBranch} | CI check: ${cfg.ciCheck || "(none)"} | pm: ${cfg.packageManager || "auto"}`);
log(`Verify matrix: ${cfg.ciMatrix}`);

let keys = keysForProject(cfg.project, candidates);
if (keys.length === 0 && candidates.length === 0) {
  const sel = await agent(autoSelectPrompt(cfg), { label: "auto-select", phase: "Select", schema: KEYS_SCHEMA, model });
  keys = keysForProject(cfg.project, (sel && sel.keys ? sel.keys : []).map((k) => String(k).toUpperCase()));
}
if (keys.length === 0) {
  log("No matching, unblocked, implementable stories. Nothing to do.");
  return { selected: [], waves: [], completed: [], stopped: null, summary: "nothing to do" };
}
log(`Selected ${keys.length} story(ies): ${keys.join(", ")}${planOnly ? "   [PLAN-ONLY]" : ""}${costOptimized ? "   [cost-optimized: sonnet]" : ""}`);

phase("Plan");
const graph = await agent(depGraphPrompt(cfg, keys), { label: "dep-graph", phase: "Plan", schema: GRAPH, model });
const external = (graph && graph.externalBlockers) || {};
const adjacency = (graph && graph.adjacency) || {};
// Defer externally-blocked stories AND, transitively, every in-set story that
// (directly or via an inferred edge) depends on a deferred story — otherwise a
// dependent could be scheduled before its blocker has merged.
const deferred = new Set(Object.keys(external));
for (let changed = true; changed; ) {
  changed = false;
  for (const k of keys) {
    if (deferred.has(k)) continue;
    if ((adjacency[k] || []).some((b) => deferred.has(b))) {
      deferred.add(k);
      changed = true;
    }
  }
}
const startable = keys.filter((k) => !deferred.has(k));
const waves = kahnLayers(startable, adjacency);
if (waves === null) {
  log(`Dependency cycle detected among ${startable.join(", ")} — aborting.`);
  return { selected: keys, waves: [], completed: [], stopped: { stage: "plan", reason: "dependency cycle" }, graph };
}
log("Wave plan:");
waves.forEach((w, i) => log(`  Wave ${i + 1}: ${w.join(", ")}`));
Object.entries(external).forEach(([k, b]) => log(`  deferred (external blocker not Done): ${k} <- ${b}`));
[...deferred].filter((k) => !external[k]).forEach((k) => log(`  deferred (depends on a deferred story): ${k}`));
if (planOnly) {
  log("PLAN-ONLY: stopping after wave computation (no claims, worktrees, or merges).");
  return { selected: keys, waves, completed: [], stopped: null, graph, config: cfg, planOnly: true };
}

phase("Implement");
const completed = [];
let stopped = null;

for (let w = 0; w < waves.length && !stopped; w++) {
  const wave = waves[w];
  log(`Wave ${w + 1}/${waves.length}: implementing ${wave.join(", ")}`);

  const built = (
    await parallel(
      wave.map((key) => async () => {
        const setup = await agent(setupPrompt(cfg, key, w + 1), { label: `setup:${key}`, phase: "Implement", schema: SETUP, model });
        if (!setup || !setup.ready) {
          return { key, ready: false, setup: setup || null, stopped: { key, stage: "setup", reason: (setup && setup.stopReason) || "setup failed / not implementation-ready" } };
        }
        const ctx = contextBlock(cfg, key, setup);

        let dev = await agent(devPrompt(cfg, ctx, setup), { label: `dev:${key}`, phase: "Implement", agentType: "developer", schema: DEV_RESULT, model });
        if (!dev) return { key, ready: false, setup, stopped: { key, stage: "developer", reason: "developer agent failed" } };

        let qa = await agent(qaPrompt(cfg, ctx, setup.worktree), { label: `qa:${key}`, phase: "Implement", agentType: "qa", schema: QA, model });
        if (!qa || !qa.passed) {
          return { key, ready: false, setup, dev, stopped: { key, stage: "qa", reason: `qa failed: ${((qa && qa.failures) || ["unknown"]).join("; ")}` } };
        }

        const makeLenses = (files) => {
          const ls = [() => agent(reviewerLensPrompt(cfg, ctx, files), { label: `review:${key}`, phase: "Implement", agentType: "reviewer", schema: REVIEW, model })];
          if (setup.sensitive) {
            ls.push(() => agent(securityLensPrompt(cfg, ctx, files, setup.sensitiveReasons), { label: `security:${key}`, phase: "Implement", agentType: "security", schema: REVIEW, model }));
          }
          return ls;
        };

        let reviews = (await parallel(makeLenses(dev.files))).filter(Boolean);
        let blockers = reviews.filter((r) => r.verdict === "CHANGES_REQUESTED").flatMap((r) => r.blockers || []);

        let round = 0;
        while (blockers.length && round < FIX_ROUNDS) {
          round++;
          const fix = await agent(fixPrompt(cfg, ctx, blockers, setup.worktree, round), { label: `dev-fix:${key}:${round}`, phase: "Implement", agentType: "developer", schema: DEV_RESULT, model });
          if (fix) dev = fix;
          const reqa = await agent(reqaPrompt(cfg, ctx, setup.worktree, round), { label: `qa-recheck:${key}:${round}`, phase: "Implement", agentType: "qa", schema: QA, model });
          if (!reqa || !reqa.passed) {
            if (round >= FIX_ROUNDS) {
              return { key, ready: false, setup, dev, stopped: { key, stage: "qa", reason: `re-qa failed after ${FIX_ROUNDS} rounds: ${((reqa && reqa.failures) || blockers).join("; ")}` } };
            }
            const qaFails = (reqa && reqa.failures) || [];
            if (qaFails.length) blockers = qaFails; // feed the real QA failures into the next repair round
            continue;
          }
          reviews = (await parallel(makeLenses(dev.files))).filter(Boolean);
          blockers = reviews.filter((r) => r.verdict === "CHANGES_REQUESTED").flatMap((r) => r.blockers || []);
        }
        if (blockers.length) {
          return { key, ready: false, setup, dev, stopped: { key, stage: "review", reason: `review blockers unresolved after ${FIX_ROUNDS} rounds: ${blockers.join("; ")}` } };
        }
        return { key, ready: true, setup, dev };
      }),
    )
  ).filter(Boolean);

  const ready = built.filter((b) => b.ready);
  const buildStop = built.find((b) => b.stopped);

  const prepared = (
    await parallel(
      ready.map((b) => async () => {
        const prep = await agent(preparePrompt(cfg, b.setup, b.dev), { label: `prepare:${b.key}`, phase: "Release", schema: PREPARE, model });
        return prep ? { ...b, prep } : { ...b, prep: null };
      }),
    )
  ).filter(Boolean);

  for (const b of prepared) {
    if (stopped) break;
    if (!b.prep) {
      stopped = { key: b.key, stage: "prepare", reason: "commit/push/PR failed" };
      break;
    }
    if (!b.prep.committed || !b.prep.pushed || !b.prep.prNumber) {
      stopped = { key: b.key, stage: "prepare", reason: `incomplete prepare (committed=${b.prep.committed}, pushed=${b.prep.pushed}, pr=${b.prep.prNumber})` };
      break;
    }
    if (b.prep.ciStatus === "red") {
      stopped = { key: b.key, stage: "ci", reason: `red CI: ${(b.prep.ciFailures || []).join("; ")} (PR ${b.prep.prUrl})` };
      break;
    }
    if (b.prep.ciStatus !== "green") {
      stopped = { key: b.key, stage: "ci", reason: `CI ${b.prep.ciStatus} (PR ${b.prep.prUrl} left open)` };
      break;
    }
    const merge = await agent(mergePrompt(cfg, b.setup, b.prep), { label: `merge:${b.key}`, phase: "Release", schema: MERGE, model });
    if (merge && merge.merged) {
      const jiraOk = merge.jiraTransitioned === true && !!merge.jiraTargetStatus;
      completed.push({ key: b.key, prUrl: b.prep.prUrl, status: merge.jiraTargetStatus || null, merged: true, jiraIncomplete: !jiraOk });
      if (jiraOk) {
        log(`Merged ${b.key} -> ${merge.jiraTargetStatus} (worktree removed=${merge.worktreeRemoved}).`);
      } else {
        log(`WARNING: ${b.key} squash-merged but Jira not fully transitioned (status=${merge.jiraTargetStatus || "?"}, reassigned=${merge.reassignedToProductOwner}). Code is merged — fix Jira manually.`);
      }
    } else if (merge && merge.mergeBlockedByProtection) {
      completed.push({ key: b.key, prUrl: b.prep.prUrl, merged: false, mergeBlocked: true });
      log(`MERGE BLOCKED by branch protection for ${b.key} — green PR left open: ${b.prep.prUrl}. Reported; continuing the wave.`);
    } else {
      stopped = { key: b.key, stage: "merge", reason: (merge && merge.mergeError) || "merge failed (unknown)" };
      break;
    }
  }

  if (buildStop && !stopped) stopped = buildStop.stopped;
  if (stopped) {
    log(`FAIL-STOP after wave ${w + 1}: ${stopped.key || ""} @ ${stopped.stage} — ${stopped.reason}`);
    break;
  }
}

phase("Done");
const mergedCount = completed.filter((c) => c.merged).length;
const blockedCount = completed.filter((c) => c.mergeBlocked).length;
const jiraIncompleteCount = completed.filter((c) => c.jiraIncomplete).length;
const summary = `${mergedCount} merged${jiraIncompleteCount ? ` (${jiraIncompleteCount} with incomplete Jira — fix manually)` : ""}, ${blockedCount} merge-blocked (PR open)${stopped ? `, STOPPED at ${stopped.key || "?"} (${stopped.stage})` : ", no blockers"}`;
log(summary);
return { selected: keys, waves, completed, stopped: stopped || null, config: cfg, summary };
