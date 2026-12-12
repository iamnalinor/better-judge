import assert from "node:assert/strict";

import { executed } from "./verdict.ts";

type Run = Window["judge"]["run"];
const legacy = { family: "cpp", kind: "g++", version: "4.4.3" } as const;
const modern = { family: "cpp", kind: "g++", version: "11.4.0" } as const;
const unwind = `#include <iostream>
#include <stdexcept>
struct Probe {
  const char* name;
  Probe(const char* n) : name(n) { std::cout << "enter " << name << "\\n"; }
  ~Probe() { std::cout << "leave " << name << "\\n"; }
};
void level(int depth) {
  Probe inner("inner");
  if (depth == 0) throw std::runtime_error("deep");
  level(depth - 1);
}
int main() {
  Probe outer("outer");
  try {
    level(2);
  } catch (const std::runtime_error& error) {
    std::cout << "caught " << error.what() << "\\n";
  }
  return 0;
}`;
const unwindOutput =
  "enter outer\nenter inner\nenter inner\nenter inner\nleave inner\nleave inner\nleave inner\ncaught deep\nleave outer";
const uncaught = '#include <stdexcept>\nint main() { throw std::runtime_error("escape"); }';
const stoi = `#include <iostream>
#include <string>
int main() {
  std::string text;
  std::cin >> text;
  try {
    std::cout << std::stoi(text) << "\\n";
  } catch (const std::invalid_argument&) {
    std::cout << "invalid\\n";
  } catch (const std::out_of_range&) {
    std::cout << "range\\n";
  }
  return 0;
}`;
// The comparator throws while the standard algorithm is running.
const throughAlgorithm = `#include <algorithm>
#include <iostream>
#include <stdexcept>
#include <vector>
int main() {
  std::vector<int> values{3, 1, 2};
  try {
    std::sort(values.begin(), values.end(), [](int left, int right) {
      if (left == 1) throw std::logic_error("comparator");
      return left < right;
    });
  } catch (const std::logic_error& error) {
    std::cout << "caught " << error.what() << "\\n";
  }
  return 0;
}`;
const exhausted = `#include <iostream>
#include <vector>
int main() {
  try {
    std::vector<char> bytes;
    for (;;) {
      bytes.resize(bytes.size() * 2 + 1000);
      bytes[bytes.size() - 1] = 1;
    }
  } catch (const std::bad_alloc&) {
    std::cout << "caught\\n";
  }
  return 0;
}`;

// The library catches this failure itself for `new(std::nothrow)`; the limit still wins.
const nothrow = `#include <new>
#include <vector>
int main() {
  std::vector<char*> blocks;
  for (;;) {
    char* block = new (std::nothrow) char[65536];
    if (block == nullptr) break;
    block[0] = 1;
    blocks.push_back(block);
  }
  return 0;
}`;
// C++ runs with exceptions: throw, unwind through destructors and catch in both profiles. An
// uncaught exception is `RT`; a failed allocation is still `ML` before the program can catch it.
export async function checkCppExceptions(run: Run): Promise<void> {
  for (const profile of [legacy, modern]) {
    const [caught] = await executed(run, {
      ...profile,
      source: unwind,
      tests: [{ id: "unwind", input: "", expected: unwindOutput }],
    });
    assert.equal(caught?.verdict, "OK", JSON.stringify(caught));
    const [escaped] = await executed(run, {
      ...profile,
      source: uncaught,
      tests: [{ id: "escape", input: "", expected: "" }],
    });
    assert.equal(escaped?.verdict, "RT", JSON.stringify(escaped));
  }
  const conversions = await executed(run, {
    ...modern,
    source: stoi,
    tests: [
      { id: "number", input: "42", expected: "42" },
      { id: "text", input: "x", expected: "invalid" },
      { id: "huge", input: "99999999999999999999", expected: "range" },
    ],
  });
  assert.deepEqual(
    conversions.map((test) => test.verdict),
    ["OK", "OK", "OK"],
    JSON.stringify(conversions),
  );
  const [sorted] = await executed(run, {
    ...modern,
    source: throughAlgorithm,
    tests: [{ id: "algorithm", input: "", expected: "caught comparator" }],
  });
  assert.equal(sorted?.verdict, "OK", JSON.stringify(sorted));
  for (const source of [exhausted, nothrow]) {
    const [memory] = await executed(run, {
      ...modern,
      source,
      tests: [{ id: "memory", input: "", expected: "caught" }],
      limits: { timeMs: 2000, memoryBytes: 16 * 1024 * 1024 },
    });
    assert.equal(memory?.verdict, "ML", JSON.stringify(memory));
  }
  process.stdout.write(
    "C++: throw, unwind and catch in both profiles, RT for uncaught, ML for exhausted memory passed\n",
  );
}
