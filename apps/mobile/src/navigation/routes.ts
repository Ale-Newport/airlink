/**
 * The route map.
 *
 * One place that names every screen and its parameters, so a screen never
 * guesses what it was passed and adding a screen is a change here plus a file.
 */
export type RootStackParams = {
  Onboarding: undefined;
  Tabs: undefined;
  /** The connection sheet for one nearby device. */
  Connect: { peerKey: string };
  /** Comparing six digits on a first meeting. */
  PairingConfirm: { peerKey: string };
  Conversation: { peerKey: string; title: string };
  /** A game in progress. */
  GameRoom: { peerKey: string; gameId: string; gameSessionId: string; isHost: boolean };
  GamePicker: { peerKey: string };
  ShareCompose: { peerKey: string };
  IncomingFile: { peerKey: string; transferId: string };
  WatchTogether: { peerKey: string; syncSessionId: string };
  Friends: undefined;
  MyCode: undefined;
  ScanCode: undefined;
  Security: { peerId: string };
  DeveloperMode: undefined;
  Settings: undefined;
  /** Report a person or a piece of content. */
  Report: {
    peerId: string;
    name: string;
    peerKey?: string;
    content?: { kind: 'message' | 'name' | 'game' | 'profile' | 'none'; text?: string; sentAt?: number };
    /** Where the report was opened from, for analytics. */
    from?: string;
  };
  BlockedUsers: undefined;
  MyReports: undefined;
  Legal: { doc: 'terms' | 'privacy' | 'community' };
  Licenses: undefined;
  /** The current Terms of Use, when they have not been accepted yet. */
  TermsGate: undefined;
  /** This identity was suspended by the developer. */
  Suspended: undefined;
  /** A game opened from its web page (a universal link). */
  GameInfo: { gameId: string };
};

export type TabParams = {
  Home: undefined;
  Chat: undefined;
  Play: undefined;
  Share: undefined;
  You: undefined;
};
