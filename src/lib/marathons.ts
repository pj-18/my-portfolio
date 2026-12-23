/** The franchise lists for /marathons. The JSON is generated, so it may not exist yet. */
import type { Franchise, Marathons } from './marathons-types';

export type { Franchise, MarathonFilm } from './marathons-types';

const data = Object.values(
  import.meta.glob<Marathons>('../data/marathons.json', { eager: true, import: 'default' }),
)[0];

export const franchises: Franchise[] = (data?.franchises ?? []).filter((f) => f.films.length > 0);

export const watchedCount = (films: Franchise['films']) => films.filter((film) => film.watched).length;
