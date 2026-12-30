import type { AgentFeature, AgentFeatureToggle } from "../../agent-sdk-types.js";
import type { ClaudeModelCapabilities } from "./models.js";

export const CLAUDE_FAST_MODE_FEATURE: Omit<AgentFeatureToggle, "value"> = {
  type: "toggle",
  id: "fast_mode",
  label: "Fast",
  description: "Lower latency responses at higher token cost",
  tooltip: "Toggle fast mode",
  icon: "zap",
};

export function buildClaudeFeatures(input: {
  capabilities: Pick<ClaudeModelCapabilities, "supportsFastMode">;
  fastModeEnabled: boolean;
}): AgentFeature[] {
  if (!input.capabilities.supportsFastMode) {
    return [];
  }

  return [
    {
      ...CLAUDE_FAST_MODE_FEATURE,
      value: input.fastModeEnabled,
    },
  ];
}
