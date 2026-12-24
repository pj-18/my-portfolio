/** Checks on addresses that come from outside. No env or Node imports: safe for .astro files, client scripts and tests. */

const parse = (url: string, base?: string): URL | null => {
  try {
    return new URL(url, base);
  } catch {
    return null;
  }
};

/** The full address when it's an http(s) one, else ''. Keeps "javascript:" and the like out of links and images. */
export function webUrl(url: string | null | undefined, base: string = location.href): string {
  const parsed = url ? parse(url, base) : null;
  return parsed && (parsed.protocol === 'https:' || parsed.protocol === 'http:') ? parsed.href : '';
}

/** Whether an address is on a domain or one of its subdomains, not just mentioning it somewhere. */
export function isOn(url: string, domain: string): boolean {
  const host = parse(url)?.hostname;
  return host === domain || !!host?.endsWith(`.${domain}`);
}
