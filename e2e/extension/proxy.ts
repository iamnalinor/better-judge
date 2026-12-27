import { type IncomingHttpHeaders, type IncomingMessage, request, type Server } from "node:http";
import { buffer } from "node:stream/consumers";
import { z } from "zod";

type Exchange = {
  readonly status: number;
  readonly headers: IncomingHttpHeaders;
  readonly body: Buffer;
};

/** Passes a request to the judge and reads the whole answer, so the judge has finished with it. */
export const forward = async (
  judge: string,
  { method, url = "/", headers }: Pick<IncomingMessage, "headers" | "method" | "url">,
  body: Buffer,
): Promise<Exchange> => {
  const { promise, resolve, reject } = Promise.withResolvers<IncomingMessage>();
  const { expect: _expectation, ...rest } = headers;
  const upstream = request(new URL(url, judge), {
    ...(method !== undefined && { method }),
    headers: { ...rest, connection: "close" },
  });
  upstream.on("response", resolve);
  upstream.on("error", reject);
  upstream.end(body);
  const reply = await promise;
  return { status: reply.statusCode ?? 502, headers: reply.headers, body: await buffer(reply) };
};

/** Opens a server on this computer: on the given port or, by default, on any free one. */
export const listen = async (server: Server, port = 0) => {
  const { promise, resolve, reject } = Promise.withResolvers<undefined>();
  server.on("error", reject);
  server.listen(port, "127.0.0.1", () => {
    resolve(undefined);
  });
  await promise;
  const address = z.object({ port: z.number() }).parse(server.address());
  return {
    origin: `http://127.0.0.1:${address.port}`,
    close: () => {
      server.close();
      server.closeAllConnections();
    },
  };
};
