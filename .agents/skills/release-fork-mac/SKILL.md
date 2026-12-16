---
name: release-fork-mac
description: Prepare the shared fork version, publish changed Paseo fork daemon inputs when needed, and build the Apple Silicon Mac DMG. Use for "release fork mac" or "/release-fork-mac".
---

# Release fork Mac

Read **Fork CLI release** in `docs/release.md` and the fork scripts in `package.json`. Use this `mduan/paseo` checkout. Publish only `@mduan/paseo-cli`, without Git pushes or GitHub releases.

A workflow request authorizes conditional publication, merging the release into local `main`, and the local build. Skill edits and previews do not authorize releases.

Log builds in task-specific temporary files. Wait for successful exits. Always build the DMG, even with skipped publication or an unresolved baseline.

## Prepare the version

Run [Fork version preparation](../../../docs/release.md#fork-version-preparation) before building or publishing, even when npm publication is skipped.
Reuse a version already prepared by Android when the shared procedure permits it.

Merge the prepared release into local `main`. If already on `main`, verify it contains the prepared commit.
Run shared preparation again to record the integrated `main` commit. It reuses the version unless integration adds release inputs.
For combined Mac and Android requests, use the resulting prepared commit for both artifacts.

## Decide whether publication is needed

1. Check the remote, branch, working tree, and root version. Obey repository rules for branches, unrelated changes, and uncommitted release inputs.
2. Query npm:

   ```bash
   npm view @mduan/paseo-cli version gitHead dist-tags --json --prefer-online --fetch-retries=0 --fetch-timeout=15000
   ```

   Record `latest`. Query its exact-version metadata and the prepared version's metadata.
   Registry metadata proves publication, not local versions or upload acknowledgements.

3. Verify npm `gitHead` belongs to this fork and matches its version. If absent, corroborate a version commit/tag through release records or the published tarball. If unresolved, ask for the baseline and defer publication.
4. Read `git diff <published-sha> <prepared-commit> -- <inputs>`. Derive inputs from `scripts/pack-fork-cli.mjs`, CLI workspace dependencies, and the daemon web UI build. Count runtime source/assets, dependencies, patches, and build/packaging changes, including the bundled web UI. Exclude tests, docs, version-only edits, and desktop-only changes.
5. Report the published version, baseline, changes, and publication decision. If behind or diverged from a newer published build, resolve the intended source before replacing `latest`.

## Publish changed daemon inputs

If relevant inputs match the published build, skip publication.

1. If the prepared version is unpublished and newer than `latest`, retain that version for publication without another bump.
   If that version is already published or pending, resolve its source before retrying.
   If its daemon inputs match, continue at step 5 without republishing.
   If its daemon inputs differ, return to shared preparation for an unused version before either platform builds.
   If publication requires advancing beyond `latest`, select the version through shared preparation.
2. From the prepared `main` checkout, run `npm run release:fork:cli` without skip flags or `--publish`.
   This rebuilds the server, declarations, and web UI. Retain the tarball path.
3. Review changes and related callers. Run `npm run format`, `npm run lint`, and `npm run typecheck` under repository rebuild guidance. Run focused tests as needed, never the full suite. Commit remaining release changes.
   If those changes affect release inputs, return to shared preparation before publishing or building either artifact.
4. Publish the verified tarball once:

   ```bash
   npm publish dist/fork-cli/mduan-paseo-cli-<version>.tgz --access public --tag latest
   ```

   Prereleases require explicit `latest`. Avoid workspace publication and `npm run release:fork`, which bypass these checks.

5. Verify the exact version and `latest` with fresh queries. Match remote `dist.shasum` to the tarball's SHA-1. For accepted uploads still in processing, poll every 30 seconds for up to 10 minutes during the Mac build. After timeouts or ambiguous results, inspect exact-version metadata before retrying. If unresolved, report pending and preserve the version, tarball, and logs. Do not allocate another version or republish blindly.

## Build and report the Mac app

1. Run `npm run build:fork` from the prepared `main` checkout, including when publication was skipped or deferred. It disables desktop publication and uses ad hoc signing without notarization.
   When HEAD and the clean tree are unchanged, it reuses the server build from `release:fork:cli`.
   Otherwise, it rebuilds the server. The log records the decision.
2. Verify a nonempty `packages/desktop/release/Paseo-<version>-arm64.dmg` for the workspace version. Leave it unopened and unmounted. Installation and main-daemon restart (port 6767) require separate permission.
3. Check this project's workspaces/worktrees for commits missing from local `main`, accounting for equivalent changes already merged. List workspace, branch, and outstanding commits after the DMG link, or state none. This check is informational and must not block the release.
4. Report publication status (skipped, verified, pending, or failed), version/release commit, signing limitation, and unfinished-step logs. In the final response, output a clickable Markdown file link to the verified DMG. Use its full absolute path as both the link label and target: `[<checkout>/packages/desktop/release/Paseo-<version>-arm64.dmg](<checkout>/packages/desktop/release/Paseo-<version>-arm64.dmg)`.
