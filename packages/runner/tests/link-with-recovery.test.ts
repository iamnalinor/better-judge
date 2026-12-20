import { expect, it, vi } from "vitest";

import type { Reply } from "../src/protocol.ts";

import { linkWithRecovery } from "../src/compile/link-with-recovery.ts";

const trap = new WebAssembly.RuntimeError("Out of bounds memory access (evaluating 'u(m,t)')");

it("retries a WebKit linker trap once and returns the fresh instance's result", async () => {
  const result = { kind: "compiled", program: new ArrayBuffer(8) } as const;
  const link = vi.fn<() => Promise<Reply>>().mockRejectedValueOnce(trap).mockResolvedValue(result);
  await expect(linkWithRecovery(link)).resolves.toBe(result);
  expect(link).toHaveBeenCalledTimes(2);
});

it.each([
  [trap, 2],
  [new WebAssembly.RuntimeError("unreachable"), 1],
  [new Error(trap.message), 1],
] as const)("propagates %s after %i attempt(s)", async (failure, attempts) => {
  const link = vi.fn<() => Promise<Reply>>().mockRejectedValue(failure);
  await expect(linkWithRecovery(link)).rejects.toBe(failure);
  expect(link).toHaveBeenCalledTimes(attempts);
});
