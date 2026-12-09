import pkg from '../package.json';

/**
 * What this build is, for reports, analytics and Settings → About.
 *
 * `BUILD` must equal CURRENT_PROJECT_VERSION in the Xcode project;
 * __tests__/appInfo.test.ts fails when they drift, so a report never names a
 * build that does not exist.
 */
export const APP_VERSION: string = (pkg as { version?: string }).version ?? '1.0.0';
export const APP_BUILD = '11';
