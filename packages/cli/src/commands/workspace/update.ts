/* oxlint-disable typescript/consistent-type-definitions -- Workspace instructions require type aliases. */
import type { Command } from "commander";
import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import type { LinearIssue } from "@getpaseo/protocol/messages";
import { updateLinearIssues } from "@getpaseo/protocol/linear-issues";
import { connectToDaemon } from "../../utils/client.js";
import type { DaemonTarget } from "../../utils/daemon-target.js";
import type { CommandError, OutputSchema, SingleResult } from "../../output/index.js";

type WorkspaceUpdateResult = {
  workspaceId: string;
  linearIssues?: LinearIssue[];
  baseRef?: string;
};

type WorkspaceUpdateOptions = {
  daemonTarget: DaemonTarget;
  addLinearIssue?: string[];
  removeLinearIssue?: string[];
  base?: string;
};

type SetWorkspaceBaseRefInput = {
  client: DaemonClient;
  workspaceId: string;
  base: string;
};

const schema: OutputSchema<WorkspaceUpdateResult> = {
  idField: "workspaceId",
  columns: [
    { header: "WORKSPACE ID", field: "workspaceId", width: 24 },
    { header: "BASE REF", field: "baseRef", width: 32 },
    {
      header: "LINEAR ISSUES",
      field: (result) => result.linearIssues?.map((issue) => issue.identifier).join(", ") ?? "",
    },
  ],
};

async function setWorkspaceBaseRef({
  client,
  workspaceId,
  base,
}: SetWorkspaceBaseRefInput): Promise<string> {
  // COMPAT(checkoutSetBaseRef): added in v0.11.0, remove gate after 2027-04-02.
  if (!client.getLastServerInfoMessage()?.features?.checkoutSetBaseRef) {
    throw {
      code: "DAEMON_UPDATE_REQUIRED",
      message: "Update the host to change a workspace's comparison base.",
    } satisfies CommandError;
  }

  let cwd: string | undefined;
  let cursor: string | undefined;
  do {
    const payload = await client.fetchWorkspaces({ page: { limit: 200, cursor } });
    cwd = payload.entries.find((workspace) => workspace.id === workspaceId)?.workspaceDirectory;
    cursor = payload.pageInfo.nextCursor ?? undefined;
  } while (!cwd && cursor);
  if (!cwd) {
    throw {
      code: "WORKSPACE_NOT_FOUND",
      message: `Workspace is not active or does not exist: ${workspaceId}`,
    } satisfies CommandError;
  }

  const branch = await client.validateBranch({ cwd, branchName: base });
  if (branch.error || !branch.exists || !branch.resolvedRef) {
    throw {
      code: "INVALID_BASE_REF",
      message: branch.error ?? `Base branch not found: ${base}`,
    } satisfies CommandError;
  }
  let baseRef = branch.resolvedRef;
  if (!baseRef.startsWith("refs/")) {
    const prefix = branch.isRemote ? "refs/remotes/" : "refs/heads/";
    baseRef = `${prefix}${baseRef}`;
  }
  const result = await client.checkoutSetBaseRef(cwd, baseRef);
  if (!result.success) {
    throw {
      code: "WORKSPACE_UPDATE_FAILED",
      message: result.error?.message ?? "Failed to update the comparison base.",
    } satisfies CommandError;
  }
  return baseRef;
}

export async function runUpdateCommand(
  workspaceId: string,
  options: WorkspaceUpdateOptions,
  _command: Command,
): Promise<SingleResult<WorkspaceUpdateResult>> {
  const add = options.addLinearIssue ?? [];
  const remove = options.removeLinearIssue ?? [];
  const base = options.base?.trim();
  const updateIssues = add.length > 0 || remove.length > 0;
  const emptyBase = options.base !== undefined && !base;
  if (!workspaceId.trim() || (!updateIssues && !base) || emptyBase) {
    throw {
      code: "INVALID_OPTIONS",
      message:
        "Pass a workspace ID and --base <branch>, --add-linear-issue <URL>, or --remove-linear-issue <URL>.",
    } satisfies CommandError;
  }
  try {
    updateLinearIssues({ add, remove });
  } catch (error) {
    throw {
      code: "INVALID_OPTIONS",
      message: error instanceof Error ? error.message : String(error),
    } satisfies CommandError;
  }
  const client = await connectToDaemon({ target: options.daemonTarget });
  try {
    const data: WorkspaceUpdateResult = { workspaceId };
    if (base) {
      data.baseRef = await setWorkspaceBaseRef({ client, workspaceId, base });
    }
    if (updateIssues) {
      const result = await client.updateWorkspaceLinearIssues({ workspaceId, add, remove });
      data.linearIssues = result.linearIssues;
    }
    return { type: "single", data, schema };
  } finally {
    await client.close().catch(() => undefined);
  }
}
