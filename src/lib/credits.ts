/** The rolling credits, shared by the one-take page and /classic/. */
import { site } from '../site.config';
import { franchises } from './marathons';
import { headliners, music } from './music';
import { tours } from './tours-data';
import { withBase } from './util';

const link = (label: string) => site.links.find((l) => l.label === label);
const github = link('GitHub');

export interface Credit {
  role: string;
  name: string;
  href?: string;
  /** Stays on this site, so it opens in the same tab. */
  here?: boolean;
}

export const credits: Credit[] = [
  { role: 'Written & directed by', name: site.name },
  { role: 'Also known as', name: site.nickname },
  { role: 'Day job', name: site.role },
  ...(tours.length ? [{ role: 'On location', name: 'Tours, day by day', href: withBase('tours/'), here: true }] : []),
  ...(franchises.length ? [{ role: 'Box sets', name: 'Marathons, franchise by franchise', href: withBase('marathons/'), here: true }] : []),
  { role: 'Film critic',name: `@${site.letterboxd} on Letterboxd`, href: link('Letterboxd')?.url },
  { role: 'What to watch', name: 'NextWatch, a spin through my top 250', href: site.nextwatch },
  ...(music && headliners() ? [{ role: 'Music by', name: `${headliners()}, on repeat`, href: music.profile }] : []),
  { role: 'Cinematography', name: '@frames.by.pj on Instagram', href: link('Instagram (photography)')?.url },
  { role: 'Behind the scenes', name: '@urstruly.pj on Instagram', href: link('Instagram (personal)')?.url },
  { role: 'Source code', name: github ? `github.com/${github.handle}` : 'GitHub', href: github?.url },
];
