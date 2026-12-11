import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type ProxyOptions } from "vite";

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

const ejudgeProxy = {
  "/ejudge": {
    target: ejudgeTarget,
    changeOrigin: false,
    rewrite: (path: string): string => path.replace(/^\/ejudge/, ""),
    configure: forwardCookieHeader,
  },
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Only expose the seed switch to the client, never the upstream URL.
  define: {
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
});
