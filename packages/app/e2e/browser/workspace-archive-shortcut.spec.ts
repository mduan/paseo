import { existsSync } from "node:fs";
import { expect, test } from "../support/fixtures";
import { gotoAppShell } from "../support/helpers/app";
import { seedRunningMockAgentWorkspace } from "../support/helpers/mock-agent";
import { seedWorkspace } from "../support/helpers/seed-client";
import {
  expectWorkspaceAbsentFromSidebar,
  selectWorkspaceInSidebar,
} from "../support/helpers/sidebar";
import { waitForSidebarHydration } from "../support/helpers/workspace-ui";

test.describe("Workspace archive shortcut", () => {
  test("keeps running agents after cancellation and stops them after confirmation", async ({
    page,
  }) => {
    const workspace = await seedRunningMockAgentWorkspace({
      repoPrefix: "running-archive-shortcut-",
      title: "Running agent",
      model: "five-minute-stream",
      initialPrompt: "stay running",
    });

    try {
      await gotoAppShell(page);
      await waitForSidebarHydration(page);
      await selectWorkspaceInSidebar(page, workspace.workspaceId);
      const modifier = process.platform === "darwin" ? "Meta" : "Control";

      const canceledWarning = page.waitForEvent("dialog");
      page.once("dialog", (dialog) => void dialog.dismiss());
      await page.keyboard.press(`${modifier}+Shift+Backspace`);
      expect((await canceledWarning).message()).toContain("has running agents");
      await selectWorkspaceInSidebar(page, workspace.workspaceId);
      const runningAgent = await workspace.client.fetchAgent({ agentId: workspace.agentId });
      expect(runningAgent?.agent.status).toBe("running");
      expect(runningAgent?.agent.archivedAt).toBeNull();

      const acceptedWarning = page.waitForEvent("dialog");
      page.once("dialog", (dialog) => void dialog.accept());
      await page.keyboard.press(`${modifier}+Shift+Backspace`);
      expect((await acceptedWarning).message()).toContain("has running agents");
      await expectWorkspaceAbsentFromSidebar(page, workspace.workspaceId);
      await expect
        .poll(async () => {
          const agent = await workspace.client.fetchAgent({ agentId: workspace.agentId });
          return agent?.agent.status;
        })
        .not.toBe("running");
    } finally {
      await workspace.cleanup();
    }
  });

  test("archives the selected workspace without removing its local checkout", async ({ page }) => {
    const workspace = await seedWorkspace({ repoPrefix: "archive-shortcut-" });

    try {
      await gotoAppShell(page);
      await waitForSidebarHydration(page);
      await selectWorkspaceInSidebar(page, workspace.workspaceId);

      const modifier = process.platform === "darwin" ? "Meta" : "Control";
      await page.keyboard.press(`${modifier}+Shift+Backspace`);

      await expectWorkspaceAbsentFromSidebar(page, workspace.workspaceId);
      expect(existsSync(workspace.repoPath)).toBe(true);
    } finally {
      await workspace.cleanup();
    }
  });
});
