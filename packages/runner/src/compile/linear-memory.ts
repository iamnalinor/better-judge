// The judge gives every solution an 8 MiB stack. Linear memory is one capped region, so the stack
// shares it with static data and the heap: keep the judge's size while the limit allows and fall
// back to half of the cap, so that ordinary data still fits next to the stack.
const PAGE = 65_536;
const JUDGE_STACK_PAGES = 128;

export type LinearMemory = {
  /** Page-aligned ceiling of the program's linear memory; zero when the limit is below one page. */
  readonly maximum: number;
  /** Stack reserved inside the ceiling. Never smaller than one page. */
  readonly stackBytes: number;
};

export function linearMemory(memoryBytes: number): LinearMemory {
  const pages = Math.floor(Math.min(memoryBytes, 2 ** 32) / PAGE);
  const stackPages = Math.max(1, Math.min(JUDGE_STACK_PAGES, Math.floor(pages / 2)));
  return { maximum: pages * PAGE, stackBytes: stackPages * PAGE };
}
