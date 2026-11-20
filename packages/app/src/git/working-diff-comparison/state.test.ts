import { describe, expect, it } from "vitest";
import {
  LiveDiffComparison,
  expireWorkingDiffComparisonsInState,
  resolveWorkingDiffComparisonFromState,
  selectWorkingDiffComparisonInState,
  type WorkingDiffComparisonState,
  workingDiffComparisonKey,
} from "./state";

const checkout = { serverId: "server-1", workspaceId: "workspace-1", cwd: "/repo" };

function emptyState(): WorkingDiffComparisonState {
  return { overrides: {} };
}

describe("working diff comparison", () => {
  it("scopes selection to the workspace checkout rather than a panel", () => {
    expect(workingDiffComparisonKey(checkout)).toBe(
      "working-diff:server=server-1:workspace=workspace-1",
    );
    expect(workingDiffComparisonKey({ ...checkout, workspaceId: "workspace-2" })).not.toBe(
      workingDiffComparisonKey(checkout),
    );
    expect(workingDiffComparisonKey({ ...checkout, workspaceId: null, cwd: "/repo/" })).toBe(
      "working-diff:server=server-1:cwd=%2Frepo",
    );
  });

  it("defaults to All changes for clean and dirty checkouts and honors a manual selection", () => {
    expect(
      resolveWorkingDiffComparisonFromState(emptyState(), { ...checkout, isDirty: true }),
    ).toBe(LiveDiffComparison.All);
    expect(
      resolveWorkingDiffComparisonFromState(emptyState(), { ...checkout, isDirty: false }),
    ).toBe(LiveDiffComparison.All);

    const selected = selectWorkingDiffComparisonInState(emptyState(), {
      ...checkout,
      comparison: "base",
      isDirty: true,
    });
    expect(resolveWorkingDiffComparisonFromState(selected, { ...checkout, isDirty: true })).toBe(
      "base",
    );
  });

  it("keeps the dirty-state default on hosts without combined diffs", () => {
    expect(
      resolveWorkingDiffComparisonFromState(emptyState(), {
        ...checkout,
        isDirty: true,
        combinedDiffSupported: false,
      }),
    ).toBe("uncommitted");
    expect(
      resolveWorkingDiffComparisonFromState(emptyState(), {
        ...checkout,
        isDirty: false,
        combinedDiffSupported: false,
      }),
    ).toBe("base");
  });

  it("masks and expires stale selections for every workspace on the checkout", () => {
    let state = selectWorkingDiffComparisonInState(emptyState(), {
      ...checkout,
      comparison: "base",
      isDirty: true,
    });
    state = selectWorkingDiffComparisonInState(state, {
      ...checkout,
      workspaceId: "workspace-2",
      comparison: "uncommitted",
      isDirty: false,
    });
    state = selectWorkingDiffComparisonInState(state, {
      serverId: "server-2",
      workspaceId: "workspace-3",
      cwd: "/other",
      comparison: "base",
      isDirty: true,
    });

    expect(resolveWorkingDiffComparisonFromState(state, { ...checkout, isDirty: false })).toBe(
      LiveDiffComparison.All,
    );
    const expired = expireWorkingDiffComparisonsInState(state, {
      serverId: checkout.serverId,
      cwd: checkout.cwd,
      isDirty: false,
    });
    expect(expired.overrides[workingDiffComparisonKey(checkout)]).toBeUndefined();
    expect(
      expired.overrides[workingDiffComparisonKey({ ...checkout, workspaceId: "workspace-2" })],
    ).toBeDefined();
    expect(
      expired.overrides[
        workingDiffComparisonKey({
          serverId: "server-2",
          workspaceId: "workspace-3",
          cwd: "/other",
        })
      ],
    ).toBeDefined();
  });

  it("keeps state identity when nothing expires", () => {
    const state = selectWorkingDiffComparisonInState(emptyState(), {
      ...checkout,
      comparison: "base",
      isDirty: true,
    });
    expect(
      expireWorkingDiffComparisonsInState(state, {
        serverId: checkout.serverId,
        cwd: checkout.cwd,
        isDirty: true,
      }),
    ).toBe(state);
  });

  it("keeps All Changes selected across dirty-state changes", () => {
    const selected = selectWorkingDiffComparisonInState(emptyState(), {
      ...checkout,
      comparison: LiveDiffComparison.All,
      isDirty: false,
    });
    const expired = expireWorkingDiffComparisonsInState(selected, { ...checkout, isDirty: true });
    expect(expired).toBe(selected);
    expect(resolveWorkingDiffComparisonFromState(expired, { ...checkout, isDirty: true })).toBe(
      LiveDiffComparison.All,
    );
  });

  it("keeps a turn comparison across dirty-state changes", () => {
    const selected = selectWorkingDiffComparisonInState(emptyState(), {
      ...checkout,
      comparison: "last_turn",
      isDirty: false,
    });
    const expired = expireWorkingDiffComparisonsInState(selected, { ...checkout, isDirty: true });

    expect(expired).toBe(selected);
    expect(resolveWorkingDiffComparisonFromState(expired, { ...checkout, isDirty: true })).toBe(
      "last_turn",
    );
  });
});
