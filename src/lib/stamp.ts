import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { withBase } from './util';

/**
 * A file in public/, with a stamp of its contents in the address. Chat apps and browsers keep link previews and
 * icons by address, so a changed picture needs a new one to be fetched at all. Only for use while building.
 */
export function stamped(file: string): string {
  const print = createHash('sha256').update(readFileSync(join(process.cwd(), 'public', file))).digest('hex').slice(0, 8);
  return `${withBase(file)}?v=${print}`;
}
