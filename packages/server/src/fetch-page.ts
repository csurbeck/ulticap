import { lookup as dnsLookup } from "node:dns";
import http from "node:http";
import https from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { pipeline, type Readable } from "node:stream";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import type { ImportFailure } from "@ulticap/core";

/** Why a page couldn't be read. */
export class FetchPageError extends Error {
  readonly reason: Exclude<ImportFailure, "no-recipe">;
  constructor(reason: FetchPageError["reason"]) {
    super(reason);
    this.name = "FetchPageError";
    this.reason = reason;
  }
}

export interface FetchPageOptions {
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  /** Only for tests, which serve their pages from this machine. */
  allowPrivateAddresses?: boolean;
}

// This fetches any address someone types, so it must not become a way to reach this machine or
// the network it's on. Anything that isn't an ordinary public address is refused.
const ipv4 = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15],
  ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) ipv4.addSubnet(net, prefix, "ipv4");
const publicIpv6 = new BlockList();
publicIpv6.addSubnet("2000::", 3, "ipv6");
const specialIpv6 = new BlockList();
// Teredo and 6to4 can carry a private IPv4 address; the others are for documentation.
for (const [net, prefix] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]] as const) {
  specialIpv6.addSubnet(net, prefix, "ipv6");
}

export function isPublicAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) return !ipv4.check(address, "ipv4");
  return version === 6 && publicIpv6.check(address, "ipv6") && !specialIpv6.check(address, "ipv6");
}

/** Checks the very address that's connected to, so a name can't change between check and use. */
const publicLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, "", 0);
    const [first] = addresses;
    if (!first || !addresses.every((a) => isPublicAddress(a.address))) {
      return callback(new FetchPageError("address"), "", 0);
    }
    if (options.all) callback(null, addresses);
    else callback(null, first.address, first.family);
  });
};

/** The HTML at an address, and where it was found after any redirects. */
export async function fetchPage(address: string, options: FetchPageOptions = {}): Promise<{ html: string; url: string }> {
  const { timeoutMs = 15_000, maxBytes = 8_000_000, maxRedirects = 5, allowPrivateAddresses = false } = options;
  const signal = AbortSignal.timeout(timeoutMs);
  let url = checkUrl(address, allowPrivateAddresses);

  try {
    for (let redirects = 0; redirects <= maxRedirects; redirects++) {
      const response = await request(url, signal, allowPrivateAddresses);
      const status = response.statusCode ?? 0;
      if (status >= 300 && status < 400 && response.headers.location) {
        response.destroy();
        url = checkUrl(new URL(response.headers.location, url).href, allowPrivateAddresses);
        continue;
      }
      if (status !== 200) {
        response.destroy();
        throw new FetchPageError(status === 404 || status === 410 ? "missing" : status >= 500 && status !== 503 ? "unreachable" : "refused");
      }
      const type = response.headers["content-type"] ?? "text/html";
      if (!/^\s*(?:text\/html|application\/xhtml\+xml)\b/i.test(type)) {
        response.destroy();
        throw new FetchPageError("not-a-page");
      }
      return { html: decode(await readBody(response, maxBytes, signal), type), url: url.href };
    }
  } catch (error) {
    throw error instanceof FetchPageError ? error : new FetchPageError("unreachable");
  }
  throw new FetchPageError("unreachable");
}

function checkUrl(address: string, allowPrivate: boolean): URL {
  const url = URL.parse(address);
  if (!url || !/^https?:$/.test(url.protocol) || url.username || url.password) throw new FetchPageError("address");
  if (!allowPrivate) {
    const host = url.hostname.replace(/^\[|\]$/g, "");
    // An address written as numbers skips the lookup, so it's checked here.
    if (url.port || (isIP(host) && !isPublicAddress(host))) throw new FetchPageError("address");
  }
  url.hash = "";
  return url;
}

function request(url: URL, signal: AbortSignal, allowPrivate: boolean): Promise<http.IncomingMessage> {
  return new Promise((resolve, reject) => {
    (url.protocol === "https:" ? https : http)
      .get(
        url,
        {
          signal,
          agent: false,
          ...(allowPrivate ? {} : { lookup: publicLookup }),
          headers: {
            "User-Agent": "Mozilla/5.0 (compatible; RecipeImport/1.0)",
            Accept: "text/html,application/xhtml+xml",
            "Accept-Language": "en,*;q=0.5",
            "Accept-Encoding": "gzip, deflate, br",
          },
        },
        resolve,
      )
      .on("error", reject);
  });
}

async function readBody(response: http.IncomingMessage, maxBytes: number, signal: AbortSignal): Promise<Buffer> {
  const encoding = response.headers["content-encoding"]?.trim().toLowerCase();
  const decoder =
    encoding === "br" ? createBrotliDecompress() : encoding === "gzip" ? createGunzip() : encoding === "deflate" ? createInflate() : null;
  // Errors from either stream end the loop below.
  const body: Readable = decoder ? pipeline(response, decoder, () => {}) : response;
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of body) {
    signal.throwIfAborted();
    size += (chunk as Buffer).length; // after decompression, so a small file can't unpack into a huge one
    if (size > maxBytes) throw new FetchPageError("not-a-page");
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

function decode(body: Buffer, contentType: string): string {
  const named = /charset\s*=\s*["']?([\w-]+)/i;
  const charset = named.exec(contentType)?.[1] ?? named.exec(body.subarray(0, 2048).toString("latin1"))?.[1] ?? "utf-8";
  try {
    return new TextDecoder(charset).decode(body);
  } catch {
    return new TextDecoder().decode(body);
  }
}
