import { useEffect, useState } from "react";

/*
 * Photos added from this device. Each file is kept in IndexedDB, because localStorage, where
 * recipes are, only has room for about 5 MB. A recipe holds just a reference, "upload:<id>";
 * any other reference is a web address.
 *
 * Files aren't deleted with their photo: earlier versions of the recipe still point to them.
 */

const PREFIX = "upload:";
/** Sharp at full width on a high-resolution screen, at a few hundred KB each. */
const MAX_SIDE = 2000;
const QUALITY = 0.85;

export const isUpload = (image: string) => image.startsWith(PREFIX);

/** The size an image is stored at: no side over `max`, and never enlarged. */
export function fitWithin(width: number, height: number, max = MAX_SIDE) {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/**
 * Shrinks a chosen file and turns it into a JPEG. Redrawing it also leaves behind what cameras
 * hide in the file, such as where it was taken. Throws if the browser can't read it as an image.
 */
export async function preparePhoto(file: Blob, maxSide = MAX_SIDE): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    // Not image.decode(): that waits for the page to be drawn, so it never finishes in a background tab.
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(new Error("The file isn't an image this browser can read"));
      image.src = url;
    });
    const { width, height } = fitWithin(image.naturalWidth, image.naturalHeight, maxSide);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d")!;
    // JPEG has no transparency, which would otherwise turn black.
    context.fillStyle = "#fff";
    context.fillRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", QUALITY));
    if (!blob) throw new Error("The image couldn't be converted");
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

const STORE = "photos";

function inStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("ulticap", 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const transaction = db.transaction(STORE, mode);
      const request = run(transaction.objectStore(STORE));
      // Only a completed transaction is really saved.
      transaction.oncomplete = () => {
        db.close();
        resolve(request.result);
      };
      transaction.onabort = () => {
        db.close();
        reject(transaction.error);
      };
    };
  });
}

/** Keeps a prepared photo and returns the reference to put in the recipe. */
export async function storePhoto(blob: Blob): Promise<string> {
  const id = crypto.randomUUID();
  await inStore("readwrite", (store) => store.put(blob, id));
  return PREFIX + id;
}

/** The file behind an "upload:<id>" reference, if it's in this browser. */
export const readPhoto = (image: string) =>
  inStore<Blob | undefined>("readonly", (store) => store.get(image.slice(PREFIX.length)));

/** For a profile photo, which has no earlier versions that could still need it. */
export const deletePhoto = (image: string) =>
  inStore("readwrite", (store) => store.delete(image.slice(PREFIX.length)));

/** Puts back a photo from a backup, under the reference its recipe already has. */
export async function restorePhoto(image: string, blob: Blob): Promise<void> {
  if (await readPhoto(image)) return;
  await inStore("readwrite", (store) => store.put(blob, image.slice(PREFIX.length)));
}

/** Addresses the page can show, by reference. Kept while the app is open, so photos don't flicker. */
const shown = new Map<string, string>();

/** What to put in an <img>: undefined while it loads, null if the file isn't in this browser. */
export function usePhotoSrc(image: string): string | null | undefined {
  const [, setLoaded] = useState(0);
  const [missing, setMissing] = useState<string | null>(null);

  useEffect(() => {
    if (!isUpload(image) || shown.has(image)) return;
    let current = true;
    readPhoto(image).then(
      (blob) => {
        if (blob && !shown.has(image)) shown.set(image, URL.createObjectURL(blob));
        if (!current) return;
        if (blob) setLoaded((n) => n + 1);
        else setMissing(image);
      },
      () => current && setMissing(image),
    );
    return () => {
      current = false;
    };
  }, [image]);

  if (!isUpload(image)) return image;
  return shown.get(image) ?? (missing === image ? null : undefined);
}
