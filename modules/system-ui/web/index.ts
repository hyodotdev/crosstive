// The SystemUi module on the web: the color behind the page.

import {moduleError} from 'crosstive/src/web';

export function setBackgroundColor(color: string): void {
  if (!/^#[0-9a-f]{6}$/i.test(color)) {
    throw moduleError('SystemUi', 'SystemUiError', 'invalid-input', {message: `\`${color}\` is not \`#RRGGBB\`.`});
  }
  document.documentElement.style.backgroundColor = color;
}

// A page has no launch screen: the browser shows what it has.
export function keepLaunchScreen(): void {}
export function hideLaunchScreen(): void {}
