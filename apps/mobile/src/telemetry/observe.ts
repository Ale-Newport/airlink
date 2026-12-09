import { ConnectionState } from '@airlink/core';
import type { AirLinkClient } from '../client/AirLinkClient.js';
import { track } from './analytics.js';

/**
 * Connection analytics, derived from the client's own events.
 *
 * Nothing about WHO: no peer id, no name, no discovery key. Only that a
 * connection was tried, worked, failed, dropped or came back - the funnel the
 * product needs to know whether nearby connections actually work. Every call
 * goes through `track`, which does nothing unless the person opted in.
 */
export function observeConnections(client: AirLinkClient): () => void {
  const last = new Map<string, string>();
  const seen = new Set<string>();
  const offConnection = client.events.on('connectionChanged', ({ peerKey, state }) => {
    const before = last.get(peerKey);
    last.set(peerKey, state);
    if (before === state) return;
    switch (state) {
      case ConnectionState.CONNECTING:
        if (before !== ConnectionState.RECONNECTING) track('connection_attempted', {});
        return;
      case ConnectionState.CONNECTED:
        track(before === ConnectionState.RECONNECTING ? 'connection_restored' : 'connection_succeeded', {});
        return;
      case ConnectionState.FAILED:
        track('connection_failed', {});
        return;
      case ConnectionState.RECONNECTING:
      case ConnectionState.DISCONNECTED:
        if (before === ConnectionState.CONNECTED) track('connection_lost', {});
        return;
      default:
        return;
    }
  });
  const offPeers = client.events.on('peersChanged', () => {
    // Counted once per device per run, never identified.
    for (const peer of client.nearby()) {
      if (seen.has(peer.key) || seen.size >= 500) continue;
      seen.add(peer.key);
      track('peer_discovered', {});
    }
  });
  return () => {
    offConnection();
    offPeers();
  };
}
