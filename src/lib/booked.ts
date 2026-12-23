/** Build time only: the shows still ahead of us, soonest first. Shared by the one-take page and /classic/. */
import { site } from '../site.config';
import { filmSlug, offsetMinutes, showStatus, showTimes, type UpNextData } from './up-next';

const { utcOffset } = site.upNext;
/** Minutes from UTC of the cinema's clock. */
export const showOffset = offsetMinutes(utcOffset);
const builtAt = Date.now();

// Optional on purpose: a build without the file simply has nothing booked.
const data = Object.values(
  import.meta.glob<UpNextData>('../data/up-next.json', { eager: true, import: 'default' }),
)[0];
const films = data?.films ?? {};

export const booked = (data?.shows ?? [])
  // the same film on the same day only once, in case it was booked in two issues
  .filter((show, i, list) => list.findIndex((other) => filmSlug(other) === filmSlug(show) && other.date === show.date) === i)
  .map((show) => {
    const slug = filmSlug(show);
    const film = slug ? films[slug] : undefined;
    const times = showTimes(show.date, show.time, film?.runtime, utcOffset);
    return {
      ...show,
      times,
      status: showStatus(times, builtAt, showOffset),
      title: show.title || film?.title || slug || 'Untitled',
      art: film?.poster ?? null,
      link: film?.url ?? null,
      where: show.at || null,
    };
  })
  .filter((show) => Number.isFinite(show.times.gone) && show.status.state !== 'gone')
  .sort((a, b) => (a.times.start ?? a.times.day) - (b.times.start ?? b.times.day));

/** "Fri 18 Dec". */
export const whenText = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
