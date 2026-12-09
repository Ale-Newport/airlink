import React, { useMemo } from 'react';
import { View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useShallow } from 'zustand/react/shallow';
import { gameIndex } from '@airlink/games';
import { Button, Card, EmptyState, Gap, Label, Screen, useTheme } from '../../ui/index.js';
import { selectConnected, useAppStore } from '../../state/index.js';
import type { RootStackParams } from '../../navigation/routes.js';
import { GameArt } from './gameArt.js';
import { newGameSessionId } from './catalogue.js';

/**
 * A game opened from its page on the website (a universal link), or from the
 * catalogue. Every game is already inside the app: this screen describes it
 * and starts it with someone who is connected, exactly as the Play tab does.
 */
export function GameInfoScreen({ route, navigation }: NativeStackScreenProps<RootStackParams, 'GameInfo'>): React.JSX.Element {
  const theme = useTheme();
  const game = useMemo(() => gameIndex().find((g) => g.id === route.params.gameId) ?? null, [route.params.gameId]);
  const connected = useAppStore(useShallow(selectConnected));

  if (!game) {
    return (
      <Screen safeTop={false}>
        <View style={{ flex: 1, justifyContent: 'center' }}>
          <EmptyState icon="dice" area="Play" title="Game not found" body="This link names a game that is not in this version of AirLink." />
        </View>
      </Screen>
    );
  }

  const facts: [string, string][] = [
    ['Players', game.players],
    ['How it is played', game.modes],
    ['Connection', game.connection],
    ['Typical length', `About ${game.typicalMinutes} min`],
    ['Works offline', 'Yes. The game is part of the app; nothing is downloaded.'],
    ['Age rating', game.ageRating],
  ];

  return (
    <Screen scroll safeTop={false}>
      <Gap size="lg" />
      <View style={{ alignItems: 'center' }} accessible accessibilityRole="header" accessibilityLabel={game.name}>
        <GameArt gameId={game.id} size={72} />
        <Gap size="md" />
        <Label variant="title" align="center">
          {game.name}
        </Label>
        <Gap size="xs" />
        <Label variant="subheadline" tone="secondary" align="center">
          {game.category}
        </Label>
      </View>
      <Gap size="lg" />
      <Label variant="body">{game.summary}</Label>
      <Gap size="lg" />
      <Card>
        {facts.map(([label, value]) => (
          <View key={label} style={{ paddingVertical: theme.spacing.xs }} accessible accessibilityLabel={`${label}: ${value}`}>
            <Label variant="footnote" tone="secondary">
              {label}
            </Label>
            <Label variant="body">{value}</Label>
          </View>
        ))}
      </Card>
      <Gap size="xl" />
      {connected.length === 0 ? (
        <>
          <Label variant="footnote" tone="secondary" align="center">
            Connect to someone nearby to play. Both phones need AirLink.
          </Label>
          <Gap size="md" />
          <Button title="Find Someone Nearby" onPress={() => navigation.navigate('Tabs')} />
        </>
      ) : (
        connected.map((peer) => (
          <View key={peer.key} style={{ marginBottom: theme.spacing.sm }}>
            <Button
              title={`Play with ${peer.displayName}`}
              onPress={() => {
                navigation.replace('GameRoom', {
                  peerKey: peer.key,
                  gameId: game.id,
                  gameSessionId: newGameSessionId(),
                  isHost: true,
                });
              }}
            />
          </View>
        ))
      )}
    </Screen>
  );
}
