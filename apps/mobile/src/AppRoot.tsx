import React from 'react';
import { ActivityIndicator, StatusBar, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { AppPhase, selectPhase, useAppStore } from './state/index.js';
import { ClientProvider } from './client/ClientProvider.js';
import { AppNavigator } from './navigation/AppNavigator.js';
import { SuspendedScreen } from './screens/safety/SuspendedScreen.js';
import { EmptyState, Label, ThemeProvider, useTheme } from './ui/index.js';

/**
 * Root shell.
 *
 * Three states and nothing else: loading, a hard failure, and the app. There is
 * no "connecting to the server" state, because there is no server.
 */
export function AppRoot(): React.JSX.Element {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      {/* Outside everything that waits to be drawn: iOS can launch the app with
          no window at all to hand it a message, and SafeAreaProvider renders
          nothing until it has been measured. */}
      <ClientProvider>
        <SafeAreaProvider>
          <ThemeProvider>
            <Shell />
          </ThemeProvider>
        </SafeAreaProvider>
      </ClientProvider>
    </GestureHandlerRootView>
  );
}

function Shell(): React.JSX.Element {
  const theme = useTheme();
  const phase = useAppStore(selectPhase);
  const failure = useAppStore((s) => s.failure);

  if (phase === AppPhase.LOADING) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.background }}>
        <StatusBar barStyle={theme.scheme === 'dark' ? 'light-content' : 'dark-content'} />
        <ActivityIndicator color={theme.colors.accent} />
      </View>
    );
  }

  if (phase === AppPhase.FAILED) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', backgroundColor: theme.colors.background }}>
        <EmptyState
          icon="warning"
          title="Something went wrong"
          body={failure ?? 'AirLink could not start.'}
        />
        <Label variant="footnote" tone="tertiary" align="center">
          Restarting the app usually fixes this.
        </Label>
      </View>
    );
  }

  // Outside the navigator on purpose: a suspension can arrive mid-session, and
  // nothing in the app may stay reachable behind it.
  if (phase === AppPhase.SUSPENDED) return <SuspendedScreen />;

  return (
    <>
      <StatusBar barStyle={theme.scheme === 'dark' ? 'light-content' : 'dark-content'} />
      <AppNavigator
        initialRoute={
          phase === AppPhase.ONBOARDING
            ? 'Onboarding'
            : phase === AppPhase.TERMS
              ? 'TermsGate'
              : 'Tabs'
        }
      />
    </>
  );
}
