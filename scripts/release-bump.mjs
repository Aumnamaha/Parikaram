#!/usr/bin/env node
// @ts-check

/**
 * Change-aware semantic version resolver & release planner for Parikaram.
 *
 * Inspects git history since the latest `v*` tag to:
 *  1. Detect whether application/build files changed (skipping docs/website-only pushes).
 *  2. Determine the next semver bump (`major` / `minor` / `patch`) from Conventional Commits.
 *  3. Optionally apply the version across manifests + lockfiles via `scripts/sync-version.mjs`.
 *  4. Emit GitHub Actions outputs (`--github-output`) and release notes.
 */

import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** @param {string} raw @returns {[number, number, number] | null} */
export function parseSemver(raw) {
  const match = raw.trim().match(/^v?(\d+)\.(\d+)\.(\d+)$/);
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/** @param {[number, number, number]} a @param {[number, number, number]} b @returns {number} */
export function compareSemver(a, b) {
  for (let i = 0; i < 3; i += 1) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return 0;
}

/** @param {[number, number, number]} v @returns {string} */
export function formatSemver(v) {
  return `${v[0]}.${v[1]}.${v[2]}`;
}

/** @param {[number, number, number]} base @param {"major"|"minor"|"patch"|"none"} level @returns {[number, number, number]} */
export function bumpSemver(base, level) {
  const [maj, min, pat] = base;
  if (level === "major") return [maj + 1, 0, 0];
  if (level === "minor") return [maj, min + 1, 0];
  if (level === "patch") return [maj, min, pat + 1];
  return [maj, min, pat];
}

/** @param {string[]} files */
export function classifyChangedFiles(files) {
  let frontendChanged = false;
  let rustChanged = false;
  let pipelineChanged = false;

  for (const rawFile of files) {
    const file = rawFile.replace(/\\/g, "/").trim();
    if (!file) continue;

    if (/^(src\/|index\.html$|package\.json$|package-lock\.json$|tsconfig\.json$|vite\.config\.ts$)/.test(file)) {
      frontendChanged = true;
    } else if (/^src-tauri\/(?!target\/|gen\/)/.test(file)) {
      rustChanged = true;
    } else if (/^(scripts\/(sync-version|release-bump)\.mjs$|\.github\/workflows\/(release|mobile)\.yml$)/.test(file)) {
      pipelineChanged = true;
    }
  }

  return {
    frontendChanged,
    rustChanged,
    pipelineChanged,
    appChanged: frontendChanged || rustChanged || pipelineChanged,
  };
}

/** @param {string} subject */
export function shouldSkipReleaseCommit(subject) {
  const s = subject.trim();
  return /^chore\(release\):/i.test(s) || /\[skip release\]/i.test(s) || /\[skip ci\]/i.test(s);
}

/** @param {{ subject: string; body?: string }[]} commits @returns {"major"|"minor"|"patch"} */
export function detectBumpFromCommits(commits) {
  let level = /** @type {"major"|"minor"|"patch"} */ ("patch");

  for (const commit of commits) {
    const subject = commit.subject || "";
    const body = commit.body || "";
    const combined = `${subject}\n${body}`;

    if (
      /BREAKING[ -]CHANGE/i.test(combined) ||
      /^[a-z]+(\([^)]+\))?!:/i.test(subject) ||
      /\[major\]/i.test(combined)
    ) {
      return "major";
    }

    if (/^feat(\([^)]+\))?:/i.test(subject) || /\[minor\]/i.test(combined)) {
      level = "minor";
    }
  }

  return level;
}

/**
 * @param {{
 *   previousTag: string | null;
 *   nextTag: string;
 *   commits: { subject: string; body?: string }[];
 *   classification: ReturnType<typeof classifyChangedFiles>;
 * }} opts
 */
export function buildReleaseNotes({ previousTag, nextTag, commits, classification }) {
  const areas = [];
  if (classification.frontendChanged) areas.push("Frontend (React/TypeScript)");
  if (classification.rustChanged) areas.push("Native Core (Rust/Tauri)");
  if (classification.pipelineChanged) areas.push("Build & Release Pipeline");

  const bullets = commits
    .map((c) => c.subject.trim())
    .filter((s) => s && !shouldSkipReleaseCommit(s))
    .slice(0, 30)
    .map((s) => `- ${s}`);

  const lines = [`## Parikaram ${nextTag}`];
  if (areas.length > 0) {
    lines.push("", `**Changed components:** ${areas.join(", ")}`);
  }
  if (bullets.length > 0) {
    lines.push("", `### Changes${previousTag ? ` since \`${previousTag}\`` : ""}`, ...bullets);
  } else {
    lines.push("", "Automated installer rebuild.");
  }
  return lines.join("\n");
}

/** @param {string[]} args @returns {string} */
function git(args) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
}

/** @returns {{ tag: string; ver: [number, number, number] }[]} */
function listSemverTags() {
  const out = git(["tag", "-l", "v*", "--sort=-v:refname"]);
  if (!out) return [];
  const tags = [];
  for (const line of out.split(/\r?\n/)) {
    const ver = parseSemver(line);
    if (ver) tags.push({ tag: line.trim(), ver });
  }
  tags.sort((a, b) => compareSemver(b.ver, a.ver));
  return tags;
}

/** @param {string | null} sinceTag @returns {{ subject: string; body: string }[]} */
function readCommitsSince(sinceTag) {
  const range = sinceTag ? [`${sinceTag}..HEAD`] : ["-n", "25"];
  const raw = git(["log", ...range, "--format=%s%x1f%b%x1e"]);
  if (!raw) return [];
  return raw
    .split("\x1e")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const [subject = "", body = ""] = entry.split("\x1f");
      return { subject: subject.trim(), body: body.trim() };
    });
}

/** @param {Record<string, string | boolean>} outputs */
function writeGithubOutputs(outputs) {
  const outPath = process.env.GITHUB_OUTPUT;
  if (!outPath) return;

  const lines = [];
  for (const [key, val] of Object.entries(outputs)) {
    const str = String(val);
    if (str.includes("\n")) {
      const delim = `__EOF_${key.toUpperCase()}_${Date.now()}__`;
      lines.push(`${key}<<${delim}`, str, delim);
    } else {
      lines.push(`${key}=${str}`);
    }
  }
  appendFileSync(outPath, `${lines.join("\n")}\n`, "utf8");
}

function main() {
  const args = process.argv.slice(2);
  const getFlag = (name) => {
    const prefix = `--${name}=`;
    const hit = args.find((a) => a.startsWith(prefix));
    return hit ? hit.slice(prefix.length) : null;
  };
  const hasFlag = (name) => args.includes(`--${name}`);

  const bumpArg = getFlag("bump") ?? "auto";
  const explicitTag = getFlag("tag");
  const apply = hasFlag("apply");
  const dryRun = hasFlag("dry-run");
  const emitGithubOutput = hasFlag("github-output");
  const includeMobileArg = getFlag("include-mobile");

  const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
  const pkgVer = parseSemver(pkg.version) ?? [0, 1, 0];
  const existingTags = listSemverTags();
  const latestTag = existingTags[0] ?? null;
  const tagSet = new Set(existingTags.map((t) => t.tag));

  // Explicit tag push mode (e.g. `git push origin v0.1.3`)
  if (explicitTag) {
    const parsed = parseSemver(explicitTag);
    if (!parsed) {
      console.error(`Tag "${explicitTag}" is not valid semver (expected vX.Y.Z).`);
      process.exit(1);
    }
    const version = formatSemver(parsed);
    const prevTag = existingTags.find((t) => t.tag !== explicitTag)?.tag ?? null;
    const commits = readCommitsSince(prevTag);
    const changedFiles = prevTag
      ? git(["diff", "--name-only", `${prevTag}..HEAD`]).split(/\r?\n/).filter(Boolean)
      : git(["ls-files"]).split(/\r?\n/).filter(Boolean);
    const classification = classifyChangedFiles(changedFiles);
    const releaseNotes = buildReleaseNotes({
      previousTag: prevTag,
      nextTag: explicitTag,
      commits,
      classification,
    });

    const result = {
      should_release: true,
      mode: "tag",
      bump: "none",
      previous_tag: prevTag ?? "",
      version,
      tag: explicitTag,
      frontend_changed: classification.frontendChanged,
      rust_changed: classification.rustChanged,
      pipeline_changed: classification.pipelineChanged,
      build_desktop: true,
      build_mobile: includeMobileArg === "true",
      release_notes: releaseNotes,
    };

    if (emitGithubOutput) writeGithubOutputs(result);
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  const headSubject = git(["log", "-1", "--format=%s"]);
  const commits = readCommitsSince(latestTag?.tag ?? null);
  const changedFiles = latestTag
    ? git(["diff", "--name-only", `${latestTag.tag}..HEAD`]).split(/\r?\n/).filter(Boolean)
    : git(["ls-files"]).split(/\r?\n/).filter(Boolean);
  const classification = classifyChangedFiles(changedFiles);

  const isReleaseCommit = shouldSkipReleaseCommit(headSubject);
  const hasAppChanges = classification.appChanged;
  const forceRun = bumpArg !== "auto";
  const shouldRelease = !isReleaseCommit && (hasAppChanges || forceRun);

  let resolvedBump = /** @type {"major"|"minor"|"patch"|"none"} */ (
    bumpArg === "auto" ? detectBumpFromCommits(commits) : bumpArg
  );
  if (!["auto", "major", "minor", "patch", "none"].includes(bumpArg)) {
    console.error(`Unsupported --bump value: ${bumpArg}`);
    process.exit(1);
  }

  let baseVer = pkgVer;
  if (latestTag && compareSemver(latestTag.ver, baseVer) > 0) {
    baseVer = latestTag.ver;
  }

  let nextVer = bumpSemver(baseVer, resolvedBump);
  if (resolvedBump !== "none") {
    while (tagSet.has(`v${formatSemver(nextVer)}`)) {
      nextVer = bumpSemver(nextVer, "patch");
    }
  }

  const version = formatSemver(nextVer);
  const tag = `v${version}`;
  const skipMobileInCommits = commits.some((c) => /\[skip mobile\]/i.test(`${c.subject}\n${c.body}`));
  const buildMobile =
    shouldRelease &&
    (includeMobileArg !== null ? includeMobileArg === "true" : !skipMobileInCommits);

  const releaseNotes = buildReleaseNotes({
    previousTag: latestTag?.tag ?? null,
    nextTag: tag,
    commits,
    classification,
  });

  if (shouldRelease && apply && !dryRun && resolvedBump !== "none") {
    execFileSync("node", [path.join(root, "scripts", "sync-version.mjs"), version], {
      cwd: root,
      stdio: "inherit",
    });
  }

  const result = {
    should_release: shouldRelease,
    mode: bumpArg === "none" ? "rebuild" : "auto-bump",
    bump: resolvedBump,
    previous_tag: latestTag?.tag ?? "",
    version,
    tag,
    frontend_changed: classification.frontendChanged,
    rust_changed: classification.rustChanged,
    pipeline_changed: classification.pipelineChanged,
    build_desktop: shouldRelease,
    build_mobile: buildMobile,
    skip_reason: isReleaseCommit
      ? "HEAD commit has release/skip marker"
      : !shouldRelease
        ? "No application, Rust, or release-pipeline files changed since last tag"
        : "",
    release_notes: releaseNotes,
  };

  if (emitGithubOutput) writeGithubOutputs(result);
  console.log(JSON.stringify(result, null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
