// The TypeScript implementation of the Localization module on the web.

import type {Locale} from '../src';

export function locales(): Locale[] {
  const tags = navigator.languages?.length ? navigator.languages : [navigator.language || 'en'];
  return tags.map((tag) => {
    const {language, region} = new Intl.Locale(tag);
    return {tag, language, region: region ?? null};
  });
}
