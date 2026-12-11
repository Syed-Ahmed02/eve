import { afterEach, describe, expect, it, vi } from "vitest";
import { callAdapterEventHandler } from "#channel/adapter.js";
import { ContextContainer } from "#context/container.js";
import { SessionIdKey } from "#context/keys.js";
import { registerHost } from "#execution/hosts.js";
import { SUBAGENT_ADAPTER } from "#hosts/workflow/subagents/adapter.js";

function createAdapterContext() {
  const ctx = new ContextContainer();
  ctx.set(SessionIdKey, "child-session");
  return {
    ctx,
    scope: { turnId: "turn-1" },
    state: {
      callId: "call-1",
      parentContinuationToken: "parent-tok",
      parentSessionId: "parent-session",
      subagentName: "writer",
    },
    view: {
      interactions: {},
      responses: {
        "resp-1": { deliveryId: "del-1", interactionId: "int-1" },
      },
    },
  } as never;
}

describe("SUBAGENT_ADAPTER", () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (cleanups.length > 0) cleanups.pop()?.();
    vi.restoreAllMocks();
  });

  it("logs a warning and returns cleanly when the parent hook is already gone", async () => {
    cleanups.push(
      registerHost({
        deliver: async () => "gone",
        runEnded: () => undefined,
        cancelRun: () => undefined,
      }),
    );

    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const ctx = createAdapterContext();

    await callAdapterEventHandler(
      SUBAGENT_ADAPTER,
      {
        type: "interaction.settled",
        data: { interactionId: "int-1", outcome: "cancelled" },
      } as never,
      ctx,
    );
    await callAdapterEventHandler(
      SUBAGENT_ADAPTER,
      {
        type: "response.settled",
        data: { responseId: "resp-1", outcome: "rejected", reason: "aborted" },
      } as never,
      ctx,
    );

    expect(errorSpy).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledTimes(2);
    expect(warnSpy.mock.calls[0]?.[0]).toBe(
      "[eve:execution.subagent-adapter] failed to forward a child's interaction to its parent",
    );
  });

  it("rethrows unexpected delivery errors", async () => {
    cleanups.push(
      registerHost({
        deliver: async () => {
          throw new Error("upstream 503");
        },
        runEnded: () => undefined,
        cancelRun: () => undefined,
      }),
    );

    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const ctx = createAdapterContext();

    await expect(
      SUBAGENT_ADAPTER["interaction.settled"]?.(
        {
          type: "interaction.settled",
          data: { interactionId: "int-1", outcome: "cancelled" },
        } as never,
        ctx,
      ),
    ).rejects.toThrow("upstream 503");
    expect(warnSpy).toHaveBeenCalledTimes(1);
  });
});
