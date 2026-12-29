/**
 * Everything personal lives in this file. Edit it and the page rebuilds around it.
 *
 * Rich text mini-markup (used by `about`):
 *   [word|green]  [word|violet]  [word|cobalt]  [word|cyan]  [word|red]  → highlighted keyword
 *   *words*                                                                  → serif italic
 *
 * Entries marked `placeholder: true` are shown in `npm run dev` (with a dashed
 * outline so you can spot them) but are left out of production builds until
 * you replace them with the real thing.
 */

export type Accent = 'green' | 'red' | 'cyan' | 'violet' | 'cobalt' | 'magenta' | 'mint' | 'coral' | 'orchid';

export interface TestCase {
  /** `{films}` and `{reviews}` are swapped for live Letterboxd numbers. */
  name: string;
  time: string;
}

/** A show you've booked (read from its GitHub issue). Shown as a ticket in "Up next" until it's over. */
export interface Booking {
  /**
   * The film's Letterboxd page ('https://letterboxd.com/film/dune-part-two/'), when the issue gave
   * a link. Otherwise the page is guessed from `title`.
   */
  film?: string;
  /** Shown on the ticket. Optional when `film` is set: Letterboxd's title is used. */
  title?: string;
  /** Show day, `YYYY-MM-DD`. */
  date: string;
  /** Start time, 24-hour `HH:MM` (optional). */
  time?: string;
  /** The cinema, as picked or typed on the issue form, e.g. 'Prasads Multiplex: Hyderabad' (optional). */
  at?: string;
  /** Format or language, e.g. 'IMAX', 'Telugu', '4DX' (optional). */
  tag?: string;
}

export const site = {
  name: 'Praveen Kumar',
  nickname: 'PJ',
  /** The live address. Printed on the link-preview image (`npm run og:image`). */
  url: 'https://urstrulypj.in',
  role: 'Quality Engineer',
  /** The line under the name on the hanging ticket in the hero. Keep it short: the ticket is small. */
  ticketTitle: 'Plot-hole detective',
  /** The home page's title: what search results and browser tabs show. Keep it under ~60 characters. */
  title: 'Praveen Kumar (PJ) · Quality Engineer, Playwright & Cypress',
  /** The home page's description. Google cuts search snippets off around 155 characters. */
  description:
    'Praveen Kumar (PJ), Quality Engineer: web apps and the Playwright and Cypress tests that keep them honest. Off the clock, a film diary and a darkroom.',

  /**
   * Your email, in two halves on purpose: the whole address never appears in this repo or in the
   * page's HTML, so bots that harvest addresses from source don't find it. The page joins the
   * halves in the browser; with JavaScript off it reads "name [at] domain".
   */
  email: { user: 'praveenkumar.ponduru', domain: 'gmail.com' },
  links: [
    { label: 'GitHub', handle: 'pj-18', url: 'https://github.com/pj-18' },
    { label: 'LinkedIn', handle: 'praveenponduru', url: 'https://www.linkedin.com/in/praveenponduru/' },
    { label: 'Letterboxd', handle: 'pj_18', url: 'https://letterboxd.com/pj_18/' },
    // Two Instagram accounts: `brand` picks the logo, `label` keeps them apart (tooltip, screen readers).
    { label: 'Instagram (photography)', brand: 'Instagram', handle: 'frames.by.pj', url: 'https://www.instagram.com/frames.by.pj/' },
    { label: 'Instagram (personal)', brand: 'Instagram', handle: 'urstruly.pj', url: 'https://www.instagram.com/urstruly.pj/' },
  ],

  /** Your Letterboxd username. `npm run films` pulls its public RSS feed. */
  letterboxd: 'pj_18',

  /** NextWatch, the randomizer for your 250 highest-rated films: a site of its own. Has a card after the diary's films, and a line in the credits. */
  nextwatch: 'https://nextwatch.urstrulypj.in',

  /**
   * /marathons shows your public Letterboxd lists tagged "marathon", each with every film of a
   * franchise, seen or not. New ones are found by themselves. Naming a list here (the name in its
   * address) sets its place on the page, and finds it even after it leaves your RSS feed.
   */
  marathons: [
    'marvel-cinematic-universe',
    'harry-potter-universe',
    'middle-earth',
    'star-wars-universe',
    'm-i-universe',
    'john-wick-universe',
    'f-f-universe',
  ],

  /**
   * Visitor count, from GoatCounter (free, no cookies, page views only). Sign up at
   * goatcounter.com, put your code here ('pjportfolio' for pjportfolio.goatcounter.com), and turn on
   * Settings → "Allow adding visitor counts on your website" so the footer can show the total.
   * Empty = no counting and no count shown.
   */
  goatcounter: 'pj18',

  /**
   * "Up next": the shows you've booked. BookMyShow has no public API and your bookings sit behind
   * your login, so when you book, run the "Add a show" workflow (Actions tab or the GitHub app);
   * "Remove a show" cancels one. Each drops off by itself once it's over; posters come from
   * Letterboxd. The shows are kept in the UP_NEXT_SHOWS repository variable, not in the repo.
   */
  upNext: {
    repo: 'pj-18/urstrulypj',
    /** Show times are the cinema's local time: its UTC offset ('+05:30' is India). */
    utcOffset: '+05:30',
  },

  /** Reviews whose film title is listed here never appear in the one-liner ticker. */
  hideFromQuotes: [] as string[],

  /**
   * "The soundtrack": your most-played artists and songs, from Last.fm.
   * Apple Music can't talk to Last.fm by itself, so a scrobbler app sends your plays there
   * (see the README). `npm run music` then pulls the charts; it needs a free Last.fm API key
   * in LASTFM_API_KEY (.env locally, a repository secret on GitHub).
   * Until there is data the section only appears in `npm run dev`, filled with sample data.
   */
  music: {
    /** Your Last.fm username. */
    lastfm: 'pj_18',
    /** Apple Music storefront (two-letter country code) used to find artwork, previews and links. */
    storefront: 'us',
    /** Which chart opens first: '1month', '12month' or 'overall'. */
    period: '12month',
    /** Artists or song titles to leave off the page (case doesn't matter). */
    hide: [] as string[],
    /** Artist names that really contain "&" or a comma and must not be split into two artists. */
    keepTogether: ['Simon & Garfunkel', 'Earth, Wind & Fire', 'Tyler, The Creator', 'Mumford & Sons', 'Hall & Oates', 'Crosby, Stills & Nash'] as string[],
  },

  about:
    "I'm [PJ|violet]. Seven years of building web apps and the tests that keep them honest, with [React|cyan], [SQL|cobalt], [Playwright|red] and [Cypress|green]. Laptop shut, *lights down*.",

  /**
   * You, at the wheel of the Polo that opens the home page. Any CSS hex colour
   * works; set `glasses` to null to take them off, and `trim` (the line round the collar) for a plain shirt.
   * The car itself is made in src/scripts/take/polo.ts.
   */
  driver: {
    hair: '#15110f',
    skin: '#b07c5a',
    shirt: '#1a181d',
    trim: '#f3c22f' as string | null,
    glasses: '#0c0c0e' as string | null,
    beard: true,
    /** On the car's number plates. Keep it short: a real registration number would be public. */
    plate: 'urstruly.pj',
  },

  /** The terminal in "The Day Job" runs these as passing tests. */
  tests: [
    { name: 'ships web apps people actually use', time: '7y' },
    { name: 'writes tests that fail for one reason', time: '0.4s' },
    { name: 'speaks React, JavaScript and SQL', time: '1.1s' },
    { name: 'automates with Playwright and Cypress', time: '0.9s' },
    { name: 'keeps CI green and flaky tests rare', time: '2.3s' },
    { name: 'has opinions on {films} recent films', time: '2h 40m' },
    { name: 'knows golden hour by heart', time: '1/250s' },
  ] satisfies TestCase[],

  /** Rolls past in the work section. Trim or extend freely. */
  stack: ['React', 'Astro', 'JavaScript', 'Playwright', 'Cypress', 'Selenium', 'Cucumber', 'Postman', 'SQL', 'Node.js', 'TypeScript', 'Java', 'C#', 'Python', 'HTML', 'CSS', 'REST APIs', 'Git', 'GitHub Actions', 'CI/CD', 'Jira', 'VS Code', 'Cursor'],
};
