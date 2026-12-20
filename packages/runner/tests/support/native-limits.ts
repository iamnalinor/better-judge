import assert from "node:assert/strict";

import type { LocalTest, LocalTestResult } from "@better-judge/contract";

import { executed } from "./verdict.ts";

const KIB = 1024;
const MIB = 1024 * KIB;
const sample: LocalTest[] = [{ id: "sum", input: "17 25", expected: "42" }];
const sum: Record<"c" | "cpp", string> = {
  c: '#include <stdio.h>\nint main(void){int a,b;if(scanf("%d %d",&a,&b)!=2)return 1;printf("%d\\n",a+b);return 0;}',
  cpp: '#include <iostream>\nint main(){int a,b;std::cin>>a>>b;std::cout<<a+b<<"\\n";return 0;}',
};
// Both indices come from stdin, so the array cannot be folded into registers.
const localInts = (bytes: number): { source: string; tests: LocalTest[] } => {
  const count = bytes / 4;
  return {
    source: `#include <stdio.h>\nint main(void){int i=0,j=0;if(scanf("%d %d",&i,&j)!=2)return 9;volatile int a[${count}];a[i]=i+37;a[j]=j+37;printf("%d %d\\n",a[i],a[j]);return 0;}`,
    tests: [{ id: "array", input: `0 ${count - 1}`, expected: `37 ${count + 36}` }],
  };
};
const staticBytes = (count: number): string =>
  `#include <stdio.h>\nstatic volatile char data[${count}];\nint main(void){printf("42\\n");return data[0];}`;

type Run = Window["judge"]["run"];
type Job = Parameters<Run>[0];

async function verdict(run: Run, job: Job): Promise<LocalTestResult> {
  const [test] = await executed(run, job);
  assert.ok(test !== undefined);
  return test;
}

export async function checkNativeBatch(run: Run): Promise<void> {
  // Exercise repeated Wasm instantiation in the same worker. WebKit could report
  // a timeout partway through a batch even for an empty program.
  const tests = Array.from({ length: 128 }, (_, i) => ({ id: String(i), input: "", expected: "" }));
  const batch = await executed(run, { family: "c", source: "int main(void){return 0;}", tests });
  assert.equal(batch.length, tests.length);
  for (const test of batch) {
    assert.equal(test.verdict, "OK", JSON.stringify(test));
  }
}

export async function checkNativeLimits(run: Run): Promise<void> {
  // Only the infinite loop needs a short deadline. Give memory and output probes the normal budget.
  const check = async (source: string, expected: LocalTestResult["verdict"]) => {
    const test = await verdict(run, {
      family: "c",
      source,
      tests: [{ id: "case", input: "", expected: "" }],
      limits: { timeMs: expected === "TL" ? 250 : 2000, memoryBytes: 8 * MIB },
    });
    assert.equal(test.verdict, expected, JSON.stringify(test).slice(0, 200));
    return test;
  };
  await check("int main(){for(;;){}}", "TL");
  await check(
    "#ifndef __OPTIMIZE__\n#error Missing optimization\n#endif\nint main(){return 0;}",
    "OK",
  );
  await check(
    "#include <stdlib.h>\nint main(){void *volatile block;do{block=malloc(65536);}while(block); }",
    "ML",
  );
  await check("int main(){return 3;}", "RT");
  await check("static volatile char data[9000000];int main(){return data[0];}", "ML");
  const output = await check('#include <stdio.h>\nint main(){for(;;)puts("123456789");}', "RT");
  assert.equal(output.stdout.length, 65_536);
}

export async function checkStackLimits(run: Run): Promise<void> {
  // 1 MiB of locals needs the judge-sized stack; 12 MiB overflows it, as on the server.
  assert.equal((await verdict(run, { family: "c", ...localInts(MIB) })).verdict, "OK");
  assert.equal((await verdict(run, { family: "c", ...localInts(12 * MIB) })).verdict, "RT");

  // Two pages leave the minimum stack and the startup data: the smallest limit an ordinary program survives.
  const smallest = { timeMs: 2000, memoryBytes: 128 * KIB };
  for (const family of ["c", "cpp"] as const) {
    assert.equal(
      (await verdict(run, { family, source: sum[family], tests: sample, limits: smallest }))
        .verdict,
      "OK",
      `${family} at the smallest supported limit`,
    );
  }

  // A 256 KiB limit leaves a 128 KiB stack: 78 KiB of locals fit, 234 KiB overflow it.
  const reduced = { timeMs: 2000, memoryBytes: 256 * KIB };
  assert.equal(
    (await verdict(run, { family: "c", ...localInts(78 * KIB), limits: reduced })).verdict,
    "OK",
  );
  assert.equal(
    (await verdict(run, { family: "c", ...localInts(234 * KIB), limits: reduced })).verdict,
    "RT",
  );

  // Memory that cannot hold the program is a verdict, never a compile error.
  for (const memoryBytes of [1000, 64 * KIB]) {
    assert.equal(
      (
        await verdict(run, {
          family: "c",
          source: sum.c,
          tests: sample,
          limits: { timeMs: 2000, memoryBytes },
        })
      ).verdict,
      "ML",
      `limit of ${String(memoryBytes)} bytes`,
    );
  }
  assert.equal(
    (
      await verdict(run, {
        family: "c",
        source: staticBytes(900_000),
        tests: sample,
        limits: { timeMs: 2000, memoryBytes: MIB },
      })
    ).verdict,
    "ML",
  );
  process.stdout.write(
    "C, C++: judge-sized stack, 128 KiB limit, reduced stack and ML for limits under two pages passed\n",
  );
}
