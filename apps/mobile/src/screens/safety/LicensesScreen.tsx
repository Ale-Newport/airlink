import React from 'react';
import { Linking } from 'react-native';
import { THIRD_PARTY, brand, siteUrl } from '@airlink/config';
import { Gap, Label, Screen, SectionHeading } from '../../ui/index.js';
import { Group, NavRow } from '../you/shared.js';

/**
 * AirLink's own licence and every open-source package that ships inside the
 * app, generated from the lockfile by `pnpm licenses` so the list cannot drift
 * from what is actually bundled.
 */
export function LicensesScreen(): React.JSX.Element {
  return (
    <Screen scroll safeTop={false}>
      <Gap size="md" />
      <SectionHeading>{brand.name}</SectionHeading>
      <Group>
        <NavRow
          title="MIT License"
          subtitle="Code, artwork and games written for AirLink"
          onPress={() => void Linking.openURL(siteUrl('/licenses/')).catch(() => undefined)}
        />
      </Group>
      <Gap size="lg" />
      <SectionHeading>Open-source software</SectionHeading>
      {THIRD_PARTY.length === 0 ? (
        <Label variant="footnote" tone="secondary">
          The full list is published at {siteUrl('/licenses/')}.
        </Label>
      ) : (
        <Group>
          {THIRD_PARTY.map((item) => (
            <NavRow
              key={`${item.name}@${item.version}`}
              title={item.name}
              subtitle={`${item.version} · ${item.license}`}
              {...(item.url ? { onPress: () => void Linking.openURL(item.url).catch(() => undefined) } : {})}
            />
          ))}
        </Group>
      )}
    </Screen>
  );
}
