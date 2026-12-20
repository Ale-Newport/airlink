import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { ConnectionState } from '@airlink/core';
import { allGames } from '@airlink/games';
import { strings } from '@airlink/config';
import { GRID_WIDTH, Avatar, Button, EmptyState, Gap, Label, Row, Screen, useReadableWidth, useTheme } from '../../ui/index.js';
import { selectPeer, useAppStore } from '../../state/index.js';
import type { RootStackParams } from '../../navigation/routes.js';
import { useOptionalClient } from './useOptionalClient.js';
import { GameTile, availabilityFor, newGameSessionId } from './catalogue.js';
import { playText } from './strings.js';

/**
 * Choose a game.
 *
 * The counterpart to the Play tab: that screen starts from a game and asks who,
 * this one starts from a person - it is where the Play button on a connected
 * friend's card leads - and asks what. The route carries a peer, so the
 * question here is only ever "which game", and every tile already knows whether
 * that particular person can play it.
 *
 * A modal, because it interrupts something: the answer opens a room, and the
 * only other useful answer is to back out.
 */
export function GamePickerScreen(): React.JSX.Element {
  const theme = useTheme();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParams>>();
  const { params } = useRoute<RouteProp<RootStackParams, 'GamePicker'>>();
  const client = useOptionalClient();

  const peer = useAppStore(selectPeer(params.peerKey));
  const games = useMemo(() => allGames(), []);

  const handle = client?.peer(params.peerKey);
  const state = handle?.session.state;
  const connected = state === ConnectionState.CONNECTED || state === ConnectionState.RECONNECTING;
  const name = handle?.session.capabilities?.displayName || peer?.displayName || '';

  const gutter = theme.spacing.md;
  // The window's width is only a first guess. On an iPad this screen is a
  // sheet narrower than the window, so tiles sized for the window wrap early
  // and leave a gap down the right; the grid's own measured width is the truth.
  const estimated = useReadableWidth(theme.spacing.lg, GRID_WIDTH);
  const [measured, setMeasured] = useState<number | null>(null);
  const gridWidth = measured ?? estimated;
  // About 170 pt a tile: two on an iPhone, four or five on an iPad or a Mac.
  const columns = Math.min(5, Math.max(2, Math.floor((gridWidth + gutter) / (170 + gutter))));
  const tileWidth = Math.floor((gridWidth - gutter * (columns - 1)) / columns);

  if (!connected) {
    return (
      <Screen safeTop={false} scroll maxWidth={GRID_WIDTH}>
        <Gap size="xl" />
        <EmptyState
          icon="signal"
          title={playText.tabs.notConnected}
          body={playText.tabs.connectFirst(name)}
          action={<Button title={strings.common.close} variant="secondary" onPress={() => navigation.goBack()} />}
        />
      </Screen>
    );
  }

  // Under the sheet's own header, which has already cleared the status bar.
  return (
    <Screen safeTop={false} scroll maxWidth={GRID_WIDTH}>
      <Gap size="lg" />
      <Row gap="md">
        <Avatar name={name} peerId={peer?.peerId ?? null} color={peer?.avatarColor ?? null} size={44} />
        <View style={{ flex: 1 }}>
          <Label variant="title2" numberOfLines={1}>
            {name}
          </Label>
          <Label variant="footnote" tone="secondary">
            {strings.play.chooseGame}
          </Label>
        </View>
      </Row>

      <Gap size="xl" />

      <View
        style={{ flexDirection: 'row', flexWrap: 'wrap', gap: gutter }}
        onLayout={(event) => {
          // Floored: a grid one fraction of a point too wide wraps its last tile.
          const width = Math.floor(event.nativeEvent.layout.width);
          setMeasured((held) => (held === width ? held : width));
        }}
      >
        {games.map((entry) => (
          <GameTile
            key={entry.definition.id}
            entry={entry}
            width={tileWidth}
            availability={availabilityFor(client, params.peerKey, entry, name)}
            onPress={() =>
              // `replace`, so backing out of a game lands on whatever opened the
              // picker rather than on the picker itself.
              navigation.replace('GameRoom', {
                peerKey: params.peerKey,
                gameId: entry.definition.id,
                gameSessionId: newGameSessionId(),
                isHost: true,
              })
            }
          />
        ))}
      </View>
    </Screen>
  );
}
