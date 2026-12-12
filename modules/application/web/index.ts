// The Application module on the web: what `crosstive build web` wrote into the page.

import {runningApp} from 'crosstive/src/web';

export const id = (): string => runningApp().application.id;

export const version = (): string => runningApp().application.version;

export const build = (): string => runningApp().application.build;
