/**
 * The tools in `site.stack`, each with its logo (24×24): the classic page's ticker, and the signs and
 * labels in the day-job corridor. Brand marks come from Simple Icons (CC0). Playwright, VS Code, Java's cup and C#
 * aren't in it, so those are written out here; SQL, REST and CI/CD have no brand mark, so those get a small
 * glyph in the section's green. A tool that isn't listed here shows its name alone.
 */
import {
  siAstro,
  siCss,
  siCucumber,
  siCursor,
  siCypress,
  siGit,
  siGithubactions,
  siHtml5,
  siJavascript,
  siJira,
  siNodedotjs,
  siPostman,
  siPython,
  siReact,
  siSelenium,
  siTypescript,
} from 'simple-icons';
import { site } from '../site.config';

export type Logo = { color: string; body: string; stroke?: boolean };
const brand = (icon: { hex: string; path: string }): Logo => ({ color: `#${icon.hex}`, body: `<path d="${icon.path}"/>` });
const drawn = (body: string): Logo => ({ color: 'var(--green)', body, stroke: true });
const logos: Record<string, Logo> = {
  react: brand(siReact),
  javascript: brand(siJavascript),
  typescript: brand(siTypescript),
  // Java's coffee cup, from Devicon (MIT), which draws it on a 128 grid. Simple Icons only has OpenJDK's mascot
  java: {
    color: '#EA2D2E',
    body: '<g transform="scale(.1875)"><path fill="#0074BD" d="M47.617 98.12s-4.767 2.774 3.397 3.71c9.892 1.13 14.947.968 25.845-1.092 0 0 2.871 1.795 6.873 3.351-24.439 10.47-55.308-.607-36.115-5.969zm-2.988-13.665s-5.348 3.959 2.823 4.805c10.567 1.091 18.91 1.18 33.354-1.6 0 0 1.993 2.025 5.132 3.131-29.542 8.64-62.446.68-41.309-6.336z"/><path fill="#EA2D2E" d="M69.802 61.271c6.025 6.935-1.58 13.17-1.58 13.17s15.289-7.891 8.269-17.777c-6.559-9.215-11.587-13.792 15.635-29.58 0 .001-42.731 10.67-22.324 34.187z"/><path fill="#0074BD" d="M102.123 108.229s3.529 2.91-3.888 5.159c-14.102 4.272-58.706 5.56-71.094.171-4.451-1.938 3.899-4.625 6.526-5.192 2.739-.593 4.303-.485 4.303-.485-4.953-3.487-32.013 6.85-13.743 9.815 49.821 8.076 90.817-3.637 77.896-9.468zM49.912 70.294s-22.686 5.389-8.033 7.348c6.188.828 18.518.638 30.011-.326 9.39-.789 18.813-2.474 18.813-2.474s-3.308 1.419-5.704 3.053c-23.042 6.061-67.544 3.238-54.731-2.958 10.832-5.239 19.644-4.643 19.644-4.643zm40.697 22.747c23.421-12.167 12.591-23.86 5.032-22.285-1.848.385-2.677.72-2.677.72s.688-1.079 2-1.543c14.953-5.255 26.451 15.503-4.823 23.725 0-.002.359-.327.468-.617z"/><path fill="#EA2D2E" d="M76.491 1.587S89.459 14.563 64.188 34.51c-20.266 16.006-4.621 25.13-.007 35.559-11.831-10.673-20.509-20.07-14.688-28.815C58.041 28.42 81.722 22.195 76.491 1.587z"/><path fill="#0074BD" d="M52.214 126.021c22.476 1.437 57-.8 57.817-11.436 0 0-1.571 4.032-18.577 7.231-19.186 3.612-42.854 3.191-56.887.874 0 .001 2.875 2.381 17.647 3.331z"/></g>',
  },
  // C#'s mark: the letters cut out of a purple hexagon
  'c#': {
    color: '#9B4F96',
    body: '<path fill-rule="evenodd" d="M12 0l10.39 6v12L12 24 1.61 18V6zM13.1 9.2a4.6 4.6 0 1 0 0 5.6l-1.7-1.3a2.45 2.45 0 1 1 0-3zM15.1 8.6l-.2 1.9h-1.1v1.1h1l-.1.8h-.9v1.1h.8l-.2 1.9h1.1l.2-1.9h1l-.2 1.9h1.1l.2-1.9h1.1v-1.1h-1l.1-.8h.9v-1.1h-.8l.2-1.9h-1.1l-.2 1.9h-1l.2-1.9zm.8 3h1l-.1.8h-1z"/>',
  },
  python: brand(siPython),
  astro: brand(siAstro),
  cypress: brand(siCypress),
  postman: brand(siPostman),
  'node.js': brand(siNodedotjs),
  git: brand(siGit),
  selenium: brand(siSelenium),
  cucumber: brand(siCucumber),
  html: brand(siHtml5),
  css: brand(siCss),
  'github actions': brand(siGithubactions),
  jira: brand(siJira),
  // Cursor's mark is black: on this dark scene it takes the paper colour
  cursor: { ...brand(siCursor), color: 'var(--paper)' },
  // VS Code's mark: the blue ribbon (Simple Icons no longer carries it)
  'vs code': {
    color: '#007ACC',
    body: '<path d="M23.15 2.587L18.21.21a1.494 1.494 0 0 0-1.705.29l-9.46 8.63-4.12-3.128a.999.999 0 0 0-1.276.057L.327 7.261A1 1 0 0 0 .326 8.74L3.899 12 .326 15.26a1 1 0 0 0 .001 1.479L1.65 17.94a.999.999 0 0 0 1.276.057l4.12-3.128 9.46 8.63a1.492 1.492 0 0 0 1.704.29l4.942-2.377A1.5 1.5 0 0 0 24 20.06V3.939a1.5 1.5 0 0 0-.85-1.352zm-5.146 14.861L10.826 12l7.178-5.448v10.896z"/>',
  },
  // Playwright's mark: two theatre masks, red behind green
  playwright: {
    color: '#2EAD33',
    body:
      '<path fill="#E2574C" fill-rule="evenodd" transform="rotate(-14 8 9)" d="M2.5 3.5h11v5a5.5 5.5 0 0 1-11 0zM5 6.2a1 1 0 1 0 2 0a1 1 0 1 0-2 0zm4 0a1 1 0 1 0 2 0a1 1 0 1 0-2 0zM5.2 11.6a2.8 2.8 0 0 1 5.6 0z"/>' +
      '<path fill="currentColor" fill-rule="evenodd" stroke="var(--ink)" stroke-width="1.4" paint-order="stroke" d="M9.5 9h12v5.5a6 6 0 0 1-12 0zM12.4 11.6a1.1 1.1 0 1 0 2.2 0a1.1 1.1 0 1 0-2.2 0zm4.4 0a1.1 1.1 0 1 0 2.2 0a1.1 1.1 0 1 0-2.2 0zM12.5 14.6h6a3 3 0 0 1-6 0z"/>',
  },
  sql: drawn('<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>'),
  'rest apis': drawn(
    '<path d="M8 3H7a2 2 0 0 0-2 2v4a2 2 0 0 1-2 2 2 2 0 0 1 2 2v4a2 2 0 0 0 2 2h1M16 3h1a2 2 0 0 1 2 2v4a2 2 0 0 0 2 2 2 2 0 0 0-2 2v4a2 2 0 0 1-2 2h-1"/>',
  ),
  'ci/cd': drawn('<path d="M12 12c-2-2.7-4-4-6-4a4 4 0 0 0 0 8c2 0 4-1.3 6-4zm0 0c2 2.7 4 4 6 4a4 4 0 0 0 0-8c-2 0-4 1.3-6 4z"/>'),
};

export const tools = site.stack.map((name) => ({ name, logo: logos[name.toLowerCase()] as Logo | undefined }));
