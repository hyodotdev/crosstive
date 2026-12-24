// The site of an address: its scheme, its host, and its port when it is not
// the usual one, as in `https://example.com`.

/** The site of `address`, or `null` when it has none, as a page from `html`. */
export function siteOf(address: string | null | undefined): string | null {
  try {
    const {origin, protocol} = new URL(address ?? '');
    return protocol === 'https:' || protocol === 'http:' ? origin : null;
  } catch {
    return null;
  }
}

/** Whether one of `rules` names `site`: exactly, `https://*.example.com` for all below, or `*`. */
export function matches(site: string, rules: readonly string[]): boolean {
  return rules.some((rule) => {
    if (rule === '*') {
      return true;
    }
    const exact = rule.replace('://*.', '://');
    const named = siteOf(exact);
    if (named === null || exact === rule) {
      return site === named;
    }
    const [asked, above] = [new URL(site), new URL(named)];
    return (
      asked.protocol === above.protocol &&
      asked.port === above.port &&
      asked.hostname.endsWith(`.${above.hostname}`)
    );
  });
}
