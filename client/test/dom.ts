// A browser's globals for a test of the page. Not `@vitest-environment jsdom`: with that, vitest 5 doesn't find files outside this folder.
import { builtinEnvironments } from 'vitest/runtime';

await builtinEnvironments.jsdom.setup(globalThis, {});
export const { jsdom } = globalThis as unknown as { jsdom: { reconfigure(o: { url: string }): void } };
