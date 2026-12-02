#!/usr/bin/env npx tsx

import assert from "node:assert";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { connectToDaemon } from "../src/utils/client.ts";
import { createE2ETestContext } from "./helpers/test-daemon.ts";

console.log("=== Workspace Rename Command ===\n");

const ctx = await createE2ETestContext({ timeout: 30000 });

try {
  const created = await ctx.paseo([
    "workspace",
    "create",
    "--isolation",
    "local",
    "--path",
    ctx.workDir,
    "--title",
    "Original title",
    "--json",
  ]);
  assert.strictEqual(created.exitCode, 0, created.stderr);
  const workspaceId = JSON.parse(created.stdout).workspaceId as string;

  const issueUrl = "https://linear.app/acme/issue/ENG-123";
  const linked = await ctx.paseo([
    "workspace",
    "update",
    workspaceId,
    "--add-linear-issue",
    issueUrl,
    "--add-linear-issue",
    `${issueUrl}/a-title?query#fragment`,
    "--json",
  ]);
  assert.strictEqual(linked.exitCode, 0, linked.stderr);
  assert.deepStrictEqual(JSON.parse(linked.stdout), {
    workspaceId,
    linearIssues: [{ identifier: "ENG-123", url: issueUrl }],
  });
  for (const id of ["missing-workspace", ""]) {
    const invalid = await ctx.paseo([
      "workspace",
      "update",
      id,
      "--add-linear-issue",
      issueUrl,
      "--json",
    ]);
    assert.notStrictEqual(invalid.exitCode, 0);
  }
  const invalidUrl = await ctx.paseo([
    "workspace",
    "update",
    workspaceId,
    "--add-linear-issue",
    "https://linear.app/acme/issue/ENG-999",
    "--add-linear-issue",
    "ENG-1",
    "--json",
  ]);
  assert.notStrictEqual(invalidUrl.exitCode, 0);
  const unchanged = await ctx.paseo([
    "workspace",
    "update",
    workspaceId,
    "--add-linear-issue",
    issueUrl,
    "--json",
  ]);
  assert.deepStrictEqual(JSON.parse(unchanged.stdout), JSON.parse(linked.stdout));
  const unlinked = await ctx.paseo([
    "workspace",
    "update",
    workspaceId,
    "--remove-linear-issue",
    `${issueUrl}/old-title#comment`,
    "--json",
  ]);
  assert.strictEqual(unlinked.exitCode, 0, unlinked.stderr);
  assert.deepStrictEqual(JSON.parse(unlinked.stdout), { workspaceId, linearIssues: [] });

  const repoDir = join(ctx.workDir, "repo");
  mkdirSync(repoDir);
  function git(...args: string[]): string {
    return execFileSync("git", args, { cwd: repoDir, encoding: "utf8", stdio: "pipe" }).trim();
  }
  git("init", "--initial-branch=main");
  git("config", "user.name", "Paseo Test");
  git("config", "user.email", "test@example.com");
  git("-c", "commit.gpgsign=false", "commit", "--allow-empty", "-m", "initial");
  git("branch", "parent");
  git("update-ref", "refs/remotes/origin/parent", "HEAD");
  git("update-ref", "refs/remotes/upstream/parent", "HEAD");
  git("checkout", "-b", "feature");
  git("-c", "commit.gpgsign=false", "commit", "--allow-empty", "-m", "feature");
  const head = git("rev-parse", "HEAD");
  writeFileSync(join(repoDir, "work.txt"), "uncommitted work\n");
  const gitWorkspace = await ctx.paseo([
    "workspace",
    "create",
    "--isolation",
    "local",
    "--path",
    repoDir,
    "--json",
  ]);
  assert.strictEqual(gitWorkspace.exitCode, 0, gitWorkspace.stderr);
  const gitWorkspaceId = JSON.parse(gitWorkspace.stdout).workspaceId as string;
  const client = await connectToDaemon({
    target: { kind: "endpoint", host: `127.0.0.1:${ctx.port}` },
  });
  try {
    for (const [base, baseRef, label] of [
      ["parent", "refs/heads/parent", "parent"],
      ["refs/heads/main", "refs/heads/main", "main"],
      ["refs/remotes/upstream/parent", "refs/remotes/upstream/parent", "upstream/parent"],
      ["origin/parent", "refs/remotes/origin/parent", "origin/parent"],
    ] as const) {
      const updated = await ctx.paseo([
        "workspace",
        "update",
        gitWorkspaceId,
        "--base",
        base,
        "--json",
      ]);
      assert.strictEqual(updated.exitCode, 0, updated.stderr);
      assert.deepStrictEqual(JSON.parse(updated.stdout), { workspaceId: gitWorkspaceId, baseRef });
      assert.strictEqual((await client.getCheckoutStatus(repoDir)).baseRefLabel, label);
    }
    for (const args of [
      [gitWorkspaceId, "--base", "missing"],
      [gitWorkspaceId, "--base", "refs/heads/missing"],
      [gitWorkspaceId, "--base", "origin/missing"],
      [gitWorkspaceId, "--base", "HEAD"],
      [gitWorkspaceId, "--base", " "],
      [gitWorkspaceId],
      ["missing-workspace", "--base", "main"],
      [workspaceId, "--base", "main"],
      [gitWorkspaceId, "--base", "main", "--add-linear-issue", "ENG-1"],
    ]) {
      const invalid = await ctx.paseo(["workspace", "update", ...args, "--json"]);
      assert.notStrictEqual(invalid.exitCode, 0, JSON.stringify(args));
    }
    assert.strictEqual((await client.getCheckoutStatus(repoDir)).baseRefLabel, "origin/parent");
    assert.strictEqual(git("rev-parse", "HEAD"), head);
    assert.strictEqual(git("branch", "--show-current"), "feature");
    assert.strictEqual(readFileSync(join(repoDir, "work.txt"), "utf8"), "uncommitted work\n");

    const combined = await ctx.paseo([
      "workspace",
      "update",
      gitWorkspaceId,
      "--base",
      "main",
      "--add-linear-issue",
      issueUrl,
      "--json",
    ]);
    assert.strictEqual(combined.exitCode, 0, combined.stderr);
    assert.deepStrictEqual(JSON.parse(combined.stdout), {
      workspaceId: gitWorkspaceId,
      baseRef: "refs/heads/main",
      linearIssues: [{ identifier: "ENG-123", url: issueUrl }],
    });
    const archived = await ctx.paseo(["workspace", "archive", gitWorkspaceId, "--json"]);
    assert.strictEqual(archived.exitCode, 0, archived.stderr);
    const inactive = await ctx.paseo([
      "workspace",
      "update",
      gitWorkspaceId,
      "--base",
      "parent",
      "--json",
    ]);
    assert.notStrictEqual(inactive.exitCode, 0);
  } finally {
    await client.close();
  }

  const renamed = await ctx.paseo(["workspace", "rename", workspaceId, "Auth rework", "--json"]);
  assert.strictEqual(renamed.exitCode, 0, renamed.stderr);
  assert.deepStrictEqual(JSON.parse(renamed.stdout), {
    workspaceId,
    title: "Auth rework",
  });

  const renamedList = await ctx.paseo(["workspace", "ls", "--json"]);
  assert.strictEqual(renamedList.exitCode, 0, renamedList.stderr);
  assert.strictEqual(
    JSON.parse(renamedList.stdout).find(
      (workspace: { workspaceId: string }) => workspace.workspaceId === workspaceId,
    )?.name,
    "Auth rework",
  );

  const reset = await ctx.paseo(["workspace", "rename", workspaceId, "--reset", "--json"]);
  assert.strictEqual(reset.exitCode, 0, reset.stderr);
  assert.deepStrictEqual(JSON.parse(reset.stdout), { workspaceId, title: null });

  const resetList = await ctx.paseo(["workspace", "ls", "--json"]);
  assert.strictEqual(resetList.exitCode, 0, resetList.stderr);
  assert.strictEqual(
    JSON.parse(resetList.stdout).find(
      (workspace: { workspaceId: string }) => workspace.workspaceId === workspaceId,
    )?.name,
    basename(ctx.workDir),
  );
} finally {
  await ctx.stop();
}

console.log("=== Workspace Rename Command Tests Passed ===");
