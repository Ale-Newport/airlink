/**
 * A board's play button keeps the line under it for the reason it is disabled,
 * even while it is enabled. Without that the reason appearing and disappearing
 * moved the board above it - in Gomoku, on every aim.
 */
import React from 'react';
import { render } from '@testing-library/react-native';
import { Button, ThemeProvider } from '../src/ui/index.js';

async function lines(element: React.ReactElement): Promise<number> {
  const ui = await render(<ThemeProvider>{element}</ThemeProvider>);
  // Every Label is one line of text: the title, plus the reason line if drawn.
  return ui.queryAllByText(/.*/).length;
}

test('a button that reserves its reason line takes the same room enabled as disabled', async () => {
  const disabled = await lines(<Button title="Play" onPress={() => undefined} disabled disabledReason="Tap the board to aim" reserveReasonLine />);
  const enabled = await lines(<Button title="Play H8" onPress={() => undefined} reserveReasonLine />);
  expect(enabled).toBe(disabled);
});

test('an ordinary button still drops the line when there is nothing to say', async () => {
  const disabled = await lines(<Button title="Send" onPress={() => undefined} disabled disabledReason="Offline" />);
  const enabled = await lines(<Button title="Send" onPress={() => undefined} />);
  expect(enabled).toBe(disabled - 1);
});
