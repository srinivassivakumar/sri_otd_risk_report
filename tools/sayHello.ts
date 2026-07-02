import { defineTool } from '@flue/runtime';
import * as v from 'valibot';

export const sayHello = defineTool({
  name: 'sayHello',
  description: 'Returns a greeting with the current timestamp.',
  input: v.object({
    name: v.optional(v.string()),
  }),
  output: v.object({
    greeting: v.string(),
    timestamp: v.string(),
  }),
  run({ input }) {
    const name = input.name ?? 'World';
    return {
      greeting: `Hello, ${name}!`,
      timestamp: new Date().toISOString(),
    };
  },
});
