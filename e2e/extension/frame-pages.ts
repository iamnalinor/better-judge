import type { Worker } from "@playwright/test";

import { createServer } from "node:http";
import { buffer } from "node:stream/consumers";

import { forward, listen } from "./proxy";

/** The judge with a policy that forbids its page to load anything. */
export const startStrictJudge = async (judge: string) => {
  const server = createServer((request, response) => {
    const answer = async (): Promise<void> => {
      try {
        const { body, headers, status } = await forward(judge, request, await buffer(request));
        response.writeHead(status, {
          ...headers,
          "content-security-policy": "default-src 'none'; frame-src 'none'; style-src 'none'",
        });
        response.end(body);
      } catch {
        response.destroy();
      }
    };
    void answer();
  });
  return await listen(server);
};

/** A site that shows another address in a frame. */
export const startFramingSite = async (address: string) => {
  const server = createServer((_request, response) => {
    response.setHeader("content-type", "text/html");
    response.end(`<iframe src="${address}"></iframe>`);
  });
  return await listen(server);
};

/** Opens `app.html` in the frame of a page by its dynamic address, which only the extension knows. */
export const showAppInFrame = async (
  background: Worker,
  page: { readonly search: string; readonly url: string },
): Promise<void> => {
  await background.evaluate(async ({ search, url }) => {
    type Extension = {
      readonly chrome: {
        readonly runtime: { readonly getURL: (path: string) => string };
        readonly scripting: {
          readonly executeScript: (injection: {
            args: [string];
            func: (address: string) => void;
            target: { tabId: number };
          }) => Promise<unknown>;
        };
        readonly tabs: {
          readonly query: (
            query: object,
          ) => Promise<{ readonly id: number; readonly url?: string }[]>;
        };
      };
    };
    const { runtime, scripting, tabs } = (globalThis as unknown as Extension).chrome;
    const tab = (await tabs.query({})).find((opened) => opened.url === url);
    if (tab === undefined) {
      throw new Error("The page is not open");
    }
    await scripting.executeScript({
      args: [`${runtime.getURL("app.html")}${search}`],
      func: (address) => {
        document.querySelector("iframe")?.setAttribute("src", address);
      },
      target: { tabId: tab.id },
    });
  }, page);
};
