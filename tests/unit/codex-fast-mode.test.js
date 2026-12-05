import { describe, expect, it } from "vitest";

import {
  getModelUpstreamId,
  getModelsByProviderId,
  isValidModel,
} from "../../open-sse/config/providerModels.js";
import { CodexExecutor } from "../../open-sse/executors/codex.js";

describe("Codex fast model registry", () => {
  it.each([
    ["gpt-6.2-sol-fast", "gpt-6.2-sol"],
    ["gpt-6.2-sol[1m]-fast", "gpt-6.2-sol"],
    ["gpt-6.2-astra-fast", "gpt-6.2-astra"],
    ["gpt-6.1-sol-fast", "gpt-6.1-sol"],
    ["gpt-6.1-terra-fast", "gpt-6.1-terra"],
    ["gpt-6-astra-fast", "gpt-6-astra"],
    ["gpt-6-sol-fast", "gpt-6-sol"],
    ["gpt-6-luna-fast", "gpt-6-luna"],
    ["gpt-5.6-sol-fast", "gpt-5.6-sol"],
    ["gpt-5.6-sol-review-fast", "gpt-5.6-sol"],
    ["gpt-5.6-terra-fast", "gpt-5.6-terra"],
    ["gpt-5.6-luna-fast", "gpt-5.6-luna"],
    ["codex-auto-review-fast", "codex-auto-review"],
  ])("registers %s with upstream %s", (id, upstreamId) => {
    expect(isValidModel("cx", id)).toBe(true);
    expect(getModelUpstreamId("cx", id)).toBe(upstreamId);
    const entry = getModelsByProviderId("codex").find((m) => m.id === id);
    expect(entry).toMatchObject({ serviceTier: "priority", upstreamModelId: upstreamId });
  });

  it("keeps Lite and thinking metadata on fast variants", () => {
    const entry = getModelsByProviderId("codex").find((m) => m.id === "gpt-6.2-astra-fast");
    expect(entry.responsesLite).toBe(true);
    expect(entry.thinkingLevels).toContain("ultra");
  });

  it("does not add fast variants to unsupported or non-LLM models", () => {
    const ids = new Set(getModelsByProviderId("codex").map((m) => m.id));
    for (const id of ["gpt-reserve-fast", "gpt-daybreak-blue-latest-fast", "gpt-image-2.5-fast", "transcribe-fast"]) {
      expect(ids.has(id)).toBe(false);
    }
  });
});

describe("Codex fast tier injection", () => {
  const credentials = { connectionId: "fixture", accessToken: "fixture-token" };

  it.each([
    ["gpt-6.1-sol-fast", "gpt-6.1-sol"],
    ["gpt-6.2-sol[1m]-fast", "gpt-6.2-sol"],
    ["gpt-5.6-sol-review-fast", "gpt-5.6-sol"],
  ])("sends %s as %s with priority tier", (requested, upstream) => {
    const body = new CodexExecutor().transformRequest(
      requested,
      { model: requested, input: "hi", service_tier: "flex" },
      true,
      credentials
    );
    expect(body.model).toBe(upstream);
    expect(body.service_tier).toBe("priority");
  });

  it("does not inject a tier for the base model", () => {
    const body = new CodexExecutor().transformRequest(
      "gpt-6.1-sol",
      { model: "gpt-6.1-sol", input: "hi" },
      true,
      credentials
    );
    expect(body.model).toBe("gpt-6.1-sol");
    expect(body.service_tier).toBeUndefined();
  });

  it("keeps client fast normalization on a base model", () => {
    const body = new CodexExecutor().transformRequest(
      "gpt-reserve",
      { model: "gpt-reserve", input: "hi", service_tier: "fast" },
      true,
      credentials
    );
    expect(body.service_tier).toBe("priority");
  });
});
