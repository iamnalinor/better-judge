/**
Zod checks for `Function()` when it loads, and the page policy reports that as a violation. Import
this module before anything that uses Zod.
*/
Object.assign(globalThis, { __zod_globalConfig: { jitless: true } });
