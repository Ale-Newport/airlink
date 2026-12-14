import type { GameDefinition } from '@airlink/games';
import type { AirLinkClient } from '../../client/AirLinkClient.js';

/**
 * The game's history row, written from both the room and the invitation
 * centre. Its own module so the two do not import each other.
 */
type AnyDefinition = GameDefinition<never, never>;

export function setRowState(client: AirLinkClient, id: string, state: 'active' | 'declined' | 'abandoned'): void {
  try {
    client.db.games.setState(id, state, Date.now());
  } catch {
    // A history row that will not write must never stop a game.
  }
}

/** Write the row for a game we are about to play. Returns false if it cannot. */
export function createGameRow(
  client: AirLinkClient,
  sessionId: string,
  definition: AnyDefinition,
  seed: number,
  players: readonly string[],
  hostPeerId: string,
): boolean {
  try {
    if (client.db.games.get(sessionId)) return true;
    const now = Date.now();
    client.db.games.create({
      id: sessionId,
      gameId: definition.id,
      gameVersion: definition.protocolVersion,
      conversationId: null,
      hostPeerId,
      seed,
      players: [...players],
      state: 'invited',
      createdAt: now,
      updatedAt: now,
    });
    return true;
  } catch {
    return false;
  }
}
