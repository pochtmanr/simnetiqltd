/* Folder paths shared by Files and Notes: both keep a folder as a plain "A/B" path on each row. */

export function parentOf(folder: string): string {
  const cut = folder.lastIndexOf("/");
  return cut < 0 ? "" : folder.slice(0, cut);
}

export function leafOf(folder: string): string {
  return folder.slice(folder.lastIndexOf("/") + 1);
}

/** Every folder that holds a row, plus all of their ancestors, plus folders made this session. */
export function allFolders(rows: { folder: string }[], extra: string[]): string[] {
  const set = new Set<string>();
  for (const folder of [...rows.map((row) => row.folder), ...extra]) {
    let current = folder;
    while (current) {
      set.add(current);
      current = parentOf(current);
    }
  }
  return [...set].sort((a, b) => a.localeCompare(b));
}

/** Rows per folder, counting each row in every ancestor too; "" holds the total. */
export function folderCounts(rows: { folder: string }[]): Map<string, number> {
  const count = new Map<string, number>();
  for (const row of rows) {
    count.set("", (count.get("") ?? 0) + 1);
    let current = row.folder;
    while (current) {
      count.set(current, (count.get(current) ?? 0) + 1);
      current = parentOf(current);
    }
  }
  return count;
}
