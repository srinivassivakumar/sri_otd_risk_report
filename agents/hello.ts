import { defineAgent } from "@flue/runtime";
import { local } from "@flue/runtime/node";
import { sayHello } from "../tools/sayHello.js";
import hello from "../skills/hello/SKILL.md" with { type: "skill" };

export default defineAgent(() => {
	const model = process.env.OPENROUTER_MODEL;

	if (!model) {
		throw new Error("OPENROUTER_MODEL is required");
	}

	return {
		model,
		instructions:
			"You are a friendly hello-world agent. Greet the user, use the sayHello tool to produce a timestamped greeting, and write the result to output/hello.txt in the sandbox.",
		tools: [sayHello],
		skills: [hello],
		sandbox: local(),
	};
});
