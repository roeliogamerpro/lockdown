/**
 * Turns what you type ("https://www.wiskundeacademie.nl/hoofdstuk-3", "Wiskundeacademie.nl") into a bare hostname.
 * A hostname also covers its subdomains in the browser allow list, so "www." is dropped.
 * Returns null for something that isn't a hostname.
 */
export function normalizeSite(input: string): string | null {
  let text = input.trim().toLowerCase();
  if (!text) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//.test(text)) text = "https://" + text;
  let host: string;
  try {
    host = new URL(text).hostname;
  } catch {
    return null;
  }
  host = host.replace(/^www\./, "").replace(/\.$/, "");
  // At least one dot, only letters, digits, hyphens and dots: no wildcards or paths end up in a browser policy.
  if (!/^(?=.{3,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host)) return null;
  return host;
}

/** Splits on commas, spaces and new lines, normalizes, drops duplicates. Also returns what couldn't be read. */
export function parseSites(input: string | string[]): { sites: string[]; invalid: string[] } {
  const parts = (Array.isArray(input) ? input : input.split(/[\s,]+/)).map((p) => p.trim()).filter(Boolean);
  const sites: string[] = [];
  const invalid: string[] = [];
  for (const part of parts) {
    const site = normalizeSite(part);
    if (!site) invalid.push(part);
    else if (!sites.includes(site)) sites.push(site);
  }
  return { sites, invalid };
}
