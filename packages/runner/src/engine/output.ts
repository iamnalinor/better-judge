import { type Execution, MAX_OUTPUT } from "../protocol.ts";

class OutputLimit extends Error {}
class OutputBuffer {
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

const overflowStream = (stdout: OutputBuffer, stderr: OutputBuffer): Execution["overflow"] => {
  if (stdout.overflow && stderr.overflow) {
    return "both";
  }
  if (stdout.overflow) {
    return "stdout";
  }
  return stderr.overflow ? "stderr" : undefined;
};

export class OutputCapture {
  readonly stdout: OutputBuffer = new OutputBuffer();
  readonly stderr: OutputBuffer = new OutputBuffer();

  finish(status: Execution["status"], timeMs: number): Execution {
    const overflow = overflowStream(this.stdout, this.stderr);
    return {
      kind: "result",
      status: overflow === undefined ? status : "RT",
      overflow,
      stdout: this.stdout.text(),
      stderr: this.stderr.text(),
      timeMs,
    };
  }
}
