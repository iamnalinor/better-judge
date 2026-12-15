// Tar reading and writing for assembling the runner sysroot. The sandbox unpacks the result with
// browsercc's reader, which understands plain ustar headers whose names fit in 100 bytes.
const BLOCK = 512;
const NAME_LENGTH = 100;

export type TarEntry = {
  readonly name: string;
  readonly isDirectory: boolean;
  readonly data: Uint8Array;
};

type Header = {
  readonly name: string;
  readonly size: number;
  readonly type: string;
};

const EMPTY = new Uint8Array(0);
const decoder = new TextDecoder();

function field(bytes: Uint8Array): string {
  const end = bytes.indexOf(0);
  return decoder.decode(end === -1 ? bytes : bytes.subarray(0, end));
}

function octal(bytes: Uint8Array): number {
  const digits = field(bytes).trim();
  if (!/^[0-7]+$/u.test(digits)) {
    throw new Error("Unsupported tar header: numeric fields must be octal");
  }
  return Number.parseInt(digits, 8);
}

// The ustar prefix joins the name when a path does not fit in the name field.
function ustarName(header: Uint8Array): string {
  const name = field(header.subarray(0, NAME_LENGTH));
  const prefix =
    field(header.subarray(257, 263)) === "ustar" ? field(header.subarray(345, 500)) : "";
  return prefix === "" ? name : `${prefix}/${name}`;
}

function parseHeader(header: Uint8Array, announced: string): Header {
  return {
    name: announced === "" ? ustarName(header) : announced,
    size: octal(header.subarray(124, 136)),
    type: String.fromCodePoint(header[156] ?? 0),
  };
}

// A PAX extended header carries "<length> path=<name>" records that apply to the next entry.
function paxPath(data: Uint8Array): string {
  for (const record of decoder.decode(data).split("\n")) {
    const match = /^\d+ path=(.*)$/u.exec(record);
    if (match?.[1] !== undefined) {
      return match[1];
    }
  }
  return "";
}

// GNU long names and PAX records announce the name of the entry that follows them.
function announcedName(type: string, data: Uint8Array): string {
  if (type === "L") {
    return decoder.decode(data).replaceAll("\0", "");
  }
  return type === "x" ? paxPath(data) : "";
}

function entries(name: string, type: string, data: Uint8Array): TarEntry[] {
  if (type === "5") {
    return [
      { name: name.at(-1) === "/" ? name.slice(0, -1) : name, isDirectory: true, data: EMPTY },
    ];
  }
  if (type === "0" || type === "\0") {
    return [{ name, isDirectory: false, data }];
  }
  // Links, devices and the records that announce a name are not part of a sysroot.
  return [];
}

function* walk(bytes: Uint8Array): Generator<TarEntry> {
  let announced = "";
  let offset = 0;
  while (offset + BLOCK <= bytes.length) {
    const header = bytes.subarray(offset, offset + BLOCK);
    if (header.every((byte) => byte === 0)) {
      return;
    }
    const parsed = parseHeader(header, announced);
    const content = bytes.subarray(offset + BLOCK, offset + BLOCK + parsed.size);
    announced = announcedName(parsed.type, content);
    offset += BLOCK + Math.ceil(parsed.size / BLOCK) * BLOCK;
    yield* entries(parsed.name, parsed.type, content);
  }
}

export function readTar(bytes: Uint8Array): TarEntry[] {
  return [...walk(bytes)];
}

function fixedFields(block: Buffer, isDirectory: boolean): void {
  block.write(isDirectory ? "0000755\0" : "0000644\0", 100);
  block.write("0000000\0", 108);
  block.write("0000000\0", 116);
  block.write("00000000000\0", 136);
  block.write(" ".repeat(8), 148);
  block.write(isDirectory ? "5" : "0", 156);
  block.write("ustar\0", 257);
  block.write("00", 263);
}

// Fixed owner and timestamps keep the archive byte-for-byte reproducible.
function headerBlock(entry: TarEntry): Buffer {
  // The sandbox reader only skips directories that keep their trailing slash.
  const name = Buffer.from(entry.isDirectory ? `${entry.name}/` : entry.name);
  if (name.length > NAME_LENGTH) {
    throw new Error(`Tar entry name is longer than ${String(NAME_LENGTH)} bytes: ${entry.name}`);
  }
  const block = Buffer.alloc(BLOCK);
  name.copy(block);
  fixedFields(block, entry.isDirectory);
  block.write(`${entry.data.length.toString(8).padStart(11, "0")}\0`, 124);
  const checksum = block.reduce((total, byte) => total + byte, 0);
  block.write(`${checksum.toString(8).padStart(6, "0")}\0 `, 148);
  return block;
}

function padding(length: number): Buffer {
  const remainder = length % BLOCK;
  return Buffer.alloc(remainder === 0 ? 0 : BLOCK - remainder);
}

export function writeTar(entries: readonly TarEntry[]): Buffer {
  const name = (entry: TarEntry): Buffer => Buffer.from(entry.name);
  const sorted = entries.toSorted((left, right) => Buffer.compare(name(left), name(right)));
  const parts = sorted.flatMap((entry) => [
    headerBlock(entry),
    Buffer.from(entry.data),
    padding(entry.data.length),
  ]);
  return Buffer.concat([...parts, Buffer.alloc(2 * BLOCK)]);
}

function* ancestors(name: string): Generator<string> {
  for (let cut = name.indexOf("/"); cut !== -1; cut = name.indexOf("/", cut + 1)) {
    yield name.slice(0, cut);
  }
}

const CXX_HEADERS = "include/c++";
const CXX_LIBRARIES = new Set([
  "lib/wasm32-wasi/libc++.a",
  "lib/wasm32-wasi/libc++abi.a",
  "lib/wasm32-wasi/libc++experimental.a",
  "lib/wasm32-wasi/libc++.modules.json",
]);

// The runner sysroot is browsercc's with the C++ part replaced: the headers under `include/c++`
// and the libc++ libraries give way to the entries of the overlay.
export function mergeSysroot(base: readonly TarEntry[], overlay: readonly TarEntry[]): TarEntry[] {
  const merged = new Map<string, TarEntry>();
  for (const entry of base) {
    if (!entry.name.startsWith(CXX_HEADERS) && !CXX_LIBRARIES.has(entry.name)) {
      merged.set(entry.name, entry);
    }
  }
  for (const entry of overlay) {
    merged.set(entry.name, entry);
    for (const directory of ancestors(entry.name)) {
      merged.set(directory, { name: directory, isDirectory: true, data: EMPTY });
    }
  }
  return [...merged.values()];
}
