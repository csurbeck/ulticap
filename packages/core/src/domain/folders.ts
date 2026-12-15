import type { Folder } from "../schema/entities.ts";

export interface FolderEntry {
  folder: Folder;
  /** 0 at the top level. */
  depth: number;
  /** Names from the top level down to this folder. */
  path: string[];
}

/** The folder tree as a flat list in display order, each folder followed by what's inside it. */
export function folderTree(folders: Folder[]): FolderEntry[] {
  const inside = (parentId: string | null, path: string[]): FolderEntry[] =>
    folders
      .filter((f) => f.parentId === parentId)
      .sort((a, b) => a.position - b.position || a.name.localeCompare(b.name))
      .flatMap((folder) => {
        const here = [...path, folder.name];
        return [{ folder, depth: path.length, path: here }, ...inside(folder.id, here)];
      });
  return inside(null, []);
}

/** A folder's id and the ids of every folder inside it. */
export function withSubfolders(folders: Folder[], folderId: string): Set<string> {
  const ids = new Set([folderId]);
  // A Set visits items added while looping, so this walks the whole branch.
  for (const id of ids) for (const f of folders) if (f.parentId === id) ids.add(f.id);
  return ids;
}
