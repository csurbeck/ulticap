import { once } from "node:events";
import { createServer, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { gzipSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fetchPage, handleImport, importRecipe, isPublicAddress, withoutTracking } from "../src/index.ts";

const recipe = { "@type": "Recipe", name: "Crème Plum", recipeIngredient: ["2 plums"], recipeInstructions: "Bake." };
const html = `<script type="application/ld+json">${JSON.stringify(recipe)}</script>`;
const pages: Record<string, (res: ServerResponse) => void> = {
  "/plum": (res) => res.setHeader("Content-Type", "text/html; charset=utf-8").end(html),
  "/zipped": (res) => res.setHeader("Content-Encoding", "gzip").end(gzipSync(html)),
  "/latin": (res) => res.setHeader("Content-Type", "text/html; charset=iso-8859-1").end(Buffer.from(html, "latin1")),
  "/moved": (res) => res.writeHead(301, { Location: "/plum?utm_source=x" }).end(),
  "/loop": (res) => res.writeHead(302, { Location: "/loop" }).end(),
  "/file": (res) => res.writeHead(302, { Location: "file:///etc/passwd" }).end(),
  "/blocked": (res) => res.writeHead(403).end(),
  "/pdf": (res) => res.setHeader("Content-Type", "application/pdf").end("x"),
  "/plain": (res) => res.setHeader("Content-Type", "text/html").end("<p>Hello</p>"),
  "/bomb": (res) => res.setHeader("Content-Encoding", "gzip").end(gzipSync(Buffer.alloc(200_000))),
  "/slow": () => {},
};

let site: Server;
let api: Server;
const address = (server: Server) => `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
const local = { allowPrivateAddresses: true, maxBytes: 100_000, timeoutMs: 400 };
const read = (path: string) => importRecipe(address(site) + path, local);

beforeAll(async () => {
  site = createServer((req, res) => {
    const page = pages[req.url!.split("?")[0]!];
    if (page) page(res);
    else res.writeHead(404).end();
  }).listen(0, "127.0.0.1");
  api = createServer((req, res) => void handleImport(req, res, local)).listen(0, "127.0.0.1");
  await Promise.all([once(site, "listening"), once(api, "listening")]);
});
afterAll(() => {
  for (const server of [site, api]) {
    server.closeAllConnections();
    server.close();
  }
});

describe("importing from a link", () => {
  it.each(["/plum", "/zipped", "/latin"])("reads the recipe at %s", async (path) => {
    expect(await read(path)).toMatchObject({ ok: true, content: { title: "Crème Plum" }, source: { url: address(site) + path } });
  });

  it("follows a redirect and records where it ended up, without tracking", async () => {
    expect(await read("/moved")).toMatchObject({ ok: true, source: { url: `${address(site)}/plum` } });
  });

  it.each([
    ["/loop", "unreachable"],
    ["/file", "address"],
    ["/blocked", "refused"],
    ["/nowhere", "missing"],
    ["/pdf", "not-a-page"],
    ["/plain", "no-recipe"],
    ["/bomb", "not-a-page"],
    ["/slow", "unreachable"],
  ])("says why %s can't be imported", async (path, reason) => {
    expect(await read(path)).toEqual({ ok: false, reason });
  });

  it("keeps the parts of an address that matter", () => {
    expect(withoutTracking("https://a.example/r?id=4&utm_medium=mail&fbclid=1")).toBe("https://a.example/r?id=4");
  });
});

describe("staying off private networks", () => {
  it.each([
    "http://127.0.0.1/", "http://2130706433/", "http://0x7f.1/", "http://[::1]/", "http://[::ffff:127.0.0.1]/",
    "http://169.254.169.254/latest", "http://192.168.1.1/", "http://localhost/", "https://example.com:8443/",
    "http://user:pass@example.com/", "ftp://example.com/", "file:///etc/passwd", "nonsense",
  ])("refuses %s", async (url) => {
    await expect(fetchPage(url)).rejects.toMatchObject({ reason: "address" });
  });

  it("knows public addresses from private ones", () => {
    expect(["93.184.216.34", "2606:2800:220:1::1"].map(isPublicAddress)).toEqual([true, true]);
    expect(["10.1.2.3", "172.20.0.1", "fe80::1", "fd00::1", "2002:7f00:1::", "::"].map(isPublicAddress)).toEqual(
      Array(6).fill(false),
    );
  });
});

describe("POST /api/import", () => {
  const send = (init: RequestInit) => fetch(address(api), init);
  const json = { "Content-Type": "application/json" };

  it("answers with the recipe", async () => {
    const res = await send({ method: "POST", headers: json, body: JSON.stringify({ url: `${address(site)}/plum` }) });
    expect(await res.json()).toMatchObject({ ok: true, content: { title: "Crème Plum" } });
  });

  it("turns away anything else", async () => {
    expect((await send({})).status).toBe(405);
    expect((await send({ method: "POST", body: "{}" })).status).toBe(415);
    expect((await send({ method: "POST", headers: json, body: "nope" })).status).toBe(400);
    expect((await send({ method: "POST", headers: json, body: "x".repeat(20_000) })).status).toBe(413);
  });
});
