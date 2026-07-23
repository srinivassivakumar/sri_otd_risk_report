import { registerProvider } from "@flue/runtime";

// Eight concise OTD narratives fit comfortably in this budget. Keeping the
// reservation bounded matters because OpenRouter validates the maximum cost
// before it starts a request, even when the model will return far fewer tokens.
export const OTD_OPENROUTER_MAX_TOKENS = 1536;

export function configureOpenRouter(): void {
	registerProvider("openrouter", {
		maxTokens: OTD_OPENROUTER_MAX_TOKENS,
	});
}
