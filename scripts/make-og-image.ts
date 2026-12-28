/**
 * Paints the preview card shown when the site is shared on LinkedIn, WhatsApp, X, Slack and the
 * like, and writes it to public/og.png (1200×630, the size every one of them wants).
 *
 *   npm run og:image
 *
 * Run it again after changing the name, role or logo. The PNG is committed, so a normal build
 * never needs fonts or this script.
 *
 * The lettering is the home page's: its headline in heavy, condensed Archivo, under a line of
 * JetBrains Mono. Text is turned into vector paths with fontkit rather than drawn with SVG <text>:
 * sharp's SVG renderer only sees system fonts, so it would quietly swap in a fallback face.
 */
import sharp from 'sharp';
import * as fontkit from 'fontkit';
import { readFile, writeFile } from 'node:fs/promises';
import { site } from '../src/site.config.ts';

const W = 1200;
const H = 630;
const OUT = new URL('../public/og.png', import.meta.url);
const FONTS = new URL('../node_modules/@fontsource-variable/', import.meta.url);

// Same palette as src/styles/global.css.
const INK = '#0d0c0a';
const PAPER = '#f3ead8';
const AMBER = '#ffb627';
const GREEN = '#5fdc8f';
const RED = '#ff5a3c';

/** One of the site's variable fonts, set to a weight (and width). */
async function loadFont(file: string, axes: Record<string, number>): Promise<fontkit.Font> {
  const font = fontkit.create(await readFile(new URL(file, FONTS)));
  if (!('getVariation' in font)) throw new Error(`${file}: expected a single font, not a collection`);
  return font.getVariation(axes);
}

// As in HeroWords.astro: .hero__title and .hero__kicker.
const title = await loadFont('archivo/files/archivo-latin-wdth-normal.woff2', { wdth: 62, wght: 820 });
const mono = await loadFont('jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2', { wght: 600 });

/** One line of text as SVG paths: left edge at x, baseline at y. Each run has its own colour. Shrinks to fit maxWidth. */
function line(font: fontkit.Font, runs: [text: string, fill: string][], x: number, y: number, size: number, spacing: number, maxWidth: number) {
  const { glyphs, positions } = font.layout(runs.map(([text]) => text).join(''));
  const fills = runs.flatMap(([text, fill]) => [...text].map(() => fill));
  if (glyphs.length !== fills.length) throw new Error('A ligature joined two letters: the colours would no longer line up');
  const gap = spacing * font.unitsPerEm;
  const width = positions.reduce((sum, at) => sum + at.xAdvance + gap, -gap);
  const scale = Math.min(size, (maxWidth / width) * font.unitsPerEm) / font.unitsPerEm;
  let along = 0;
  const shapes = glyphs.map((glyph, i) => {
    const d = glyph.path.toSVG();
    const at = along + positions[i].xOffset;
    along += positions[i].xAdvance + gap;
    // the outline is in the font's own units, with y pointing up
    return d && `<path fill="${fills[i]}" transform="translate(${(x + at * scale).toFixed(2)} ${y}) scale(${scale.toFixed(5)} ${(-scale).toFixed(5)})" d="${d}"/>`;
  });
  return shapes.join('');
}

const TEXT_X = 480;
const TEXT_W = W - TEXT_X - 64;
const headline = (runs: [string, string][], y: number, size: number) => line(title, runs, TEXT_X, y, size, -0.012, TEXT_W);
const label = (text: string, fill: string, y: number, size: number, spacing: number) => line(mono, [[text, fill]], TEXT_X, y, size, spacing, TEXT_W);

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <radialGradient id="glow" cx="236" cy="315" r="420" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="${AMBER}" stop-opacity="0.26"/>
      <stop offset="1" stop-color="${AMBER}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="${INK}"/>
  <rect width="${W}" height="${H}" fill="url(#glow)"/>

  <!-- The logo from public/favicon.svg, enlarged. -->
  <g transform="translate(236 315) scale(36) translate(-4.35 -2.675)" fill="none" stroke-linecap="round">
    <path stroke="${AMBER}" d="M3.5 2.5a1 1 0 0 0 0 2H7a1.2 1.2 0 0 0 1.2-1.2V.5"/>
    <path stroke="${PAPER}" stroke-linecap="butt" d="M.5 4.85V1.7A1.2 1.2 0 0 1 1.7.5h3.5a1 1 0 0 1 0 2H3.5"/>
    <circle cx=".5" cy="4.85" r=".5" fill="${PAPER}"/>
  </g>

  ${label(`${site.nickname} · ${site.role}`.toUpperCase(), PAPER, 122, 27, 0.16)}
  ${headline([[site.name, PAPER]], 240, 132)}
  ${headline([['code', GREEN], [' by day.', PAPER]], 340, 72)}
  ${headline([['cinema', AMBER], [' by night.', PAPER]], 406, 72)}
  ${headline([['frames', RED], [' in between.', PAPER]], 472, 72)}
  ${label(new URL(site.url).host, AMBER, 544, 27, 0.04)}
</svg>`;

const png = await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toBuffer();
await writeFile(OUT, png);
console.log(`public/og.png  ${W}×${H}  ${(png.length / 1024).toFixed(0)} kB`);
