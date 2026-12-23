import { once } from "node:events";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { Readable } from "node:stream";
import { text } from "node:stream/consumers";
import { describe, expect, it, vi } from "vitest";

const requireHere = createRequire(import.meta.url);
const forClient = (name: string) => createRequire(requireHere.resolve(name));
const uuidV4 = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/;

// Exercise the exact consumers of the narrow overrides, including their
// CommonJS entry points. No credentials, cloud requests or filesystem deletes.
describe("Google client dependency compatibility", () => {
  it("keeps Firestore request IDs and Tasks and Secret Manager clients loadable", () => {
    const firestore = forClient("@google-cloud/firestore");
    const { makeUUID } = firestore("google-gax/build/src/util.js");
    expect(makeUUID()).toMatch(uuidV4);
    expect(requireHere("@google-cloud/tasks").CloudTasksClient).toBeTypeOf("function");
    expect(requireHere("@google-cloud/secret-manager").SecretManagerServiceClient).toBeTypeOf("function");
    for (const sdk of ["@google-cloud/tasks", "@google-cloud/secret-manager"]) {
      const gax = createRequire(forClient(sdk).resolve("google-gax"));
      expect(gax("rimraf").rimraf).toBeTypeOf("function");
    }
  });

  it("builds distinct multipart boundaries for both Storage transports on loopback", async () => {
    const storage = forClient("@google-cloud/storage");
    const { request } = storage("gaxios");
    const { teenyRequest } = storage("teeny-request");
    const captures: { contentType?: string; body: string }[] = [];
    const server = createServer(async (req, res) => {
      captures.push({ contentType: req.headers["content-type"], body: await text(req) });
      res.writeHead(200, { "Content-Type": "application/json" }).end("{}");
    });
    try {
      vi.stubEnv("NO_PROXY", "127.0.0.1");
      vi.stubEnv("no_proxy", "127.0.0.1");
      server.listen(0, "127.0.0.1");
      await once(server, "listening");
      const address = server.address();
      if (!address || typeof address === "string") throw Error("Loopback unavailable");
      const url = "http://127.0.0.1:" + address.port;
      const headers = { "Content-Type": "text/plain" };
      await request({ method: "POST", url, multipart: [{ headers, content: "fixture" }] });
      await new Promise<void>((resolve, reject) => {
        const multipart = [
          { ...headers, body: "metadata" },
          { ...headers, body: Readable.from(["fixture"]) },
        ];
        teenyRequest({ method: "POST", uri: url, headers: {}, multipart },
          (err: Error | null) => err ? reject(err) : resolve());
      });

      expect(captures).toHaveLength(2);
      expect(captures[0].contentType).not.toBe(captures[1].contentType);
      for (const { contentType, body } of captures) {
        const boundary = contentType?.split("boundary=")[1];
        expect(boundary).toMatch(uuidV4);
        expect(body.startsWith("--" + boundary + "\r\n")).toBe(true);
        expect(body).toContain("fixture\r\n--" + boundary + "--");
      }
    } finally {
      server.close();
      server.closeAllConnections();
      vi.unstubAllEnvs();
    }
  });
});
