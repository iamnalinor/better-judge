import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { createReadStream } from "node:fs";
import path from "node:path";
import { type Connect, defineConfig, type ProxyOptions } from "vite";

const ejudgeTarget = process.env["EJUDGE_URL"] ?? "http://127.0.0.1:8081";

const forwardCookieHeader: NonNullable<ProxyOptions["configure"]> = (proxy) => {
  proxy.on("proxyReq", (proxyReq, req) => {
    const forwardedCookie = req.headers["x-bj-forward-cookie"];
    if (typeof forwardedCookie !== "string" || forwardedCookie.length === 0) {
      return;
    }
    proxyReq.setHeader("cookie", forwardedCookie);
    proxyReq.removeHeader("x-bj-forward-cookie");
  });
};

const standProxy = (version: string, port: number): ProxyOptions => {
  const target =
    process.env[`EJ_BASE_${version.replaceAll(".", "_")}`] ?? `http://127.0.0.1:${port}`;
  if (!/^http:\/\/(?:127\.0\.0\.1|localhost):\d+\/?$/u.test(target)) {
    throw new Error("Live eJudge requires a loopback Docker endpoint");
  }
  return {
    target,
    rewrite: (path) => path.slice(`/ejudge/${version}`.length),
    configure: forwardCookieHeader,
  };
};

// Vite normally treats .gz as HTTP compression. The runner checks the hash
// of the stored bytes before decompressing the toolchain itself.
const runnerChunks =
  (root: string): Connect.NextHandleFunction =>
  (req, res, next) => {
    const match = /^\/bj\/runner\/([\w.-]+\.[\da-f]{16}\.gz)$/u.exec(req.url ?? "");
    if (match?.[1] === undefined || !["GET", "HEAD"].includes(req.method ?? "")) {
      next();
      return;
    }
    res.setHeader("Content-Type", "application/octet-stream");
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- The anchored pattern only admits a single hashed filename.
    const file = createReadStream(path.resolve(root, "bj/runner", match[1]));
    file.on("error", next);
    res.on("close", () => file.destroy());
    file.pipe(res);
  };

const ejudgeProxy = {
  "/ejudge/3.10.3/": standProxy("3.10.3", 8080),
  "/ejudge/3.14.0/": standProxy("3.14.0", 8081),
  "/ejudge": {
    target: ejudgeTarget,
    changeOrigin: false,
    rewrite: (path: string): string => path.replace(/^\/ejudge/, ""),
    configure: forwardCookieHeader,
  },
};

export default defineConfig(({ command, mode }) => ({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: "bj-runner-chunks",
      configureServer(server) {
        server.middlewares.use(runnerChunks(server.config.publicDir));
      },
      configurePreviewServer(server) {
        server.middlewares.use(
          runnerChunks(path.resolve(server.config.root, server.config.build.outDir)),
        );
      },
    },
  ],
  // Only expose the seed switch to the client, never the upstream URL.
  define: {
    isBjLiveEnabled:
      process.env["VERCEL"] === undefined && (command === "serve" || mode === "live"),
    isBjLocalSeed: /^http:\/\/(?:127\.0\.0\.1|localhost):808[01]\/?$/u.test(ejudgeTarget),
  },
  optimizeDeps: {
    exclude: ["@better-judge/ui"],
  },
  worker: {
    format: "es",
  },
  server: {
    proxy: ejudgeProxy,
  },
  preview: {
    proxy: ejudgeProxy,
  },
  build: {
    manifest: true,
    outDir: "dist",
    emptyOutDir: true,
  },
}));
