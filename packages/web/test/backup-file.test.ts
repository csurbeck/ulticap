import { describe, expect, it, vi } from "vitest";

// app.ts reads the browser's storage and address as it loads.
vi.mock("../src/app.ts", () => ({ repos: {}, userId: "" }));
const { linesOf, openBackup, readPhotoLine } = await import("../src/backup.ts");

async function read(file: Blob) {
  const lines = [];
  for await (const line of linesOf(file)) lines.push(line);
  return lines;
}

describe("linesOf", () => {
  it("joins lines longer than one read, and letters split between reads", async () => {
    const long = "é".repeat(200_001);
    expect(await read(new Blob([`a${long}\n`, `${long}\n`, "end"]))).toEqual([`a${long}`, long, "end"]);
  });
  it("finds nothing in an empty file", async () => {
    expect(await read(new Blob([]))).toEqual([]);
  });
});

describe("readPhotoLine", () => {
  it("reads a photo back byte for byte", async () => {
    const found = readPhotoLine(JSON.stringify({ photo: "upload:1", data: `data:image/jpeg;base64,${btoa("\xff\xd8\x00")}` }))!;
    expect(found.photo).toBe("upload:1");
    expect(found.blob.type).toBe("image/jpeg");
    expect([...new Uint8Array(await found.blob.arrayBuffer())]).toEqual([0xff, 0xd8, 0]);
  });
  it("refuses anything else", () => {
    expect(readPhotoLine('{"photo":"upload:1","data":"data:image/jp')).toBeNull();
    expect(readPhotoLine('{"photo":"upload:1","data":"data:text/html;base64,AAAA"}')).toBeNull();
    expect(readPhotoLine("null")).toBeNull();
  });
});

it("doesn't take another file for a backup", async () => {
  expect(await openBackup(new Blob(["Plum cake\n200 g flour"]))).toBeNull();
  expect(await openBackup(new Blob([]))).toBeNull();
});
