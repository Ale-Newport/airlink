/**
 * The build number shown in Settings and sent with reports and crash reports
 * is the one Xcode stamps on the binary. If the two disagree, a report from
 * build 12 is filed under 11 and the moderation team chases the wrong build.
 */
// The app's tsconfig has no Node types; these are the two Node calls used here.
declare const __dirname: string;
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { readFileSync } = require('fs') as { readFileSync(path: string, encoding: 'utf8'): string };
const join = (...parts: string[]): string => parts.join('/');
import { APP_BUILD, APP_VERSION } from '../src/appInfo.js';
import { gameIdFromUrl } from '../src/navigation/universalLinks.js';

const pbxproj = readFileSync(join(__dirname, '../ios/AirLink.xcodeproj/project.pbxproj'), 'utf8');

test('the build number matches CURRENT_PROJECT_VERSION in every configuration', () => {
  const builds = [...pbxproj.matchAll(/CURRENT_PROJECT_VERSION = (\d+);/g)].map((m) => m[1]);
  expect(builds.length).toBeGreaterThan(0);
  for (const build of builds) expect(build).toBe(APP_BUILD);
});

test('the version matches MARKETING_VERSION', () => {
  const versions = [...pbxproj.matchAll(/MARKETING_VERSION = ([\d.]+);/g)].map((m) => m[1]);
  for (const version of versions) expect(version).toBe(APP_VERSION);
});

test('universal links are signed in with the associated domain the website serves', () => {
  expect(pbxproj).toContain('CODE_SIGN_ENTITLEMENTS = AirLink/AirLink.entitlements;');
  const entitlements = readFileSync(join(__dirname, '../ios/AirLink/AirLink.entitlements'), 'utf8');
  expect(entitlements).toContain('<string>applinks:ale-newport.github.io</string>');
});

describe('universal links', () => {
  test('a game page opens that game', () => {
    expect(gameIdFromUrl('https://ale-newport.github.io/airlink/games/chess/')).toBe('chess');
    expect(gameIdFromUrl('https://Ale-Newport.github.io/airlink/games/connect-four?x=1#y')).toBe('connect-four');
  });

  test('anything else opens nothing', () => {
    for (const url of [
      null,
      '',
      'not a url',
      'http://ale-newport.github.io/airlink/games/chess/',
      'https://evil.example/airlink/games/chess/',
      'https://ale-newport.github.io/airlink/games/',
      'https://ale-newport.github.io/airlink/games/not-a-game/',
      'https://ale-newport.github.io/airlink/games/../privacy/',
      'https://ale-newport.github.io/other/games/chess/',
    ]) {
      expect(gameIdFromUrl(url)).toBeNull();
    }
  });
});
