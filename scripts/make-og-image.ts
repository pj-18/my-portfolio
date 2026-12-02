/**
 * Paints the preview card shown when the site is shared on LinkedIn, WhatsApp, X, Slack and the
 * like, and writes it to public/og.png (1200×630, the size every one of them wants).
 *
 *   npm run og:image
 *
 * Run it again after changing the name, role or logo. The PNG is committed, so a normal build
 * never needs fonts or this script.
 *
 * Text is turned into vector paths with opentype.js rather than drawn with SVG <text>: sharp's
 * SVG renderer only sees system fonts, so it would quietly swap in a fallback face instead of the
 * site's own Instrument Serif.
 */
import sharp from 'sharp';
import opentype from 'opentype.js';
import { readFile, writeFile } from 'node:fs/promises';
import { site } from '../src/site.config.ts';

const W = 1200;
const H = 630;
const OUT = new URL('../public/og.png', import.meta.url);
const FONTS = new URL('../node_modules/@fontsource/instrument-serif/files/', import.meta.url);

// Same palette as src/styles/global.css.
const INK = '#0d0c0a';
const PAPER = '#f3ead8';
const PAPER_DIM = '#d6ccb6';
const MAGENTA = '#ff4d8d';

async function loadFont(file: string) {
  const bytes = await readFile(new URL(file, FONTS));
  return opentype.parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
}

const serif = await loadFont('instrument-serif-latin-400-normal.woff');
const serifItalic = await loadFont('instrument-serif-latin-400-italic.woff');

/**
 * Lays a line out glyph by glyph (advance widths plus kerning). opentype.js's own text shaping
 * throws on this font's ligature tables, and a short heading doesn't need ligatures.
 */
function glyphs(font: opentype.Font, text: string, size: number) {
  const scale = size / font.unitsPerEm;
  const list = [...text].map((ch) => font.charToGlyph(ch));
  let x = 0;
  const placed = list.map((glyph, i) => {
    const at = x;
    x += (glyph.advanceWidth ?? 0) * scale;
    if (i < list.length - 1) {
      // Some pairs come back NaN from this font's kerning table; treat those as unkerned.
      const kern = font.getKerningValue(glyph, list[i + 1]);
      if (Number.isFinite(kern)) x += kern * scale;
    }
    return { glyph, at };
  });
  return { placed, width: x };
}

/** A glyph's outline as SVG path data, in the font's own units (y points up). */
function outline(glyph: opentype.Glyph) {
  const n = (v: number | undefined) => Math.round((v ?? 0) * 100) / 100;
  return glyph.path.commands
    .map((c) => {
      if (c.type === 'M' || c.type === 'L') return `${c.type}${n(c.x)} ${n(c.y)}`;
      if (c.type === 'Q') return `Q${n(c.x1)} ${n(c.y1)} ${n(c.x)} ${n(c.y)}`;
      if (c.type === 'C') return `C${n(c.x1)} ${n(c.y1)} ${n(c.x2)} ${n(c.y2)} ${n(c.x)} ${n(c.y)}`;
      return 'Z';
    })
    .join('');
}

/** One line of text as an SVG path, left edge at x, baseline at y. Shrinks to fit maxWidth. */
function line(font: opentype.Font, text: string, x: number, y: number, size: number, fill: string, maxWidth = Infinity) {
  const fit = Math.min(1, maxWidth / glyphs(font, text, size).width);
  const { placed } = glyphs(font, text, size * fit);
  // opentype.js's own getPath()/toPathData() scale each glyph's outline in place, so drawing the
  // same letter twice (or at two sizes) corrupts it: pieces of letters went missing. Read the
  // raw outline in font units instead and let SVG do the scaling and the y-flip.
  const scale = (size * fit) / font.unitsPerEm;
  const shapes = placed.map(({ glyph, at }) => {
    const d = outline(glyph);
    if (!d) return '';
    return `<path transform="translate(${(x + at).toFixed(2)} ${y}) scale(${scale.toFixed(5)} ${(-scale).toFixed(5)})" d="${d}"/>`;
  });
  return `<g fill="${fill}">${shapes.join('')}</g>`;
}

const TEXT_X = 560;
const TEXT_W = W - TEXT_X - 70;

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <radialGradient id="glow" cx="300" cy="315" r="420" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="${MAGENTA}" stop-opacity="0.26"/>
      <stop offset="1" stop-color="${MAGENTA}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="${INK}"/>
  <rect width="${W}" height="${H}" fill="url(#glow)"/>

  <!-- The logo ticket from public/favicon.svg, enlarged. -->
  <g transform="translate(300 315) rotate(-8) scale(7.6) translate(-28 -18)">
    <path fill="${MAGENTA}" d="M4 2H52a2 2 0 0 1 2 2V14a4 4 0 0 0 0 8V32a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V22a4 4 0 0 0 0-8V4a2 2 0 0 1 2-2Z"/>
    <g fill="none" stroke="${INK}" stroke-width="4.4">
      <path d="M11 28.3V7.6M9 9.8H15.5a5.2 5.2 0 0 1 0 10.4H11"/>
      <path d="M29.5 9.8H36V21.5a4.4 4.4 0 0 1-8.8 0V20"/>
    </g>
    <path stroke="${INK}" stroke-width="1.4" stroke-dasharray="2.4 2.2" d="M41 4.6V31.4"/>
    <path fill="${INK}" d="M45.2 13.6 51.4 18l-6.2 4.4Z"/>
  </g>

  ${line(serif, site.name, TEXT_X, 292, 124, PAPER, TEXT_W)}
  ${line(serifItalic, `${site.nickname} · ${site.role}`, TEXT_X, 366, 52, MAGENTA, TEXT_W)}
  ${line(serif, 'Code by day, cinema by night,', TEXT_X, 458, 42, PAPER_DIM, TEXT_W)}
  ${line(serif, 'frames in between.', TEXT_X, 510, 42, PAPER_DIM, TEXT_W)}
  ${line(serifItalic, new URL(site.url).host, TEXT_X, 574, 34, MAGENTA, TEXT_W)}
</svg>`;

const png = await sharp(Buffer.from(svg)).png({ compressionLevel: 9, palette: true, quality: 90 }).toBuffer();
await writeFile(OUT, png);
console.log(`public/og.png  ${W}×${H}  ${(png.length / 1024).toFixed(0)} kB`);
