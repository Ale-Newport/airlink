/**
 * The only online services AirLink ever talks to, and their public client keys.
 *
 * Everything here is a PUBLIC value designed to ship inside an app or a web
 * page: the moderation API's URL and the key that verifies its signed list.
 * AirLink has no analytics and no crash-reporting service. No secret, token,
 * database URL or signing seed belongs in this file or in this repository -
 * those live in the Neon Function's environment.
 *
 * An empty value switches that service off. The app is built to work with
 * them empty: chat, games and transfers never need the internet, and nothing
 * below is on the path of anything a person does with a friend nearby.
 * See docs/moderation/BACKEND.md for how to fill them in.
 */
export const services = {
  /**
   * The moderation backend (a Neon Function next to a Neon Postgres database,
   * docs/moderation/BACKEND.md): receives safety reports and block
   * notifications, and publishes the signed list of suspended identities.
   * Builds 11 and 12 used a Supabase project instead; it now forwards to this
   * same backend (docs/moderation/MIGRATION_NEON.md).
   */
  moderation: {
    /** Base URL; the app calls `${url}/functions/v1/moderation-report|list`. */
    url: 'https://br-little-mouse-bhns7lx4-moderation.compute.c-10.eu-central-1.aws.neon.tech',
    /** Sent as an `apikey` header when set. Supabase needed one; Neon does not. */
    anonKey: '',
    /**
     * Base64 Ed25519 public key that signs the suspension list. The app
     * refuses a list this key did not sign, so the list can be trusted from
     * any source.
     */
    listPublicKey: 'jtY8CvYqjWu4Z/qBqhyHpiues0hMgMUPlr7rHx7t0io=',
  },
} as const;

/** The official website. A custom domain later is a change to these two lines. */
export const site = {
  origin: 'https://ale-newport.github.io',
  basePath: '/airlink',
} as const;

export function siteUrl(path = ''): string {
  const clean = path.replace(/^\/+/, '');
  return `${site.origin}${site.basePath}/${clean}`;
}

/**
 * The App Store listing. `appleId` is the numeric "Apple ID" shown in App Store
 * Connect → App Information. Null until it is filled in, and the website shows
 * "Coming soon" instead of a download badge while it is null or while
 * `released` is false. Flip both once Apple approves the app.
 */
export const appStore = {
  appleId: null as string | null,
  released: false,
} as const;

export function appStoreUrl(): string | null {
  return appStore.appleId ? `https://apps.apple.com/app/id${appStore.appleId}` : null;
}

export function isConfigured(value: string): boolean {
  return value.trim().length > 0;
}
