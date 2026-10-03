// Vitest setup: the blend-miss warning (src/gfx/text.ts) is for development builds; tests that
// do not look for it keep the output clean. A test that spies on console.warn sees it anyway.
const warn = console.warn;
console.warn = (...a: unknown[]) => { if (a[0] !== 'no measured blend for fore') warn(...a); };
