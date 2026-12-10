/**
 * The only online services AirLink ever talks to, and their public client keys.
 *
 * Everything here is a PUBLIC value designed to ship inside an app or a web
 * page: a Supabase project URL and anon key (row-level security does the
 * protecting). AirLink has no analytics and no crash-reporting service.
 * No secret, token or service-role key belongs in this file or in this
 * repository - those live in the Supabase project's secrets and in CI secrets.
 *
 * An empty value switches that service off. The app is built to work with
 * them empty: chat, games and transfers never need the internet, and nothing
 * below is on the path of anything a person does with a friend nearby.
 * See docs/moderation/BACKEND.md for how to fill them in.
 */
export const services = {
  /**
   * The moderation backend (Supabase): receives safety reports and block
   * notifications, and publishes the signed list of suspended identities.
   */
  moderation: {
    /** e.g. https://abcdefghijklmnop.supabase.co */
    url: 'https://uanempajbragtsfacdol.supabase.co',
    /** The project's anon (public) key. */
    anonKey: 'sb_publishable_0DZikK74Zmu5xfKCzXpHXg_aidu-u9h',
    /**
     * Base64 Ed25519 public key that signs the suspension list. The app
     * refuses a list this key did not sign, so the list can be trusted from
     * any source.
     */
    listPublicKey: 'WhevcG9VYVM++CaDhH6ApwLWAJVwn+M48jK5MCbEhgA=',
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
