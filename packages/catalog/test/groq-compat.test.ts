import { describe, expect, it } from "bun:test";
import { buildModel } from "@oh-my-pi/pi-catalog/build";
import { resolveModelPolicy } from "@oh-my-pi/pi-catalog/compat/resolve";
import { Effort } from "@oh-my-pi/pi-catalog/effort";
import { getBundledModel } from "@oh-my-pi/pi-catalog/models";
import { spec } from "./helpers/ucatalog2";

// Groq validates request properties strictly: `reasoning_content` on an assistant turn and Qwen's
// `enable_thinking` both answer 400 "property ... is unsupported".
const discovered = (id: string, reasoning: boolean) =>
	spec("openai-completions", "groq", id, { baseUrl: "https://api.groq.com/openai/v1", reasoning });
const NO_REPLAY = { requiresReasoningContentForToolCalls: false };
const QWEN_EFFORT = { thinkingFormat: "openai", reasoningDisableMode: "none-effort" };

describe("Groq wire compat", () => {
it("never replays reasoning_content on Kimi tool-call turns, unlike other hosts", () => {
		expect(getBundledModel("groq", "moonshotai/kimi-k2-instruct").compat).toMatchObject(NO_REPLAY);
		expect(getBundledModel("groq", "moonshotai/kimi-k2-instruct-0905").compat).toMatchObject(NO_REPLAY);
		expect(resolveModelPolicy(discovered("moonshotai/kimi-k2-instruct-1205", false)).compat).toMatchObject(NO_REPLAY);
		expect(getBundledModel("moonshot", "kimi-k2-0905-preview").compat).toMatchObject({
			requiresReasoningContentForToolCalls: true,
		});
	});

	it("drives Qwen through reasoning_effort with only the values Groq accepts", () => {
		const qwen = getBundledModel("groq", "qwen/qwen3.8-27b");
		expect(qwen.compat).toMatchObject(QWEN_EFFORT);
		expect(qwen.thinking?.efforts).toEqual([Effort.Low, Effort.Medium, Effort.High]);
		// Documented Qwen ladder is low/medium/high; `minimal` is a 400.
		expect(resolveModelPolicy(discovered("qwen/qwen3.9-32b", true)).compat).toMatchObject(QWEN_EFFORT);
		expect(buildModel(discovered("qwen/qwen3.9-32b", true)).thinking?.efforts).toEqual([
			Effort.Low,
			Effort.Medium,
			Effort.High,
		]);
// Qwen 3.6 takes only `default` (thinking on) or `none`.
		const qwen36 = getBundledModel("groq", "qwen/qwen3.6-27b");
		expect(qwen36.thinking).toMatchObject({ efforts: [Effort.High], effortMap: { high: "default" } });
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
