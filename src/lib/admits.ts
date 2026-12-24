import { site } from '../site.config';

/**
 * Attributes for an element that shows the visitor total (filled in by scripts/admits.ts), or
 * undefined without GoatCounter. The home page's own counter stands in while the site-wide total
 * is still rolling up.
 */
const base = site.goatcounter ? `https://${site.goatcounter}.goatcounter.com/counter` : undefined;

export const admits = base ? { 'data-admits': `${base}/TOTAL.json`, 'data-admits-home': `${base}//.json` } : undefined;
