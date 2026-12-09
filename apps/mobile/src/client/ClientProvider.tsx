import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { ConnectionState, Logger } from '@airlink/core';
import { strings } from '@airlink/config';
import { AppPhase, useAppStore } from '../state/index.js';
import { AirLinkClient } from './AirLinkClient.js';
import { chatCenterFor } from '../screens/chat/chatCenter.js';
import { inviteCentreFor } from '../screens/play/inviteCentre.js';
import { transferCenterFor } from '../screens/share/transferCenter.js';
import { safetyCenterFor } from '../safety/safetyCenter.js';
import { presentPeerName } from '../safety/present.js';
import { initAnalytics, track } from '../telemetry/analytics.js';
import { initDiagnostics, reportError } from '../telemetry/diagnostics.js';
import { observeConnections } from '../telemetry/observe.js';
import { APP_VERSION } from '../appInfo.js';
import { applyAppearance, readAppearance } from '../settings/appearance.js';

/**
 * Bring up everything that listens for other people, then the radios.
 *
 * Called once the person has an identity, has accepted the current Terms of
 * Use and is not suspended - from startup, from the end of onboarding and from
 * the terms gate. Never before: the radios are what make this phone visible to
 * strangers.
 */
export async function enterApp(instance: AirLinkClient): Promise<void> {
  const store = useAppStore.getState();
  store.setProfile(instance.profile);
  prepareCentres(instance);
  store.setPhase(AppPhase.READY);
  // Radios come up only once there is an identity to advertise, so a first
  // launch never shows a permission prompt before the screen that explains it.
  await instance.start();
  track('discovery_started', {});
}

/**
 * The chat, invite, transfer and safety centres listen to the protocol and
 * write to SQLite; they must exist before the first message, invitation or
 * offer can arrive, rather than when their tab is first opened. Idempotent.
 */
export function prepareCentres(instance: AirLinkClient): void {
  chatCenterFor(instance);
  inviteCentreFor(instance);
  transferCenterFor(instance);
  safetyCenterFor(instance).start();
}

/**
 * Owns the client for the app's lifetime and keeps the store in step with it.
 *
 * The client is created once and never re-created; React re-renders, radios do
 * not. Everything the interface reads flows one way: core events → store →
 * screens.
 */
const ClientContext = createContext<AirLinkClient | null>(null);

/** One frame. Long enough to coalesce a burst of sightings, short enough to feel live. */
const PEER_PUBLISH_INTERVAL_MS = 250;

export function useClient(): AirLinkClient {
  const client = useContext(ClientContext);
  if (!client) throw new Error('useClient must be used inside a ClientProvider');
  return client;
}

export function ClientProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const clientRef = useRef<AirLinkClient | null>(null);
  const [client, setClient] = useState<AirLinkClient | null>(null);
  const store = useAppStore;

  if (!clientRef.current) {
    clientRef.current = new AirLinkClient({
      // Kept in step with MARKETING_VERSION in the Xcode project: this string
      // is shown in the interface AND sent to the peer in the capability
      // exchange, so a stale one makes the app disagree with the store listing
      // and with the other phone about what it is.
      appVersion: APP_VERSION,
      platform: Platform.OS === 'ios' ? 'ios' : 'android',
      deviceModel: Platform.OS,
      /**
       * A development build talks; a release build only remembers.
       *
       * The buffer was always being written and never read, so a debug build
       * was silent in the Metro console while the interesting thing happened -
       * which is a strange way to build a debug build. Release keeps `info`
       * and no console: the lines still go to the buffer, which is what
       * Developer Mode and the bug report read.
       *
       * `typeof jest` keeps the test output readable. It is a real condition,
       * not superstition: every screen test mounts this provider.
       */
      logger: new Logger('airlink', {
        minLevel: __DEV__ ? 'debug' : 'info',
        console: __DEV__ && typeof jest === 'undefined',
      }),
    });
  }

  useEffect(() => {
    const instance = clientRef.current as AirLinkClient;
    let cancelled = false;

    /**
     * Rebuilding the whole list is cheap; doing it on every radio heartbeat is
     * not.
     *
     * Several transports each re-announce every peer they can see every few
     * seconds, so this used to fire many times a second, hand React a set of
     * brand-new objects that defeated every `useShallow` in the app, and reset
     * each row's connection state and quality from scratch. One frame's worth of
     * coalescing turns a storm into one render, and the store keeps whatever the
     * last event actually said.
     */
    let publishTimer: ReturnType<typeof setTimeout> | undefined;

    const publishPeers = (): void => {
      const safety = safetyCenterFor(instance);
      // Blocked and suspended people are not offered at all: not in Nearby,
      // not as a Connect button, not as "new device".
      const nearby = instance.nearby().filter((peer) => !safety.isRefused(peer.peerId) && !safety.isHiddenKey(peer.key));
      const previous = store.getState().peers;
      store.getState().setPeers(
        nearby.map((peer) => {
          const handle = instance.peer(peer.key);
          const held = previous.find((p) => p.key === peer.key || (peer.peerId && p.peerId === peer.peerId));
          return {
            key: peer.key,
            peerId: peer.peerId,
            // A row with no name is a real device that published none - not a
            // half-arrived advertisement, because the registry holds those back
            // until they resolve. So it gets an honest label rather than the
            // word "Unknown", which read as "something is wrong".
            displayName: presentPeerName(peer.displayName, strings.home.newDevice),
            avatarColor: held?.avatarColor ?? null,
            isFriend: peer.peerId !== null,
            nearby: true,
            // A live session is the truth about a peer's state. Where there is
            // none, the connection state last reported for this row is kept
            // rather than being reset to DISCOVERED - resetting it is what made
            // a connected friend sprout a Connect button every few seconds.
            connection: handle?.session.state ?? (peer.connected ? ConnectionState.CONNECTED : held?.connection ?? ConnectionState.DISCOVERED),
            quality: held?.quality ?? null,
            lastSeenAt: peer.lastSeenAt,
            highBandwidth: handle?.session.isHighBandwidth ?? false,
          };
        }),
      );
    };

    const schedulePublish = (): void => {
      if (publishTimer !== undefined) return;
      publishTimer = setTimeout(() => {
        publishTimer = undefined;
        if (!cancelled) publishPeers();
      }, PEER_PUBLISH_INTERVAL_MS);
    };

    const subscriptions = [
      instance.events.on('peersChanged', schedulePublish),

      instance.events.on('connectionChanged', ({ peerKey, state, quality }) => {
        store.getState().setConnection(peerKey, state, quality);
        // A state change re-keys rows and pins them, so the list itself needs
        // rebuilding - but on the next frame, alongside everything else.
        schedulePublish();
      }),

      instance.events.on('pairingRequired', ({ peerKey, displayName, code }) => {
        store.getState().addPendingPairing({ peerKey, displayName, code, startedAt: Date.now() });
      }),

      instance.events.on('pairingResolved', ({ peerKey }) => {
        store.getState().resolvePendingPairing(peerKey);
      }),

      instance.events.on('radioChanged', ({ transport, available, detail, reason }) => {
        if (transport === 'ble') {
          store
            .getState()
            .setRadios({ bluetoothOn: available, detail: detail || null, bluetoothReason: reason });
          return;
        }
        // `wifiOn` covers SEVERAL transports - the local network and Apple
        // peer-to-peer Wi-Fi - so it cannot simply take the value of whichever
        // one spoke last. Both report at startup, and the flag was landing on
        // whichever finished second. Ask the client, which knows all of them.
        void instance.wifiDiscoveryAvailable().then((on) => {
          if (!cancelled) store.getState().setRadios({ wifiOn: on });
        });
      }),

      observeConnections(instance),

      instance.events.on('error', ({ message, fatal }) => {
        if (fatal) store.getState().setPhase(AppPhase.FAILED, message);
      }),
    ];

    void (async () => {
      try {
        const { hasIdentity, hasProfile } = await instance.load();
        if (cancelled) return;
        // Optional telemetry reads the person's stored choice; both stay off
        // unless they switched them on.
        applyAppearance(readAppearance(instance.db.settings));
        initDiagnostics(instance.db.settings);
        initAnalytics(instance.db.settings);
        track('app_opened', {});
        const safety = safetyCenterFor(instance);
        instance.sqliteTrust.setModerationCheck((peerId) => safety.isSuspended(peerId));
        // A key with no profile is not a first run - the identity, and therefore
        // every friendship, is intact. Onboarding asks for a name again and
        // keeps the key.
        if (!hasIdentity || !hasProfile) {
          store.getState().setPhase(AppPhase.ONBOARDING);
        } else if (safety.isSelfSuspended()) {
          store.getState().setProfile(instance.profile);
          store.getState().setPhase(AppPhase.SUSPENDED);
          // Keep checking: a lifted suspension is picked up on the next refresh.
          safety.start();
        } else if (!safety.hasAcceptedTerms()) {
          store.getState().setProfile(instance.profile);
          store.getState().setPhase(AppPhase.TERMS);
        } else {
          await enterApp(instance);
        }
        setClient(instance);
      } catch (err) {
        reportError(err, 'startup');
        if (!cancelled) {
          store.getState().setPhase(AppPhase.FAILED, err instanceof Error ? err.message : String(err));
          setClient(instance);
        }
      }
    })();

    return () => {
      cancelled = true;
      if (publishTimer !== undefined) clearTimeout(publishTimer);
      for (const off of subscriptions) off();
      void instance.stop();
    };
  }, [store]);

  const value = useMemo(() => client, [client]);
  return <ClientContext.Provider value={value}>{children}</ClientContext.Provider>;
}
