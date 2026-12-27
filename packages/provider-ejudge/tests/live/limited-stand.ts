import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);
const DOCKER_TIMEOUT_MS = 15_000;
const READY_TIMEOUT_MS = 45_000;
const POLL_INTERVAL_MS = 500;

const docker = async (...args: readonly string[]): Promise<string> => {
  const { stdout } = await run("docker", args, { timeout: DOCKER_TIMEOUT_MS });
  return stdout.trim();
};

const ATTEMPTS = 1;
const QUOTA = 2;
const DEADLINE_IN = 30;
const FINISH_IN = 45;
// Runs after healthcheck passes and before anyone opens contest 1, so eJudge reads the limits on first load.
const PATCH = `
import re, time
path = "/home/judges/000001/conf/serve.cfg"
now = int(time.time())
stamp = lambda t: time.strftime("%Y/%m/%d %H:%M:%S", time.localtime(t))
text = open(path).read()
text = text.replace("contest_time = 0", f'contest_time = 0\\ncontest_finish_time = "{stamp(now + ${FINISH_IN})}"\\nmax_run_num = ${QUOTA}', 1)
text = re.sub(r"^id = 1\\n(?=short_name = \\"A\\")", "id = 1\\nmax_user_run_count = ${ATTEMPTS}\\n", text, flags=re.M)
text = re.sub(r"^id = 2\\n(?=short_name = \\"B\\")", f'id = 2\\ndeadline = "{stamp(now + ${DEADLINE_IN})}"\\n', text, flags=re.M)
open(path, "w").write(text)
print(now)
`;

async function waitHealthy(id: string): Promise<void> {
  const deadline = Date.now() + READY_TIMEOUT_MS;
  for (;;) {
    const state = await docker(
      "inspect",
      "--format",
      "{{.State.Running}} {{.State.Health.Status}}",
      id,
    );
    if (state === "true healthy") {
      return;
    }
    if (state !== "true starting") {
      throw new Error(`Limited stand did not become healthy (${state})`);
    }
    if (Date.now() >= deadline) {
      throw new Error(`Limited stand readiness timed out (${state})`);
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }
}

/**
Starts a disposable container of a stand image and limits its first contest: one attempt on problem A,
a deadline on problem B, two runs per participant and an end of the contest soon after the deadline.
*/
export async function limitedStand(image: string): Promise<{
  readonly base: string;
  /** Unix milliseconds. */
  readonly deadline: number;
  readonly finish: number;
  readonly remove: () => Promise<void>;
}> {
  const id = await docker("run", "-d", "--memory=1g", "--publish", "127.0.0.1::80", image);
  const remove = async () => {
    await docker("rm", "-f", id);
  };
  try {
    await waitHealthy(id);
    const now = Number(await docker("exec", id, "python3", "-c", PATCH)) * 1000;
    const base = `http://${await docker("port", id, "80/tcp")}`;
    return {
      base,
      deadline: now + DEADLINE_IN * 1000,
      finish: now + FINISH_IN * 1000,
      remove,
    };
  } catch (error) {
    try {
      await remove();
    } catch {
      // Preserve the original readiness or setup failure if cleanup also fails.
    }
    throw error;
  }
}
