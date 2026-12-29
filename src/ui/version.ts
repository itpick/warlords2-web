// The release this build is (deploy/version.sh, baked in by vite.config.ts); 'dev' otherwise.
declare const __APP_VERSION__: string;
export const VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';

/** The version a served page names (its meta tag). */
export const versionOf = (html: string): string | null => /<meta name="version" content="([^"]*)"/.exec(html)?.[1] ?? null;
