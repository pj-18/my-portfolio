/** Draws the page's own inline logos onto one sheet, so the corridor can hang them all from a single texture. */

export interface Sheet {
  canvas: HTMLCanvasElement;
  /** Logos are laid out left to right, top to bottom, in a `grid` × `grid` square. */
  grid: number;
  count: number;
}

/** How much of its cell a logo fills. The rest keeps neighbours from bleeding in, and leaves room for its shade. */
export const FILL = 0.66;

/** A standalone picture can't see the page's CSS, so its colours are written into it first. */
async function picture(svg: SVGElement, size: number): Promise<HTMLImageElement> {
  const copy = svg.cloneNode(true) as SVGElement;
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  copy.setAttribute('width', String(size));
  copy.setAttribute('height', String(size));
  copy.setAttribute('style', `color:${getComputedStyle(svg).color}`);
  const root = getComputedStyle(document.documentElement);
  const markup = new XMLSerializer().serializeToString(copy).replace(/var\((--[\w-]+)\)/g, (_, name) => root.getPropertyValue(name).trim());
  const image = new Image(size, size);
  image.src = `data:image/svg+xml,${encodeURIComponent(markup)}`;
  await image.decode();
  return image;
}

/** `cell` is the size of one logo's square, in pixels. Null if there is nothing to hang. */
export async function drawLogos(svgs: SVGElement[], cell: number): Promise<Sheet | null> {
  const size = Math.round(cell * FILL);
  const drawn = await Promise.allSettled(svgs.map((svg) => picture(svg, size)));
  const images = drawn.flatMap((d) => (d.status === 'fulfilled' ? [d.value] : []));
  const grid = Math.ceil(Math.sqrt(images.length));
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = grid * cell;
  const ctx = canvas.getContext('2d');
  if (!ctx || !images.length) return null;
  const inset = (cell - size) / 2;
  images.forEach((image, i) => ctx.drawImage(image, (i % grid) * cell + inset, Math.floor(i / grid) * cell + inset, size, size));
  return { canvas, grid, count: images.length };
}
