import { MAX_OUTPUT } from "../protocol.ts";

export class OutputLimit extends Error {}
export class OutputBuffer {
  readonly #bytes = new Uint8Array(MAX_OUTPUT);
  #used = 0;
  overflow = false;
  write = (data: Uint8Array): number => {
    const chunk = data.subarray(0, MAX_OUTPUT - this.#used);
    this.#bytes.set(chunk, this.#used);
    this.#used += chunk.length;
    if (chunk.length !== data.length) {
      this.overflow = true;
      throw new OutputLimit("Output limit exceeded");
    }
    return data.length;
  };
  text(): string {
    return new TextDecoder().decode(this.#bytes.subarray(0, this.#used));
  }
}
