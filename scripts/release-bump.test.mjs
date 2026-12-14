import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  bumpSemver,
  classifyChangedFiles,
  compareSemver,
  detectBumpFromCommits,
  formatSemver,
  parseSemver,
  shouldSkipReleaseCommit,
} from "./release-bump.mjs";

describe("release-bump helpers", () => {
  it("parses, compares, and bumps semver versions", () => {
    assert.deepEqual(parseSemver("v0.1.3"), [0, 1, 3]);
    assert.deepEqual(parseSemver("1.2.3"), [1, 2, 3]);
    assert.equal(parseSemver("v0.1.3-beta.1"), null);

    assert.ok(compareSemver([0, 2, 0], [0, 1, 9]) > 0);
    assert.equal(compareSemver([0, 1, 3], [0, 1, 3]), 0);

    assert.equal(formatSemver(bumpSemver([0, 1, 3], "patch")), "0.1.4");
    assert.equal(formatSemver(bumpSemver([0, 1, 3], "minor")), "0.2.0");
    assert.equal(formatSemver(bumpSemver([0, 1, 3], "major")), "1.0.0");
    assert.equal(formatSemver(bumpSemver([0, 1, 3], "none")), "0.1.3");
  });

  it("classifies changed files accurately so docs-only changes skip installer rebuilds", () => {
    const docsOnly = classifyChangedFiles(["README.md", "docs/DEVOPS.md", "website/index.html"]);
    assert.equal(docsOnly.appChanged, false);

    const frontend = classifyChangedFiles(["README.md", "src/components/AiSidebar.tsx"]);
    assert.equal(frontend.frontendChanged, true);
    assert.equal(frontend.rustChanged, false);
    assert.equal(frontend.appChanged, true);

    const rust = classifyChangedFiles(["src-tauri/src/ai.rs", "src-tauri/target/debug/parikaram.exe"]);
    assert.equal(rust.rustChanged, true);
    assert.equal(rust.appChanged, true);

    const targetOnly = classifyChangedFiles(["src-tauri/target/debug/parikaram.exe"]);
    assert.equal(targetOnly.rustChanged, false);
    assert.equal(targetOnly.appChanged, false);
  });

  it("detects semver bump level from Conventional Commits", () => {
    assert.equal(detectBumpFromCommits([{ subject: "fix: ai endpoint url" }]), "patch");
    assert.equal(detectBumpFromCommits([{ subject: "feat(ai): add OpenRouter model list" }]), "minor");
    assert.equal(
      detectBumpFromCommits([
        { subject: "fix: minor tweak" },
        { subject: "feat!: replace IPC payload" },
      ]),
      "major",
    );
    assert.equal(
      detectBumpFromCommits([{ subject: "refactor: cleanup", body: "BREAKING CHANGE: drops legacy schema" }]),
      "major",
    );
  });

  it("identifies release and skip-marker commits", () => {
    assert.equal(shouldSkipReleaseCommit("chore(release): v0.1.4 [skip ci]"), true);
    assert.equal(shouldSkipReleaseCommit("docs: update readme [skip release]"), true);
    assert.equal(shouldSkipReleaseCommit("fix: ai sidebar endpoints"), false);
  });
});
