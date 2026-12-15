import { folderTree, type Folder } from "@ulticap/core";
import type { ReactNode } from "react";

interface FolderSelectProps {
  label: string;
  folders: Folder[];
  /** Empty for no folder. */
  value: string;
  onChange: (value: string) => void;
  /** What the empty choice is called. */
  none: string;
  children?: ReactNode;
}

/** A menu of folders, each with its full path, since nesting doesn't show in a select. */
export function FolderSelect({ label, folders, value, onChange, none, children }: FolderSelectProps) {
  return (
    <label className="field">
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{none}</option>
        {folderTree(folders).map(({ folder, path }) => (
          <option key={folder.id} value={folder.id}>
            {path.join(" / ")}
          </option>
        ))}
        {children}
      </select>
    </label>
  );
}
