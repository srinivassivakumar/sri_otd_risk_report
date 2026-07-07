import { defineAgent } from "@flue/runtime";
import { local } from "@flue/runtime/node";
import { sayHello } from "../tools/sayHello.js";
import hello from "../skills/hello/SKILL.md" with { type: "skill" };
import { env } from "../env.js";

export default defineAgent(() => ({
	model: env.OPENROUTER_MODEL,
	instructions:
		"You are a friendly hello-world agent. Greet the user, use the sayHello tool to produce a timestamped greeting, and write the result to output/hello.txt in the sandbox.",
	tools: [sayHello],
	skills: [hello],
	sandbox: local(),
}));
