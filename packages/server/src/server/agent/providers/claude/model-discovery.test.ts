import { EventEmitter } from "node:events";
import type { ChildProcess } from "node:child_process";
import { stat } from "node:fs/promises";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  discoverClaudeModels,
  killExitingClaudeModelDiscoveries,
  parseClaudeInitializationResult,
} from "./model-discovery.js";

function createFakeChild(exited = true): ChildProcess {
  const emitter = new EventEmitter();
  return Object.assign(emitter, {
    pid: 999999,
    exitCode: exited ? 0 : null,
    signalCode: null,
    killed: false,
    kill: vi.fn(() => {
      (emitter as unknown as { exitCode: number | null }).exitCode = 0;
      emitter.emit("exit", 0, null);
      return true;
    }),
  }) as unknown as ChildProcess;
}

afterEach(async () => {
  await killExitingClaudeModelDiscoveries();
});

describe("parseClaudeInitializationResult", () => {
  it("extracts models, version, apiProvider, fastModeDisabledReason, and untyped fields", () => {
    const result = parseClaudeInitializationResult({
      claude_code_version: " 2.1.358 ",
      account: { apiProvider: "firstParty" },
      fast_mode_disabled_reason: "disabled_by_env",
      models: [
        {
          value: "default",
          resolvedModel: "claude-opus-5-6",
          displayName: "Opus 5.6",
          description: "Latest Opus",
          overflow: false,
          supportsEffort: true,
          supportedEffortLevels: ["low", "medium", "high", "xhigh", "max", "bogus"],
          supportsAdaptiveThinking: true,
          supportsFastMode: false,
          supportsAutoMode: true,
          supportsThinkingOff: false,
        },
        {
          value: "claude-opus-5",
          displayName: "Opus 5",
          description: "Previous Opus",
          overflow: true,
          supportsThinkingOff: true,
          supportsFastMode: true,
        },
        { value: "   " },
        null,
      ],
    });

    expect(result).toEqual({
      claudeCodeVersion: "2.1.358",
      apiProvider: "firstParty",
      fastModeDisabledReason: "disabled_by_env",
      models: [
        {
          value: "default",
          resolvedModel: "claude-opus-5-6",
          displayName: "Opus 5.6",
          description: "Latest Opus",
          overflow: false,
          supportsEffort: true,
          supportedEffortLevels: ["low", "medium", "high", "xhigh", "max"],
          supportsAdaptiveThinking: true,
          supportsFastMode: false,
          supportsAutoMode: true,
          supportsThinkingOff: false,
        },
        {
          value: "claude-opus-5",
          displayName: "Opus 5",
          description: "Previous Opus",
          overflow: true,
          supportsThinkingOff: true,
          supportsFastMode: true,
        },
      ],
    });
  });

  it("returns empty models for non-object payloads", () => {
    expect(parseClaudeInitializationResult(null)).toEqual({ models: [] });
    expect(parseClaudeInitializationResult("invalid")).toEqual({ models: [] });
  });
});

describe("discoverClaudeModels", () => {
  it("runs initializationResult in an isolated temp cwd and cleans up after exit", async () => {
    let capturedCwd: string | undefined;
    const close = vi.fn();

    const result = await discoverClaudeModels(
      {
        resolveBinary: async () => "/usr/local/bin/claude",
        env: { PATH: "/usr/local/bin" },
      },
      (input, context) => {
        capturedCwd = input.options.cwd;
        expect(input.options.persistSession).toBe(false);
        expect(input.options.tools).toEqual([]);
        expect(input.options.strictMcpConfig).toBe(true);
        expect(input.options.settings).toEqual({ disableAllHooks: true });
        context.onChildProcess?.(createFakeChild(true));
        return {
          initializationResult: async () => ({
            claude_code_version: "2.1.358",
            models: [
              {
                value: "default",
                resolvedModel: "claude-opus-5-6",
                displayName: "Opus 5.6",
                description: "Opus 5.6",
              },
            ],
          }),
          close,
        };
      },
    );

    expect(result.claudeCodeVersion).toBe("2.1.358");
    expect(result.models).toHaveLength(1);
    expect(result.models[0]?.resolvedModel).toBe("claude-opus-5-6");
    expect(close).toHaveBeenCalledTimes(1);
    expect(capturedCwd).toBeDefined();
    await expect(stat(capturedCwd!)).rejects.toThrow();
  });

  it("lets a still-running CLI exit gracefully without killing it until shutdown", async () => {
    const child = createFakeChild(false);
    const close = vi.fn();

    await discoverClaudeModels(
      {
        resolveBinary: async () => "/usr/local/bin/claude",
        env: {},
      },
      (_input, context) => {
        context.onChildProcess?.(child);
        return {
          initializationResult: async () => ({ models: [] }),
          close,
        };
      },
    );

    expect(close).not.toHaveBeenCalled();
    expect(child.kill).not.toHaveBeenCalled();

    child.emit("exit", 0, null);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("aborts cleanly when signal is triggered during handshake", async () => {
    const controller = new AbortController();
    const close = vi.fn();
    let queryOpened!: () => void;
    const opened = new Promise<void>((resolve) => {
      queryOpened = resolve;
    });

    const promise = discoverClaudeModels(
      {
        resolveBinary: async () => "/usr/local/bin/claude",
        env: {},
        signal: controller.signal,
      },
      (_input, context) => {
        context.onChildProcess?.(createFakeChild(true));
        queryOpened();
        return {
          initializationResult: () => new Promise(() => {}),
          close,
        };
      },
    );

    await opened;
    controller.abort(new Error("cancelled"));
    await expect(promise).rejects.toThrow("cancelled");
    expect(close).toHaveBeenCalledTimes(1);
  });
});
