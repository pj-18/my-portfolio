# PJ: a feature presentation

The personal site of Praveen Kumar (PJ): code by day, cinema by night, frames in between.

The home page is **one take**: a single camera move that follows a line of light through everything PJ does.

| Chapter | What the light does |
| --- | --- |
| Opening | PJ's Flash Red Polo, chased down a forest road until it slides, time slows and the mud hangs in the air. Then through a drop of water into the rain, a look at PJ at the wheel, and dark. The light starts here: it comes out of a camera iris, and the camera goes in through it. |
| The day job | A flaky red signal in a corridor of code. As the tests pass, it settles and the walls turn green. Then it climbs out into the cinema. |
| The film diary | Down the aisle, past the latest films from Letterboxd, and it burns a hole in the screen for the camera to follow it through. |
| The darkroom | It bends round to become the drying line. Photos develop as they reach the middle; tap one to open it. |
| The soundtrack | It drops off the end of the drying line and becomes the groove on a record: top artists and songs from Last.fm (left out until there is data). |
| Fin. | Back to the iris, which closes. |

See [The one-take page](#the-one-take-page) for how it works.

### The classic site: `/classic/`

The earlier design, with everything the home page leaves out (the ratings histogram, full reviews, the turntable, the reel spinner). It's linked from the home page, and kept out of search results so the two don't compete. It's staged like a night at the cinema:

| Reel | What's there |
| --- | --- |
| Title card | The headline, plus a hanging "Admit one" ticket you can grab and swing. |
| 01 · The film diary | Live from Letterboxd: stats and a ratings histogram for every year, which brings up the films behind each bar, ticket-stub posters, full reviews in a bottom sheet, the one-liners ticker, a critic's pick, and your lists as cinema programmes. |
| 02 · The darkroom | Your photos on a film strip that "develop" as they scroll in, a contact-sheet view, and a viewfinder lightbox with the camera settings read from EXIF. |
| 03 · The soundtrack | Your top 10 artists and songs from Apple Music (via Last.fm) for the last 30 days, 12 months or all time: the artists as a gig-poster line-up with a spotlight, the songs as a two-sided record on a turntable that plays 30-second previews. |
| 04 · The day job | About, a Playwright-style test run of your career, and the stack. |
| Fin. | Contact, rolling credits and a post-credits "spin the reel" film picker. |

Off the reel, `/tours/` ("On the road" at the bottom of the home page) lists trips, and each trip gets a page per day (`/tours/<slug>/`) with a map that follows along. See [Tours](#tours-trips-day-by-day).

It is built mobile first with [Astro](https://astro.build) and a little vanilla TypeScript, with no UI framework.
It respects `prefers-reduced-motion` and works without JavaScript (minus the toys).

## Run it

Needs Node 22.23 or newer (24 recommended, see `.nvmrc`).

```sh
npm install
npm run dev        # http://localhost:4321
```

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server. Fetches Letterboxd and Last.fm only if there is no data yet. |
| `npm run films` | Adds the latest from Letterboxd to `src/data/letterboxd.json`. |
| `npm run films:pull` | Gets the full diary from the `data` branch into `src/data/letterboxd.json`. |
| `npm run films:import -- export` | Adds a Letterboxd export to it. |
| `npm run films:posters` | Finds the posters it's missing. |
| `npm run music` | Pulls your Last.fm charts into `src/data/music.json` (see [Music](#music-apple-music-via-lastfm)). |
| `npm run music:sample` | Rebuilds the made-up preview data the soundtrack shows in dev before yours exists. |
| `npm run up-next` | Fetches Letterboxd posters for newly booked shows (see [Up next](#up-next-booked-shows)). |
| `npm run marathons` | Reads your franchise lists from Letterboxd (see [Marathons](#marathons-franchise-lists)). |
| `npm run build` | Pulls Letterboxd and Last.fm (and posters for new bookings), then builds the static site into `dist/`. |
| `npm run build:offline` | Builds from the saved data without touching the network. |
| `npm run preview` | Serves `dist/` locally. |
| `npm run check` | Type-checks everything. |
| `npm run photos:add` | Makes the site's copies of the photos in `originals/` (see [Photos](#photos-srcphotos)). |
| `npm test` | Unit tests. |
| `npm run test:e2e` | Builds the site and runs the browser tests on it (see [Tests](#tests)). |
| `npm run photos:placeholders` | Repaints the placeholder photos (never overwrites existing files). |
| `npm run tours:roads` | Looks up the driving route for each trip day that has none yet (`-- --all` redoes every day). |

## The one-take page

- **It's a normal document first.** Each chapter in `src/components/take/` is ordinary HTML. With reduced motion, data saver, no WebGL 2 or no JavaScript, that's what you get: a plain, stacked page with the same content. If the film fails to start, or the graphics context is lost, the page falls back to it.
- **Timing is in the markup.** `data-beat="0.18 0.42"` shows a passage between 18% and 42% of its chapter; `--len` is the chapter's length in screens. The number of posters and photos sets the rest.
- **The film is in `src/scripts/take/`**: `track.ts` is the camera's path, `thread.ts` the line of light, `sets.ts` the places, `rally.ts` the opening's forest with the car in it (`polo.ts` the car and its driver, `slide.ts` what happens when), `world.ts` puts them together, and `main.ts` connects them to the page. It uses [three.js](https://threejs.org) (about 730 kB with the film), fetched behind the loader.
- **The opening starts by itself, then scrolling takes over.** The first four seconds play on their own. From the resting frame on, the camera follows the scroll, and it all runs backwards when you scroll up; in the rain the road keeps moving. Refreshing during the opening plays it again from the start; refreshing further in keeps your place. `moment()` in `slide.ts` turns "seconds played" and "how far scrolled" into every number the picture needs, so the timing is in one place, and tested. The car stays put and the road streams past it. While developing, `stopAt(2.5)` in the browser's console holds the opening at that second (`stopAt(null)` lets it go).
- **Credit:** the opening's shots, their order and their timing follow [a three.js clip by Tushar](https://x.com/threejs/status/2136617940510548213). The scene itself is made here, and nothing is taken from it: the car is modelled in code, from a Polo's measurements and photos of PJ's own, and there is no model file.
- **It starts with a rev counter** (`Loader.astro`). It is drawn after the cluster in BMW's curved display, and its left bar and its words follow the real steps: the film's code, the car and forest, the shaders, the test drive. The right bar revs with them. Halfway through it goes from blue to red, like a car put into Sport, and it parts in the middle when the film is ready. Whatever happens, it lifts after 12 seconds: the words then show on a dark page, and the film joins them when it is ready. Only the opening is built behind it; `fill()` in `world.ts` makes the other sets one by one once it has played.
- **Posters and photos are real links and buttons**, laid into the scene with CSS transforms, so they can be tabbed to, clicked and read out. Tabbing to one rolls the film to it.
- **Tall screens have their own framing**: the words sit under the picture instead of beside it, so posters, prints, logos and names are placed for that (look for `tall` in `world.ts` and `sets.ts`).
- **Quality adapts**: phones and tablets draw as many pixels as fit a budget, up to two per CSS pixel. A short test drive behind the loader picks the level the opening starts at. If frames still take too long, the page gives up smooth edges, then some resolution, then the glow and the blurs; if that turns out no faster (an iPhone in Low Power Mode is held to 30 frames a second), it goes back. `?quality=0`, `1` or `2` pins a level, which is handy for screenshots and tests.
- **It rests when you do.** After ten seconds without a scroll, a touch, a key or the mouse, the film's clock (rain, dust, the record) slows to a stop and nothing more is drawn until you're back, which spares the battery. It also stops behind an open photo, and keeps going while a song plays. The timing is `LINGER` in `main.ts`.
- **Memory is a phone's real limit.** A browser that runs short of it kills the page without an error. So canvases are let go of once they are on the graphics card (`once()` in `sets.ts`), turning the phone frees the old sets' textures, and a handheld smooths edges only in the main picture. If the browser gives up all the same, the next load starts at the lowest quality, and after a second time the page stays plain until the tab is closed (`crashes()` in `main.ts`).

## Make it yours

### Words: `src/site.config.ts`

Everything personal is in this file: name, role, email, links, the about paragraph, the test names the terminal "runs" and the stack ticker.

- In `about`, `[word|green]`, `[word|amber]` and `[word|red]` highlight a keyword, and `*words*` sets them in italic serif.
- `stack` lists your tools. Their logos are in `src/lib/stack.ts`, matched by name; add one there when you add a tool, or it shows its name alone. The brand logos also hang on the walls of the day-job corridor.
- `driver` is you at the wheel in the opening: hair, skin, shirt, collar and sunglasses colours, whether there's a beard, and what the number plates say. The car's red is `FLASH_RED` in `src/scripts/take/polo.ts`.
- `hideFromQuotes` takes film titles whose reviews you'd rather keep out of the one-liners ticker. Reviews are otherwise shown exactly as written on Letterboxd.

### Photos: `src/photos/`

1. Put full-size JPEGs in `originals/` (git ignores it). Export them with their camera metadata: in Lightroom, set Metadata to "All Metadata". HEIC and RAW files need exporting to JPEG first.
2. Run `npm run photos:add`. It saves a copy of each new one in `src/photos/`, 2400 px on the long edge, and lists what's missing.
3. Fill in the captions in `src/photos/photos.json`, then commit `src/photos/`.

**Never commit an original, or put one straight into `src/photos/`.** This repository is public, and an original can hold where it was taken and your camera's serial number. The copies keep only the camera, lens, focal length, aperture, shutter speed, ISO and date.

Photos downloaded from Instagram have lost their settings, so start from the original file. A photo without settings still works, just without the readout. Every photo makes the home page about half a screen longer: 10 to 15 is a good number.

On build, each photo in `src/photos/` is:

- resized into responsive WebP versions, with all metadata stripped from the published files;
- read for camera, lens, focal length, aperture, shutter speed, ISO and date (EXIF). **GPS is never read.**
- given its title, place and alt text from `src/photos/photos.json`. `photos:add` fills those in from Lightroom's Title, Location and Caption if you set them.

`photos.json` is keyed by file name; the order of keys is the order on the page:

```json
{
  "my-photo.jpg": { "title": "Last light", "place": "Somewhere quiet", "alt": "What the photo shows" }
}
```

Add `"hidden": true` to keep a file out without deleting it.

The ten `01-…` to `10-…` images are painted placeholders (generated by `scripts/make-placeholder-photos.ts`). Delete them, and their entries in `photos.json`, once your own photos are in.

### Films: Letterboxd

The film diary comes from your public Letterboxd RSS feed (`letterboxd` in `site.config.ts`). The feed only holds your 10 latest entries, so the full diary, every entry since 2019, is kept in `letterboxd.json` on the **`data` branch**:

- **Refresh films** checks the feed once a day and commits to `data` only if an entry was added, edited or deleted. An edit or deletion is noticed while the entry is among your 10 latest. Entries from past years are never removed, and neither are lists.
- Every deploy starts from that branch. If it can't be read the deploy fails, and the live site stays as it is. If only the feed is down, the site is built with what's saved.
- Don't delete the `data` branch or merge it into `main`. To undo a bad change, revert its commit there.

On a fresh clone, run `npm run films:pull` to get the full diary into `src/data/letterboxd.json` (not committed on `main`). `npm run films` adds the latest from the feed to it.

To add films the feed has already dropped, export your data (Letterboxd → Settings → Data), unzip it into `export/` and run `npm run films:pull`, then `npm run films:import -- export`. Commit the resulting `src/data/letterboxd.json` to the `data` branch as `letterboxd.json`, then run **Refresh films** with **Find missing posters** ticked. `export/` is ignored by git: it has your name and email in it, so keep it that way.

The diary strip opens on your latest 10 films, and ends with a card for [NextWatch](https://nextwatch.urstrulypj.in), which picks from your 250 highest-rated films; the home page gives it a poster after the films. Its address is `nextwatch` in `src/site.config.ts`. The numbers and rating graph open on the current year (last year's, until you log the first film of the new one), with a button for each earlier year; a new year gets its button by itself. Tapping a bar shows that year's films with that rating, loaded from `/films/<year>/` when needed.

### Marathons: franchise lists

`/marathons` shows film franchises and which films you've watched. Each franchise is one public Letterboxd list tagged `marathon`, with **all** its films, seen or not, in the order you want them.

Lists are found in your RSS feed (your 10 latest), so a new one appears by itself. To set the page order, or to make sure an older list is found, add the name at the end of its address (`letterboxd.com/you/list/<name>/`) to `marathons` in `site.config.ts`. Removing the tag removes it from the page.

A film counts as watched if you've rated it in the list, it's in your diary feed, or your profile has a page for it (`letterboxd.com/you/film/<film>/`). Answers are saved in `src/data/marathons.json`, so a watched film stays watched; delete that file to start afresh.

### Up next: booked shows

Tickets you've booked show above the diary as "Up next", with a countdown, and each drops off by itself once the show is over. BookMyShow has no public API (and bookings sit behind your login), so when you book, you run a workflow. Nothing is committed: the shows are kept in a repository variable (`UP_NEXT_SHOWS`, under Settings → Secrets and variables → Actions → Variables) that each build reads.

**Actions → Add a show → Run workflow** (works from the GitHub mobile app too), and fill in the film (its title, or better, its Letterboxd link; a `boxd.it` link from the app's Share button works too), the date (`2026-12-18`, `18/12` or `18 Dec`), and optionally the time (24-hour, like `20:50`), cinema and format. Then:

- the run checks what you typed (a date it can't read, or one that's passed, fails the run and says why), saves the show, and redeploys the site; the ticket is live a couple of minutes later
- the run's summary shows the film it found on Letterboxd, and every show booked so far
- **Actions → Remove a show** cancels one: part of the film's title, plus the date if you have two shows of one film. If nothing matches, the run fails and its summary lists what's booked
- a show drops off the site the morning after it, and is cleared from the variable the next time you add or remove one

**One-time setup.** The built-in workflow token can't write repository variables, so make a [fine-grained personal access token](https://github.com/settings/personal-access-tokens/new) limited to this repository with **Variables: Read and write**, and save it under Settings → Secrets and variables → Actions → Secrets as `UP_NEXT_TOKEN`. The workflows must be on `main` to show up in the Actions tab.

On the night, the ticket follows the show, using the film's running time from Letterboxd (150 minutes if it doesn't have one yet). For a 21:00 show of a 120-minute film:

| Time | The ticket says |
|---|---|
| before 21:00 | the countdown: "3 days to go", then "Today" |
| 21:00 to 23:15 | **Rolling**, till 23:15 (the running time plus a 15-minute interval) |
| 23:15 to 00:00 | **Wrapped**, credits rolled |
| from 00:00 | gone (an hour after the running time is up) |

The page keeps this current by itself, minute by minute, without a rebuild. Show times are read as Indian time (`utcOffset` in `site.config.ts`), whatever time zone the visitor is in. A show without a time just says "Today" and leaves at midnight. The interval, the hour and the 150-minute guess are at the top of `src/lib/up-next.ts`.

Good to know:

- Each film's poster, title and link are fetched from Letterboxd once and saved in `src/data/up-next.json`. If the title leads to no page, or the wrong film, the run's summary says so: remove the show and add it again with the film's Letterboxd link.
- The cinema dropdown (your regular cinemas, named the way BookMyShow does) lives in `.github/workflows/add-show.yml`: edit it there to add or rename one. The ticket shows the name exactly as picked; the list itself isn't shown on the site. "Another cinema" takes any name.
- Only people with write access to the repository can run the workflows, and they do nothing for anyone but the owner. The repository is `upNext` in `site.config.ts`.
- The variable is visible to anyone with access to the repository settings, but the site is public: never put seat numbers or booking IDs in a show.

### Music: Apple Music, via Last.fm

Apple Music has no public "top artists / top songs" for your account (its API only knows recent plays, and Replay has no API), so the charts come from [Last.fm](https://www.last.fm), which counts every play once something sends them there ("scrobbling").

1. **Scrobble Apple Music to Last.fm.** Apple Music can't do it by itself. On iPhone, use a scrobbler app, for example QuietScrob (scrobbles in the background) or an Apple Music player with scrobbling built in, such as Marvis Pro. On a Mac, Last.fm's own desktop Scrobbler picks up the Music app. Charts fill in as you listen; Last.fm can't see plays from before you connect.
2. **Get a Last.fm API key** (free, instant) at <https://www.last.fm/api/account/create>. Only the application name is required.
3. **Tell the site.** Copy `.env.example` to `.env` and paste the key into `LASTFM_API_KEY`, then set `music.lastfm` in `src/site.config.ts` to your Last.fm username.
4. **Run `npm run music`.** The first run looks up cover art, 30-second previews and Apple Music links for each song (Apple allows about 20 searches a minute, so allow ~3 seconds per song) and a photo for each artist. Lookups are saved in `src/data/music.json` and never repeated, so later runs take a second or two. You don't need to commit that file: the deploy workflow keeps its own copy in the Actions cache between runs, so only new songs are looked up.
5. **For the deployed site**, add the same key as a repository secret named `LASTFM_API_KEY` (**Settings → Secrets and variables → Actions**). The scheduled music refresh then updates the charts.

Until `src/data/music.json` has data, the section appears only in `npm run dev`, filled with clearly marked sample data, and production builds leave it (and its dock button) out.

Options in `site.config.ts` → `music`:

- `period`: the chart the page opens on (`'1month'`, `'12month'` or `'overall'`); visitors can switch.
- `storefront`: the Apple Music country (two letters, e.g. `'in'`) used to find previews and links.
- `hide`: artists or song titles to keep off the page.
- `keepTogether`: artists whose name contains "&" or a comma (e.g. `'Simon & Garfunkel'`). Every other collab credit ("A & B") is split so each artist gets their own place in the line-up, with the plays added up; songs keep their full credit.

Only artist and song names are sent to Apple's and Deezer's public catalog search to find artwork; the API key never leaves the build machine and is never printed.

### Tours: trips, day by day

Each trip is one JSON file in `src/data/tours/` (copy `gokarna-dandeli.json` to start one). The file name doesn't matter; `slug` sets the address. On the trip's page every day is a page of its own: as it scrolls in, the map flies to that day's places and draws its route, and train days run a little train along the line with its clock. The map sits on top on a phone and on the right on a big screen. Without JavaScript or WebGL the days read as a plain list.

- `startDate` is Day 0, in India time. The status ("Leaving in 12 days", "On the road · Day 2", "Back home") keeps itself current.
- `places` are the pins, as `[longitude, latitude]`. `town` is the label on the whole-trip map, where places close together share one (the Gokarna temple shows as "Gokarna"). `label: "left"` puts a label on the pin's left, out to sea for coastal places. `overview` picks which places are labelled on that whole-trip map.
- A day has either `train` (`"out"` or `"back"`) or `road`. A train is drawn through its `stations`; leave the way back's `stations` empty to use the outbound line reversed, and leave `number` and times as `null` until you know them, because they're printed. A road is drawn through `via`: run `npm run tours:roads` to swap the straight lines for real roads (it asks the public OSRM router once per day and saves the result in the file, so commit it).
- `legs` splits a day into camera moves, for places too close to see at one zoom: the map frames each leg's places in turn, drawing the route as it goes.

The map is [MapLibre](https://maplibre.org) with [OpenFreeMap](https://openfreemap.org)'s dark style: no API key, no account and no view limits. It loads only on trip pages, after the page is up. To use another style, change `MAP_STYLE` at the top of `src/scripts/trip.ts`.

Trip pages are public, like the rest of the site, and say when you'll be away.

## Tests

- **Unit tests** (`tests/*.test.ts`) use Node's own test runner: the diary's merging and import, the Letterboxd feed, booked shows (reading the form, and the countdown), matching songs between Last.fm and Apple Music, and the home page's timing.
- **Browser tests** (`tests/e2e/`) use [Playwright](https://playwright.dev) on the built site, at desktop and phone size: the film and the plain page it falls back to, chapter links, the photo viewer, the rating graph, the trip map, every internal link, and WCAG 2.2 AA with [axe](https://github.com/dequelabs/axe-core). They run in Chromium only. Run `npx playwright install chromium` once before the first run. Add `-- --ui` to step through them, or `-- viewer` to run one file.
- Nothing outside the site is contacted: posters are a single pixel, the map is blank, and no visit is counted (`fixtures.ts`). A test also fails if its page logs an error. The diary changes daily, so tests read what to expect from the page's own data.
- The browser tests don't cover the soundtrack or booked shows: their data isn't in the repo, so the tested build leaves them out.

`.github/workflows/test.yml` runs all of it on every branch you push, and in every deploy. A failed run keeps its Playwright report, with screenshots and a recording of the retry, under **Artifacts** on the run's page. To stop a pull request being merged while tests fail, add **Types and unit tests**, **Browser tests (desktop)** and **Browser tests (phone)** as required status checks to the ruleset for `main` (**Settings → Rules → Rulesets**).

## Deploy

The included workflow, `.github/workflows/deploy.yml`, publishes to GitHub Pages:

1. Push to GitHub, then go to **Settings → Pages → Build and deployment** and set **Source** to **GitHub Actions**.
2. Add your Last.fm key as the repository secret `LASTFM_API_KEY` (without it the deployed site has no soundtrack, because `src/data/music.json` isn't committed).
3. Every push to `main` deploys once the [tests](#tests) pass; if they fail, the live site stays as it is. Two small workflows also redeploy on a schedule, so new data appears without a commit:
   - **Refresh films** (`refresh-films.yml`): once a day, at 4:30 AM India time, saves what's new in the Letterboxd diary to the `data` branch and fetches the franchise lists.
   - **Refresh music** (`refresh-music.yml`): at 4 AM and 4 PM India time, fetches the Last.fm charts.

   Each one only refreshes its own source; the other keeps its last saved copy (the diary on the `data` branch, the rest in the Actions cache). To refresh on demand, open the **Actions** tab, pick **Refresh films** or **Refresh music** and press **Run workflow**. **Deploy to GitHub Pages** has the same button with a tick box for each source. GitHub can start scheduled runs a few minutes late. To change the times, edit the `cron` lines in those two files (they are in UTC, India is UTC+05:30).

The project site path (`/urstrulypj/`) and a custom domain are both handled automatically. Any other static host works too: run `npm run build` and serve `dist/`, setting `SITE_URL` (and `BASE_PATH` if it isn't served from the root).

## Where things live

```
src/
  site.config.ts        your words and links
  photos/               the site's copies of your photos + photos.json captions
  data/letterboxd.json  the full diary (from the `data` branch: `npm run films:pull`)
  data/music.json       saved Last.fm charts + artwork lookups (written by `npm run music`)
  data/music.sample.json  made-up charts for designing in dev
  data/up-next.json     Letterboxd posters for booked shows (written by `npm run up-next`)
  data/marathons.json   saved franchise lists (written by `npm run marathons`)
  data/tours/           one JSON file per trip
  pages/films/          each year's films, loaded by the rating graph
  pages/tours/          the tours list and the day-by-day trip pages
  components/           one component per reel, plus the ticket, dock, icons… (tours/ for the trip pages)
  scripts/              the small client-side scripts (ticket physics, viewfinder, turntable, trip map…)
  lib/                  build-time data: films, music, photos (EXIF), tours, helpers
  styles/global.css     tokens, grain, scene lighting, film-strip titles
scripts/
  sync-letterboxd.ts    RSS → JSON
  pull-diary.ts         the `data` branch → JSON; store-diary.ts puts changes back
  import-letterboxd-export.ts  Letterboxd export → JSON
  fill-posters.ts       posters for the imported films
  sync-music.ts         Last.fm → JSON, with Apple artwork/previews and Deezer photos
  sync-up-next.ts       booked films → Letterboxd posters
  sync-marathons.ts     franchise lists → watched status and posters
  fetch-tour-roads.ts   trip days → driving routes (OSRM)
  add-photos.ts         originals/ → src/photos, without private metadata
  make-placeholder-photos.ts
```

Typefaces: Archivo (variable width), Instrument Serif and JetBrains Mono, all self-hosted through Fontsource.
