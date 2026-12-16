import { readBackup, type Backup, type RestoreResult } from "@ulticap/core";
import { repos, userId } from "./app.ts";
import { isUpload, readPhoto, restorePhoto } from "./photos.ts";

/*
 * A backup is one text file. Its first line holds everything but the photos, and each line after
 * that is one photo. Photos are written and read one at a time, so a file can be bigger than the
 * longest text a browser can hold.
 */

const LAST_KEY = "ulticap.backedUp";

/** When a backup was last downloaded from this browser. */
export const lastBackup = () => localStorage.getItem(LAST_KEY);

export interface BackupFile {
  file: Blob;
  backup: Backup;
  photos: string[];
}

/** Photos used by any version, since earlier versions can still be looked at, and the profile's. */
const photosIn = ({ versions, profile }: Backup) => {
  const images = versions.flatMap((v) => (v.content.photos ?? []).map((p) => p.image));
  if (profile?.photo) images.push(profile.photo);
  return [...new Set(images.filter(isUpload))];
};

export async function makeBackup(): Promise<{ file: Blob; backup: Backup; missingPhotos: number }> {
  const backup = await repos.backups.take(userId);
  const wanted = photosIn(backup);
  const photos: string[] = [];
  const lines: Blob[] = [];
  for (const photo of wanted) {
    const blob = await readPhoto(photo);
    if (!blob) continue;
    photos.push(photo);
    lines.push(new Blob([JSON.stringify({ photo, data: await toDataUrl(blob) }), "\n"]));
  }
  const file = new Blob([JSON.stringify({ ...backup, photos }), "\n", ...lines], { type: "application/octet-stream" });
  return { file, backup, missingPhotos: wanted.length - photos.length };
}

export async function downloadBackup() {
  const made = await makeBackup();
  const url = URL.createObjectURL(made.file);
  const link = document.createElement("a");
  link.href = url;
  link.download = `Ulticap recipes ${localDay(new Date())}.ulticap`;
  link.click();
  // Some browsers start reading the file only after click() returns.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  localStorage.setItem(LAST_KEY, made.backup.createdAt);
  return made;
}

/** Reads what a chosen file holds without changing anything. Null if it isn't a backup. */
export async function openBackup(file: Blob): Promise<BackupFile | null> {
  for await (const line of linesOf(file)) {
    const backup = readBackup(line);
    const photos: unknown = backup && JSON.parse(line).photos;
    return backup && Array.isArray(photos) ? { file, backup, photos: photos.filter((p) => typeof p === "string") } : null;
  }
  return null;
}

/** Photos go first: if there's no room for them, the recipes are left as they were. */
export async function restoreFile({ file, backup, photos }: BackupFile): Promise<RestoreResult & { missingPhotos: number }> {
  const waiting = new Set(photos);
  let first = true;
  for await (const line of linesOf(file)) {
    if (!first) {
      const entry = readPhotoLine(line);
      if (entry && waiting.has(entry.photo)) {
        await restorePhoto(entry.photo, entry.blob);
        waiting.delete(entry.photo);
      }
    }
    first = false;
  }
  return { ...(await repos.backups.restore(userId, backup)), missingPhotos: waiting.size };
}

/** Null for a line that was cut short or isn't a picture. */
export function readPhotoLine(line: string): { photo: string; blob: Blob } | null {
  try {
    const { photo, data } = JSON.parse(line) as { photo: unknown; data: unknown };
    const match = typeof data === "string" && /^data:(image\/[\w.+-]+);base64,/.exec(data);
    if (typeof photo !== "string" || !isUpload(photo) || !match) return null;
    const bytes = Uint8Array.from(atob((data as string).slice(match[0].length)), (c) => c.charCodeAt(0));
    return { photo, blob: new Blob([bytes], { type: match[1]! }) };
  } catch {
    return null;
  }
}

/** The lines of a file, reading only as much of it as is asked for. */
export async function* linesOf(file: Blob): AsyncGenerator<string> {
  const reader = file.stream().getReader();
  const decoder = new TextDecoder();
  let parts: string[] = [];
  try {
    for (;;) {
      const { done, value } = await reader.read();
      const pieces = (done ? decoder.decode() : decoder.decode(value, { stream: true })).split("\n");
      for (const piece of pieces.slice(0, -1)) {
        yield parts.join("") + piece;
        parts = [];
      }
      parts.push(pieces.at(-1)!);
      if (done) break;
    }
    const rest = parts.join("");
    if (rest) yield rest;
  } finally {
    await reader.cancel();
  }
}

function toDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** "2026-12-15" where the person is, which near midnight isn't the date in UTC. */
const localDay = (d: Date) =>
  [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
