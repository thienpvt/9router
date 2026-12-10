import { expect, it, vi } from "vitest";
import "../translator/registerAll.js";
import { handleChatCore } from "../../open-sse/handlers/chatCore.js";
import { createSSETransformStreamWithLogger } from "../../open-sse/utils/stream.js";

const { execute } = vi.hoisted(() => ({ execute: vi.fn() }));
vi.mock("../../open-sse/executors/index.js", () => ({ getExecutor: () => ({ execute }) }));
vi.mock("@/lib/usageDb.js", () => ({
  trackPendingRequest: vi.fn(), appendRequestLog: async () => {}, saveRequestDetail: async () => {}, saveRequestUsage: async () => {},
}));

const ember = "muse-ember-1.1-free";
it.each([
  [ember, "claude", 1024, 16384, "stop", "end_turn"],
  [ember, "claude", 24000, 24000, "tool_calls", "tool_use"],
  [ember, "claude", 4096, 16384, "private\nfinish", "end_turn"],
  [ember, "claude", 8192, 16384, null, "none"],
  [ember, "openai", 1024, 1024, "stop", null],
  ["glm-5.3", "claude", 1024, 1024, "stop", null],
])("%s from %s, max_tokens=%i", async (model, source, requested, budget, finish, stop) => {
  const chunk = delta => ({ choices: [{ delta, finish_reason: null }] });
  const frames = [chunk({ content: "private text" }), chunk({ tool_calls: [{ index: 0, id: "private-id", function: { name: "private-tool", arguments: "{}" } }] })];
  frames.push(finish ? { choices: [{ delta: {}, finish_reason: finish }] } : { error: { message: "private error" } });
  const sse = frames.map(frame => `data: ${JSON.stringify(frame)}\n\n`).join(""); // EOF without [DONE]
  execute.mockImplementationOnce(async ({ body }) => ({ transformedBody: body, headers: {}, response: new Response(sse, { headers: { "content-type": "text/event-stream" } }) }));
  const log = { line: vi.fn(), debug: vi.fn() };
  const { response } = await handleChatCore({ modelInfo: { provider: "opencode-go", model }, sourceFormatOverride: source,
    body: { model, messages: [{ role: "user", content: "private prompt" }], stream: true, max_tokens: requested }, credentials: {}, log });
  const wire = await response.text();
  expect(execute.mock.lastCall[0].body.max_tokens).toBe(budget);
  const traces = log.line.mock.calls.filter(([, tag]) => tag === "[MUSE_TURN]").map(([, , msg]) => msg);
  if (!stop) return expect(traces).toEqual([]);
  expect(traces).toHaveLength(1);
  expect(traces[0]).toContain(`finish_reason=${finish === null ? "none" : finish.includes("private") ? "other" : finish} tool_call=true stop_reason=${stop}`);
  expect(traces[0]).toContain(`max_tokens=${budget}`);
  expect(traces[0]).not.toContain("private");
  expect(wire.includes('"type":"message_stop"')).toBe(Boolean(finish));
  if (!finish) expect(traces[0]).toContain("upstream_error=true outcome=eof");
});

it("traces cancellation after text without treating it as a clean finish", async () => {
  const traceMuseTurn = vi.fn();
  const stream = createSSETransformStreamWithLogger("openai", "claude", "opencode-go", { traceMuseTurn }, null, ember);
  const reader = stream.readable.getReader();
  const writer = stream.writable.getWriter();
  const first = reader.read();
  await writer.write(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"private"}}]}\n\n'));
  await first;
  await reader.cancel("private cancellation reason");
  expect(traceMuseTurn.mock.calls).toEqual([["finish_reason=none tool_call=false stop_reason=none upstream_error=false outcome=interrupted"]]);
});
