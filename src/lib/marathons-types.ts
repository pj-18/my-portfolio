/** Shape of src/data/marathons.json, written by scripts/sync-marathons.ts. */

export interface MarathonFilm {
  /** Letterboxd's name for the film's page, e.g. "iron-man-2008". */
  slug: string;
  title: string;
  year: number | null;
  poster: string | null;
  /** Your rating in the list, 0.5 – 5, or null when unrated. */
  rating: number | null;
  /** Null when Letterboxd couldn't be asked and there is no earlier answer. */
  watched: boolean | null;
}

export interface Franchise {
  /** The list's name in its address: letterboxd.com/<you>/list/<slug>/ */
  slug: string;
  title: string;
  url: string;
  /** In the order of the Letterboxd list. */
  films: MarathonFilm[];
}

export interface Marathons {
  fetchedAt: string | null;
  franchises: Franchise[];
}
