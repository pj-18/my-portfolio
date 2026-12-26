import { Color } from 'three';

/** The site's accents (global.css), a little purer: tone mapping washes them out again. */
const COLORS: Record<string, string> = {
  magenta: '#ff2f7a',
  red: '#ff2d16',
  green: '#2fe07a',
  amber: '#ff9a1f',
  cyan: '#25bfe6',
  mint: '#3df0c0',
  cobalt: '#3f86ff',
  violet: '#8f6bff',
  coral: '#ff6a42',
  orchid: '#d95cff',
};
export const color = (name: string) => new Color(COLORS[name] ?? COLORS.magenta);
