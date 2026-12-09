import React from 'react';
import { Linking, View } from 'react-native';
import { brand } from '@airlink/config';
import { Button, Gap, Label, Screen, useTheme } from '../../ui/index.js';
import { useAppStore, selectProfile } from '../../state/index.js';
import { friendlyCode } from '../you/shared.js';
import { safetyCopy } from '../../safety/copy.js';

/** Shown instead of the whole app while this identity is suspended. */
export function SuspendedScreen(): React.JSX.Element {
  const theme = useTheme();
  const profile = useAppStore(selectProfile);
  const id = profile?.peerId ?? '';
  return (
    <Screen>
      <View style={{ flex: 1, justifyContent: 'center' }}>
        <Label variant="title" accessibilityRole="header">
          {safetyCopy.suspended.title}
        </Label>
        <Gap size="md" />
        <Label variant="body" tone="secondary">
          {safetyCopy.suspended.body}
        </Label>
        <Gap size="md" />
        <Label variant="body" tone="secondary">
          {safetyCopy.suspended.appeal}
        </Label>
        <Gap size="lg" />
        <Label variant="footnote" tone="tertiary">
          AirLink ID
        </Label>
        <Label variant="headline" style={{ fontVariant: ['tabular-nums'] }}>
          {friendlyCode(id)}
        </Label>
        <Gap size="xl" />
        <Button
          title={safetyCopy.suspended.contact}
          onPress={() =>
            void Linking.openURL(
              `mailto:${brand.supportEmail}?subject=${encodeURIComponent(`AirLink suspension appeal ${id}`)}`,
            ).catch(() => undefined)
          }
        />
        <Gap size="sm" />
        <Label variant="footnote" tone="tertiary" align="center" style={{ marginTop: theme.spacing.sm }}>
          {brand.supportEmail}
        </Label>
      </View>
    </Screen>
  );
}
