export type Caption = {
  title?: string;
  place?: string;
  alt?: string;
  date?: string;
  /** Kept in src/photos, but never shown. */
  hidden?: boolean;
  /** A painted stand-in, shown only when there is no real photo to show. */
  placeholder?: boolean;
};

/** The photos to hang, in order: as listed in photos.json, then any it doesn't list, by file name. */
export function pickPhotos(files: string[], notes: Record<string, Caption>): string[] {
  const order = Object.keys(notes);
  const place = (file: string) => (order.includes(file) ? order.indexOf(file) : Infinity);
  const visible = files
    .filter((file) => !notes[file]?.hidden)
    .sort((a, b) => (place(a) === place(b) ? a.localeCompare(b) : place(a) - place(b)));
  const real = visible.filter((file) => !notes[file]?.placeholder);
  return real.length ? real : visible;
}
