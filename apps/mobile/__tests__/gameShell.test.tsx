import React from 'react';
import { Dimensions, Text } from 'react-native';
import { act, fireEvent, render } from '@testing-library/react-native';
import { GameShell } from '../src/screens/play/GameShell';
import { ThemeProvider } from '../src/ui/index';

// The board's box is the space INSIDE the shell's side padding. Handing a board
// the padded frame's width made every width-sized board run past the right edge.
test('the board is given the width inside the padding, not the padded frame', async () => {
  const boxes: { width: number; height: number }[] = [];
  const ui = await render(
    <ThemeProvider>
      <GameShell title="Quick Math" opponentName="Beto" live onExit={() => undefined}>
        {(box) => {
          boxes.push(box);
          return <Text testID="board">board</Text>;
        }}
      </GameShell>
    </ThemeProvider>,
  );
  // Before layout the shell guesses: the window less the padding on both sides.
  const guessed = boxes[boxes.length - 1]!;
  const windowWidth = Dimensions.get('window').width;
  expect(guessed.width).toBeLessThan(windowWidth);

  // The measured frame spans the window, padding included.
  await act(async () => {
    fireEvent(ui.getByTestId('board'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: windowWidth, height: 600 } },
    });
  });

  expect(boxes[boxes.length - 1]).toEqual({ width: guessed.width, height: 600 });
});
