/** The camera settings a published photo keeps, shared by the photo import script and the site build. */

/** What exifr reads from a photo, with dates left as the camera wrote them ("2026:10:12 17:58:21"). */
export type RawExif = Record<string, unknown>;

const text = (value: unknown) => (typeof value === 'string' && value.replace(/\0/g, '').trim()) || undefined;

/** EXIF stores numbers as fractions. Fast shutter speeds are saved as 1/x, so that 1/6400 doesn't come back as 1/6410. */
const fraction = (value: unknown) => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return undefined;
  return value < 0.1 ? `1000/${Math.round(1000 / value)}` : `${Math.round(value * 1e6)}/1000000`;
};

const present = (fields: Record<string, string | undefined>) =>
  Object.fromEntries(Object.entries(fields).filter((entry): entry is [string, string] => entry[1] !== undefined));

/**
 * The EXIF to write to the copy that is committed. The repository is public, so this lists what stays:
 * anything not named here (GPS, serial numbers, owner, software…) is left behind.
 */
export function cameraExif(raw: RawExif) {
  const taken = text(raw.DateTimeOriginal);
  const iso = Array.isArray(raw.ISO) ? raw.ISO[0] : raw.ISO;
  return {
    IFD0: present({ Make: text(raw.Make), Model: text(raw.Model) }),
    // sharp's name for the block that holds the exposure settings
    IFD2: present({
      LensModel: text(raw.LensModel),
      FocalLength: fraction(raw.FocalLength),
      FNumber: fraction(raw.FNumber),
      ExposureTime: fraction(raw.ExposureTime),
      ISOSpeedRatings: typeof iso === 'number' && iso > 0 ? String(Math.round(iso)) : undefined,
      DateTimeOriginal: taken && /^\d{4}:\d\d:\d\d \d\d:\d\d:\d\d/.test(taken) ? taken.slice(0, 19) : undefined,
    }),
  };
}

/** "1/250s", or "0.6s" from about a third of a second up, the way cameras show it. */
export function shutter(seconds?: number): string | null {
  if (!seconds) return null;
  return seconds >= 0.29 ? `${Number(seconds.toFixed(1))}s` : `1/${Math.round(1 / seconds)}s`;
}
