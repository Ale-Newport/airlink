import { site } from '@airlink/config';
import { findGame } from '@airlink/games';

/**
 * The game a universal link names, or null.
 *
 * Accepts only https://ale-newport.github.io/airlink/games/<id>/ (with or
 * without the trailing slash, query or fragment) and only an id that is
 * actually in this build. Anything else - another host, another path, a game
 * a newer version added - opens the app where it already was.
 */
export function gameIdFromUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.host.toLowerCase() !== new URL(site.origin).host.toLowerCase()) return null;
  const prefix = `${site.basePath}/games/`;
  if (!url.pathname.startsWith(prefix)) return null;
  const id = url.pathname.slice(prefix.length).replace(/\/+$/, '');
  if (!/^[a-z0-9-]{1,40}$/.test(id)) return null;
  return findGame(id) ? id : null;
}
