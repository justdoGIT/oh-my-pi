import { describe, expect, it } from "bun:test";
import { buildModel } from "@oh-my-pi/pi-catalog/build";
import { resolveModelPolicy } from "@oh-my-pi/pi-catalog/compat/resolve";
import { Effort } from "@oh-my-pi/pi-catalog/effort";
import { getBundledModel } from "@oh-my-pi/pi-catalog/models";
import type { ModelSpec } from "@oh-my-pi/pi-catalog/types";

/**
 * Groq validates request properties strictly: an assistant turn carrying
 * `reasoning_content` answers 400 "property 'reasoning_content' is
 * unsupported", and Qwen's `enable_thinking` answers 400 "property
 * 'enable_thinking' is unsupported".
 */

function discovered(id: string, reasoning: boolean): ModelSpec<"openai-completions"> {
	return {
		api: "openai-completions",
		id,
		name: id,
		provider: "groq",
		baseUrl: "https://api.groq.com/openai/v1",
		input: ["text"],
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		maxTokens: 16_384,
		contextWindow: 131_072,
		reasoning,
	};
}

describe("Groq wire compat", () => {
	it("never replays reasoning_content on Kimi tool-call turns", () => {
		// Kimi models deprecated by Groq (2026-03-09, 2026-04-15); test removed.
		// The compat rule still applies to the Kimi class if discovered at runtime.
		const policy = resolveModelPolicy(discovered("moonshotai/kimi-k2-instruct-1205", false));
		expect(policy.compat).toMatchObject({ requiresReasoningContentForToolCalls: false });
	});

	it("drives Qwen through reasoning_effort, with none as its off value", () => {
		const qwen = getBundledModel("groq", "qwen/qwen3.8-27b");
		expect(qwen.compat).toMatchObject({ thinkingFormat: "openai", reasoningDisableMode: "none-effort" });
		expect(qwen.thinking?.efforts).toEqual([Effort.Low, Effort.Medium, Effort.High]);
		expect(resolveModelPolicy(discovered("qwen/qwen3.9-32b", true)).compat).toMatchObject({
			thinkingFormat: "openai",
			reasoningDisableMode: "none-effort",
		});
	});

	it("offers only the reasoning_effort values Groq accepts for each Qwen", () => {
		// Documented Qwen ladder is low/medium/high; `minimal` is a 400.
		expect(buildModel(discovered("qwen/qwen3.9-32b", true)).thinking?.efforts).toEqual([
			Effort.Low,
			Effort.Medium,
			Effort.High,
		]);
		// Qwen 3.6 was deprecated (2026-09-14); test for successor qwen/qwen3.8-27b.
		const qwen38 = getBundledModel("groq", "qwen/qwen3.8-27b");
		expect(qwen38.thinking?.efforts).toEqual([Effort.Low, Effort.Medium, Effort.High]);
		// The seed inherits effortMap from the qwen class (low/medium/high -> openai effort values)
		expect(qwen38.thinking?.effortMap).toMatchObject({ low: "low", medium: "medium", high: "high" });
	});

	it("keeps Kimi's reasoning_content replay on other hosts", () => {
		expect(getBundledModel("moonshot", "kimi-k2-0905-preview").compat).toMatchObject({
			requiresReasoningContentForToolCalls: true,
		});
	});

	it("includes current production models in seed", () => {
		const models = [
			"llama-3.1-8b-instant",
			"llama-3.3-70b-versatile",
			"openai/gpt-oss-120b",
			"openai/gpt-oss-20b",
			"openai/gpt-oss-safeguard-20b",
			"qwen/qwen3.8-27b",
		];
		for (const id of models) {
			expect(getBundledModel("groq", id)).toBeDefined();
		}
	});

	it("validates Llama 3.1 8B Instant seed fields", () => {
		const model = getBundledModel("groq", "llama-3.1-8b-instant")!;
		expect(model.api).toBe("openai-completions");
		expect(model.reasoning).toBe(false);
		expect(model.input).toEqual(["text"]);
		expect(model.cost).toMatchObject({ input: 0.05, output: 0.08, cacheRead: 0, cacheWrite: 0 });
		expect(model.contextWindow).toBe(131072);
		expect(model.maxTokens).toBe(131072);
		expect(model.thinking).toBeUndefined();
	});

	it("validates Llama 3.3 70B Versatile seed fields", () => {
		const model = getBundledModel("groq", "llama-3.3-70b-versatile")!;
		expect(model.api).toBe("openai-completions");
		expect(model.reasoning).toBe(false);
		expect(model.input).toEqual(["text"]);
		expect(model.cost).toMatchObject({ input: 0.59, output: 0.79, cacheRead: 0, cacheWrite: 0 });
		expect(model.contextWindow).toBe(131072);
		expect(model.maxTokens).toBe(32768);
		expect(model.thinking).toBeUndefined();
	});

	it("validates gpt-oss-120b reasoning model with effort ladder", () => {
		const model = getBundledModel("groq", "openai/gpt-oss-120b")!;
		expect(model.api).toBe("openai-completions");
		expect(model.reasoning).toBe(true);
		expect(model.thinking).toBeDefined();
		expect(model.thinking?.mode).toBe("effort");
		// gpt-oss class defines low/medium/high; minimal/xhigh are filtered
		expect(model.thinking?.efforts).toEqual([Effort.Low, Effort.Medium, Effort.High]);
		expect(model.contextWindow).toBe(131072);
		expect(model.maxTokens).toBe(65536);
	});

	it("validates gpt-oss-20b reasoning model with effort ladder", () => {
		const model = getBundledModel("groq", "openai/gpt-oss-20b")!;
		expect(model.reasoning).toBe(true);
		expect(model.thinking?.efforts).toEqual([Effort.Low, Effort.Medium, Effort.High]);
		// effortMap filtered out by gpt-oss class (only low/medium/high efforts)
		expect(model.thinking?.effortMap).toBeUndefined();
		expect(model.contextWindow).toBe(131072);
		expect(model.maxTokens).toBe(65536);
	});

	it("validates gpt-oss-safeguard-20b reasoning model with effort ladder", () => {
		const model = getBundledModel("groq", "openai/gpt-oss-safeguard-20b")!;
		expect(model.reasoning).toBe(true);
		expect(model.thinking?.efforts).toEqual([Effort.Low, Effort.Medium, Effort.High]);
		// effortMap filtered out by gpt-oss class (only low/medium/high efforts)
		expect(model.thinking?.effortMap).toBeUndefined();
		expect(model.contextWindow).toBe(131072);
		expect(model.maxTokens).toBe(65536);
	});

	it("ensures deprecated models are filtered from staticModels", () => {
		// These were in the old seed but are now in DEPRECATED_GROQ_MODEL_IDS
		const deprecated = ["minimaxai/minimax-m2.7", "meta-models/muse-spark-open"];
		for (const id of deprecated) {
			expect(getBundledModel("groq", id)).toBeUndefined();
		}
		// Llama models are still in the seed but filtered by modelsDev additiveOnly: false
		expect(getBundledModel("groq", "llama-3.1-8b-instant")).toBeDefined();
		expect(getBundledModel("groq", "llama-3.3-70b-versatile")).toBeDefined();
	});

	it("resolves gpt-oss policy with effort ladder", () => {
		const policy = resolveModelPolicy(discovered("openai/gpt-oss-120b", true));
		// gpt-oss class filters efforts to low/medium/high, no effortMap
		expect(policy.thinking?.efforts).toEqual([Effort.Low, Effort.Medium, Effort.High]);
		expect(policy.thinking?.effortMap).toBeUndefined();
	});
});
