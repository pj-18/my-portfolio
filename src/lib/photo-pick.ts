export type Caption = {
  title?: string;
  place?: string;
  alt?: string;
  date?: string;
  /** Kept in the folder, but never shown. */
  hidden?: boolean;
};

/** A folder in src/photos: its images, and the captions in its photos.json. */
export type Folder = { name: string; files: string[]; notes: Record<string, Caption> };

/** What a folder has to show, in order: as listed in its photos.json, then any it doesn't list, by file name. */
function visible({ files, notes }: Folder): string[] {
  const order = Object.keys(notes);
  const place = (file: string) => (order.includes(file) ? order.indexOf(file) : Infinity);
  return files
    .filter((file) => !notes[file]?.hidden)
    .sort((a, b) => (place(a) === place(b) ? a.localeCompare(b) : place(a) - place(b)));
}

/** The photos to hang: PJ's own, or the placeholders when there are none of those to show. */
export function pickPhotos(mine: Folder, placeholders: Folder): { folder: Folder; files: string[] } {
  const own = visible(mine);
  return own.length ? { folder: mine, files: own } : { folder: placeholders, files: visible(placeholders) };
}
