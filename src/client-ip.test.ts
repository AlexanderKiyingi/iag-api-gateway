import assert from "node:assert/strict";
import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import httpProxy from "@fastify/http-proxy";
import Fastify, { type FastifyInstance } from "fastify";
import {
  CLIENT_IP_HEADER,
  FORWARD_KEY_HEADER,
  createClientIpResolver,
  parseForwardKeys,
  upstreamHeaders,
} from "./client-ip.js";

const KEY = "k".repeat(40);
const OTHER_KEY = "o".repeat(40);

describe("parseForwardKeys", () => {
  it("accepts none, one or several long keys", () => {
    assert.equal(parseForwardKeys(undefined).length, 0);
    assert.equal(parseForwardKeys(" ").length, 0);
    assert.equal(parseForwardKeys(`${KEY}, ${OTHER_KEY}`).length, 2);
  });

  it("refuses a short key at boot rather than accept a guessable one", () => {
    assert.throws(() => parseForwardKeys("short-key"), /at least 32/);
  });
});

describe("createClientIpResolver", () => {
  const req = (headers: IncomingHttpHeaders, ip = "198.51.100.9") => ({ ip, headers });

  it("uses the edge-derived address when no keys are configured", () => {
    const clientIp = createClientIpResolver([]);
    assert.equal(
      clientIp(req({ [FORWARD_KEY_HEADER]: KEY, [CLIENT_IP_HEADER]: "203.0.113.5" })),
      "198.51.100.9",
    );
  });

  it("believes a frontend that holds a key", () => {
    const clientIp = createClientIpResolver(parseForwardKeys(`${OTHER_KEY},${KEY}`));
    assert.equal(
      clientIp(req({ [FORWARD_KEY_HEADER]: KEY, [CLIENT_IP_HEADER]: "203.0.113.5" })),
      "203.0.113.5",
    );
    assert.equal(
      clientIp(req({ [FORWARD_KEY_HEADER]: KEY, [CLIENT_IP_HEADER]: "2001:db8::7" })),
      "2001:db8::7",
    );
  });

  it("ignores the claim without the right key, or when it is not an address", () => {
    const clientIp = createClientIpResolver(parseForwardKeys(KEY));
    for (const headers of [
      { [CLIENT_IP_HEADER]: "203.0.113.5" },
      { [FORWARD_KEY_HEADER]: OTHER_KEY, [CLIENT_IP_HEADER]: "203.0.113.5" },
      { [FORWARD_KEY_HEADER]: KEY.slice(1), [CLIENT_IP_HEADER]: "203.0.113.5" },
      { [FORWARD_KEY_HEADER]: KEY, [CLIENT_IP_HEADER]: "203.0.113.5, 10.0.0.1" },
      { [FORWARD_KEY_HEADER]: KEY, [CLIENT_IP_HEADER]: "not-an-ip" },
      { [FORWARD_KEY_HEADER]: KEY },
    ]) {
      assert.equal(clientIp(req(headers)), "198.51.100.9", JSON.stringify(headers));
    }
  });
});

describe("upstreamHeaders", () => {
  it("states the client once and never passes the forwarding pair on", () => {
    const out = upstreamHeaders(
      {
        "x-forwarded-for": "1.2.3.4, 198.51.100.9",
        "x-real-ip": "1.2.3.4",
        forwarded: "for=1.2.3.4",
        [FORWARD_KEY_HEADER]: KEY,
        [CLIENT_IP_HEADER]: "203.0.113.5",
        authorization: "Bearer t",
      },
      "203.0.113.5",
    );
    assert.equal(out["x-forwarded-for"], "203.0.113.5");
    assert.equal(out["x-real-ip"], "203.0.113.5");
    assert.equal(out.forwarded, undefined);
    assert.equal(out[FORWARD_KEY_HEADER], undefined);
    assert.equal(out[CLIENT_IP_HEADER], undefined);
    assert.equal(out.authorization, "Bearer t");
  });
});

describe("through the proxy", () => {
  let upstream: Server;
  let app: FastifyInstance;
  let seen: IncomingHttpHeaders[] = [];

  before(async () => {
    upstream = createServer((req, res) => {
      seen.push(req.headers);
      res.setHeader("content-type", "application/json");
      res.end("{}");
    });
    await new Promise<void>((r) => upstream.listen(0, "127.0.0.1", r));
    const port = (upstream.address() as AddressInfo).port;

    // One trusted edge hop, as in production.
    app = Fastify({ trustProxy: 1 });
    const clientIp = createClientIpResolver(parseForwardKeys(KEY));
    await app.register(httpProxy, {
      upstream: `http://127.0.0.1:${port}`,
      prefix: "/api/v1/authentication",
      rewritePrefix: "",
      replyOptions: {
        rewriteRequestHeaders: (request, headers) => upstreamHeaders(headers, clientIp(request)),
      },
    });
    await app.ready();
  });

  after(async () => {
    await app.close();
    await new Promise<void>((r) => upstream.close(() => r()));
  });

  async function send(headers: Record<string, string>) {
    seen = [];
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/authentication/oauth/token",
      headers: { "content-type": "application/json", ...headers },
      payload: "{}",
      // inject's socket peer; the edge appends it in production.
      remoteAddress: "10.0.0.2",
    });
    assert.equal(res.statusCode, 200);
    return seen[0];
  }

  it("a caller cannot pick the address the service sees", async () => {
    // Edge appended the real caller (198.51.100.9) after a forged entry.
    const h = await send({ "x-forwarded-for": "1.2.3.4, 198.51.100.9" });
    assert.equal(h["x-forwarded-for"], "198.51.100.9");
    assert.equal(h["x-real-ip"], "198.51.100.9");
  });

  it("a keyed frontend's browser address reaches the service; the key does not", async () => {
    const h = await send({
      "x-forwarded-for": "198.51.100.9",
      [FORWARD_KEY_HEADER]: KEY,
      [CLIENT_IP_HEADER]: "203.0.113.5",
    });
    assert.equal(h["x-forwarded-for"], "203.0.113.5");
    assert.equal(h[FORWARD_KEY_HEADER], undefined);
    assert.equal(h[CLIENT_IP_HEADER], undefined);
  });

  it("an unkeyed claim is dropped, not forwarded", async () => {
    const h = await send({ "x-forwarded-for": "198.51.100.9", [CLIENT_IP_HEADER]: "203.0.113.5" });
    assert.equal(h["x-forwarded-for"], "198.51.100.9");
    assert.equal(h[CLIENT_IP_HEADER], undefined);
  });
});
