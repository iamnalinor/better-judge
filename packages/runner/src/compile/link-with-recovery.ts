import type { Reply } from "../protocol.ts";

// WebKit 18.4 can trap inside wasm-ld on identical input. Retry only the
// linker in a fresh instance, within the original compilation deadline.
export async function linkWithRecovery(link: () => Promise<Reply>): Promise<Reply> {
  try {
    return await link();
  } catch (error) {
    if (
      !(
        error instanceof WebAssembly.RuntimeError &&
        error.message.startsWith("Out of bounds memory access")
      )
    ) {
      throw error;
    }
    return await link();
  }
}
