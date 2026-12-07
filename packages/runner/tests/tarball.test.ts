import { describe, expect, it } from "vitest";

import { mergeSysroot, readTar, type TarEntry, writeTar } from "../bin/tarball.ts";

const BLOCK = 512;
const file = (name: string, text: string): TarEntry => ({
  name,
  isDirectory: false,
  data: Buffer.from(text),
});
const directory = (name: string): TarEntry => ({
  name,
  isDirectory: true,
  data: new Uint8Array(0),
});

// A raw entry, for formats the writer does not produce.
type Raw = { name: string; type: string; data: Buffer; prefix?: string };
function raw({ name, type, data, prefix = "" }: Raw): Buffer {
  const header = Buffer.alloc(BLOCK);
  header.write(name, 0);
  header.write(data.length.toString(8).padStart(11, "0"), 124);
  header.write(" ".repeat(8), 148);
  header.write(type, 156);
  header.write("ustar", 257);
  header.write("00", 263);
  header.write(prefix, 345);
  const checksum = header.reduce((total, byte) => total + byte, 0);
  header.write(`${checksum.toString(8).padStart(6, "0")}\0 `, 148);
  const padding = Buffer.alloc((BLOCK - (data.length % BLOCK)) % BLOCK);
  return Buffer.concat([header, data, padding]);
}
const byName = (left: TarEntry, right: TarEntry): number => left.name.localeCompare(right.name);
const END = Buffer.alloc(2 * BLOCK);
const long = `include/c++/v1/${"x".repeat(120)}`;
const paxRecord = (): string => {
  let length = 0;
  for (;;) {
    const record = `${String(length)} path=${long}\n`;
    const size = Buffer.byteLength(record);
    if (size === length) {
      return record;
    }
    length = size;
  }
};

describe("tarball", () => {
  it("reads what it writes, in a fixed order and byte for byte", () => {
    const entries = [
      file("lib/wasm32-wasi/libc++.a", "new"),
      directory("include"),
      file("include/c++/v1/iostream", "x"),
      file("empty", ""),
    ];
    const bytes = writeTar(entries);
    const again = writeTar(entries.toReversed());
    expect(again.equals(bytes)).toBe(true);
    // Directories keep their trailing slash, which alone tells the sandbox reader to skip them.
    expect(bytes.subarray(BLOCK, BLOCK + 8).toString()).toBe("include/");
    expect(readTar(bytes)).toEqual([
      file("empty", ""),
      directory("include"),
      file("include/c++/v1/iostream", "x"),
      file("lib/wasm32-wasi/libc++.a", "new"),
    ]);
  });
  it("reads ustar prefixes, GNU long names and PAX paths", () => {
    const pax = paxRecord();
    const bytes = Buffer.concat([
      raw({ name: "c++/v1/iostream", type: "0", data: Buffer.from("ustar"), prefix: "include" }),
      raw({ name: "././@LongLink", type: "L", data: Buffer.from(`${long}\0`) }),
      raw({ name: "short", type: "0", data: Buffer.from("gnu") }),
      raw({ name: "././@PaxHeader", type: "x", data: Buffer.from(pax) }),
      raw({ name: "short", type: "0", data: Buffer.from("pax") }),
      raw({ name: "include/", type: "5", data: Buffer.alloc(0) }),
      END,
    ]);
    expect(readTar(bytes)).toEqual([
      file("include/c++/v1/iostream", "ustar"),
      file(long, "gnu"),
      file(long, "pax"),
      directory("include"),
    ]);
  });
  it("rejects a name that the sandbox reader cannot unpack", () => {
    expect(() => writeTar([file("a".repeat(101), "")])).toThrow(
      "Tar entry name is longer than 100 bytes",
    );
  });
  it("replaces the C++ part of browsercc's sysroot and keeps the rest", () => {
    const merged = mergeSysroot(
      [
        directory("include"),
        directory("include/c++"),
        file("include/c++/v1/old", "old"),
        file("include/bits/stdc++.h", "shim"),
        file("lib/wasm32-wasi/libc++.a", "old"),
        file("lib/wasm32-wasi/libc.a", "libc"),
      ],
      [
        file("include/c++/v1/new", "new"),
        file("lib/wasm32-wasi/libc++.a", "runtime"),
        file("lib/wasm32-wasi/libunwind.a", "unwind"),
      ],
    );
    expect(merged.filter((entry) => entry.isDirectory).map((entry) => entry.name)).toEqual([
      "include",
      "include/c++",
      "include/c++/v1",
      "lib",
      "lib/wasm32-wasi",
    ]);
    expect(merged.filter((entry) => !entry.isDirectory).toSorted(byName)).toEqual(
      [
        file("include/c++/v1/new", "new"),
        file("include/bits/stdc++.h", "shim"),
        file("lib/wasm32-wasi/libc++.a", "runtime"),
        file("lib/wasm32-wasi/libc.a", "libc"),
        file("lib/wasm32-wasi/libunwind.a", "unwind"),
      ].toSorted(byName),
    );
  });
});
