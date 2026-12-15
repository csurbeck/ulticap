import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { readRecipePage, type ImportResult } from "@ulticap/core";
import { fetchPage, FetchPageError, type FetchPageOptions } from "./fetch-page.ts";

/** Reads the recipe at a web address. Nothing is stored: saving it is up to the caller. */
export async function importRecipe(address: string, options?: FetchPageOptions): Promise<ImportResult> {
  try {
    const { html, url } = await fetchPage(address, options);
    const found = readRecipePage(html, withoutTracking(url), randomUUID);
    return found ? { ok: true, ...found } : { ok: false, reason: "no-recipe" };
  } catch (error) {
    if (error instanceof FetchPageError) return { ok: false, reason: error.reason };
    throw error;
  }
}

/** The address without the parts that only say where a visitor came from. */
export function withoutTracking(address: string): string {
  const url = new URL(address);
  for (const name of [...url.searchParams.keys()]) {
    if (/^(?:utm_.*|fbclid|gclid|mc_cid|mc_eid|igshid)$/i.test(name)) url.searchParams.delete(name);
  }
  return url.href;
}

/** `POST /api/import` with `{ "url": "…" }`. Answers with an ImportResult. */
export async function handleImport(req: IncomingMessage, res: ServerResponse, options?: FetchPageOptions): Promise<void> {
  const answer = (status: number, body: unknown) => {
    res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(JSON.stringify(body));
  };
  if (req.method !== "POST") return answer(405, { error: "Use POST" });
  // Browsers ask before sending JSON to another site, so other pages can't use this one.
  if (!/^application\/json\b/i.test(req.headers["content-type"] ?? "")) return answer(415, { error: "Send JSON" });

  try {
    let body = "";
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 10_000) return answer(413, { error: "Too long" });
    }
    let url: unknown;
    try {
      url = (JSON.parse(body) as { url?: unknown } | null)?.url;
    } catch {
      // answered below
    }
    if (typeof url !== "string") return answer(400, { error: "Expected a url" });
    answer(200, await importRecipe(url, options));
  } catch (error) {
    console.error("Import failed", error);
    if (!res.headersSent) answer(500, { error: "Something went wrong" });
  }
}
