import React, { useCallback, useState } from 'react';
import { Alert, Linking } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { brand, siteUrl } from '@airlink/config';
import { Gap, Label, SectionHeading, haptic } from '../../ui/index.js';
import type { AirLinkClient } from '../../client/AirLinkClient.js';
import type { RootStackParams } from '../../navigation/routes.js';
import { AppPhase, useAppStore } from '../../state/index.js';
import { useSafety } from '../../safety/useSafety.js';
import { legalTitle } from '../safety/LegalScreens.js';
import { readAppearance, setAppearance, type AppearanceMode } from '../../settings/appearance.js';
import { eraseStoredFiles } from '../share/fileStore.js';
import { APP_BUILD, APP_VERSION } from '../../appInfo.js';
import { Chevron, Group, NavRow, friendlyCode } from './shared.js';

/**
 * Everything in Settings beyond the profile, notifications and history.
 *
 * Each row is something real: a switch here changes what the app does, a link
 * opens a page that exists, and nothing is offered that this build cannot do.
 */
export const settingsCopy = {
  appearanceSection: 'APPEARANCE',
  appearance: { system: 'Automatic', light: 'Light', dark: 'Dark' } satisfies Record<AppearanceMode, string>,
  appearanceHint: 'Automatic follows the setting in iOS.',
  privacySection: 'PRIVACY',
  nothingCollected: 'AirLink has no analytics, no crash reporting, no ads and no tracking.',
  safetySection: 'SAFETY',
  blockedUsers: 'Blocked Users',
  myReports: 'My Reports',
  pending: (n: number): string => `${n} waiting to send`,
  reportProblem: 'Report a Problem',
  legalSection: 'LEGAL',
  acknowledgements: 'Acknowledgements',
  dataSection: 'YOUR DATA',
  airlinkId: 'Your AirLink ID',
  deleteAll: 'Delete All Data on This Phone',
  deleteAllTitle: 'Delete everything?',
  deleteAllBody:
    'This deletes your profile, your AirLink ID, friends, blocked users, messages, files, games and settings from this phone, and any reports that have not been sent yet. It cannot be undone. Reports already received by AirLink are kept by the moderation team as described in the Privacy Policy; email us to have them deleted.',
  deleteAllConfirm: 'Delete Everything',
  deleteFailed: 'Not everything could be deleted. Try again, or delete the app.',
  dataHint: 'There is no AirLink account. Everything you see in the app lives only on this phone.',
  supportSection: 'SUPPORT',
  help: 'Help & FAQ',
  contact: 'Contact Support',
  website: 'AirLink Website',
  aboutVersion: 'Version',
} as const;

function open(url: string): void {
  void Linking.openURL(url).catch(() => undefined);
}

export function SettingsSections({ client }: { client: AirLinkClient }): React.JSX.Element {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParams>>();
  const safety = useSafety();
  const peerId = client.profile?.peerId ?? null;
  const [mode, setMode] = useState<AppearanceMode>(() => readAppearance(client.db.settings));
  const pending = safety.pendingCount();

  const chooseMode = useCallback(
    (next: AppearanceMode) => {
      haptic('selection');
      setMode(next);
      setAppearance(client.db.settings, next);
    },
    [client],
  );

  const eraseAll = useCallback(() => {
    Alert.alert(settingsCopy.deleteAllTitle, settingsCopy.deleteAllBody, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: settingsCopy.deleteAllConfirm,
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              safety.stop();
              await client.eraseEverything();
              await eraseStoredFiles();
              haptic('warning');
              const store = useAppStore.getState();
              store.setPeers([]);
              store.setProfile(null);
              store.setPhase(AppPhase.ONBOARDING);
              navigation.reset({ index: 0, routes: [{ name: 'Onboarding' }] });
            } catch {
              Alert.alert(settingsCopy.deleteFailed);
            }
          })();
        },
      },
    ]);
  }, [client, navigation, safety]);

  return (
    <>
      <Gap size="xl" />
      <SectionHeading>{settingsCopy.appearanceSection}</SectionHeading>
      <Group>
        {(['system', 'light', 'dark'] as const).map((option) => (
          <NavRow
            key={option}
            title={settingsCopy.appearance[option]}
            right={
              mode === option ? (
                <Label variant="headline" tone="accent" accessibilityLabel="">
                  ✓
                </Label>
              ) : undefined
            }
            accessibilityHint={mode === option ? 'Selected' : undefined}
            onPress={() => chooseMode(option)}
          />
        ))}
      </Group>
      <Gap size="xs" />
      <Label variant="caption" tone="tertiary">
        {settingsCopy.appearanceHint}
      </Label>

      <Gap size="xl" />
      <SectionHeading>{settingsCopy.privacySection}</SectionHeading>
      <Label variant="footnote" tone="secondary">
        {settingsCopy.nothingCollected}
      </Label>
      <Gap size="sm" />
      <Group>
        <NavRow title={legalTitle('privacy')} right={<Chevron />} onPress={() => navigation.navigate('Legal', { doc: 'privacy' })} />
      </Group>

      <Gap size="xl" />
      <SectionHeading>{settingsCopy.safetySection}</SectionHeading>
      <Group>
        <NavRow
          title={settingsCopy.blockedUsers}
          right={<Chevron />}
          onPress={() => navigation.navigate('BlockedUsers')}
        />
        <NavRow
          title={settingsCopy.myReports}
          {...(pending > 0 ? { subtitle: settingsCopy.pending(pending) } : {})}
          right={<Chevron />}
          onPress={() => navigation.navigate('MyReports')}
        />
        <NavRow
          title={legalTitle('community')}
          right={<Chevron />}
          onPress={() => navigation.navigate('Legal', { doc: 'community' })}
        />
        <NavRow
          title={settingsCopy.reportProblem}
          right={<Chevron />}
          onPress={() =>
            open(
              `mailto:${brand.supportEmail}?subject=${encodeURIComponent(`${brand.name} ${APP_VERSION} (${APP_BUILD}) problem`)}`,
            )
          }
        />
      </Group>

      <Gap size="xl" />
      <SectionHeading>{settingsCopy.legalSection}</SectionHeading>
      <Group>
        <NavRow title={legalTitle('terms')} right={<Chevron />} onPress={() => navigation.navigate('Legal', { doc: 'terms' })} />
        <NavRow title={legalTitle('privacy')} right={<Chevron />} onPress={() => navigation.navigate('Legal', { doc: 'privacy' })} />
        <NavRow title={settingsCopy.acknowledgements} right={<Chevron />} onPress={() => navigation.navigate('Licenses')} />
      </Group>

      <Gap size="xl" />
      <SectionHeading>{settingsCopy.dataSection}</SectionHeading>
      <Group>
        <NavRow
          title={settingsCopy.airlinkId}
          right={
            <Label variant="footnote" tone="tertiary">
              {friendlyCode(peerId)}
            </Label>
          }
        />
        <NavRow title={settingsCopy.deleteAll} destructive onPress={eraseAll} />
      </Group>
      <Gap size="xs" />
      <Label variant="caption" tone="tertiary">
        {settingsCopy.dataHint}
      </Label>

      <Gap size="xl" />
      <SectionHeading>{settingsCopy.supportSection}</SectionHeading>
      <Group>
        <NavRow title={settingsCopy.help} right={<Chevron />} onPress={() => open(siteUrl('/support/'))} />
        <NavRow title={settingsCopy.contact} right={<Chevron />} onPress={() => open(`mailto:${brand.supportEmail}`)} />
        <NavRow title={settingsCopy.website} right={<Chevron />} onPress={() => open(siteUrl('/'))} />
      </Group>
    </>
  );
}
