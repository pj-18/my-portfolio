/** Build time only: every trip in src/data/tours/, latest first. */
import { site } from '../site.config.ts';
import { isTold, tourStart, type Tour } from './tours.ts';
import { offsetMinutes } from './up-next.ts';

const files = import.meta.glob<Tour>('../data/tours/*.json', { eager: true, import: 'default' });

export const tours: Tour[] = Object.values(files).sort((a, b) => tourStart(b).localeCompare(tourStart(a)) || a.title.localeCompare(b.title));

/** The ones with their days written down: each has a page at /tours/<slug>/. */
export const trips = tours.filter(isTold);

/** Trip dates are India time, like the show times in "Up next". */
export const tourOffset = offsetMinutes(site.upNext.utcOffset);
