import React, { useState } from 'react';
import { View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Button, Gap, Label, Screen, haptic } from '../../ui/index.js';
import { useClient, enterApp } from '../../client/ClientProvider.js';
import { safetyCenterFor } from '../../safety/safetyCenter.js';
import { safetyCopy } from '../../safety/copy.js';
import { setAnalyticsEnabled } from '../../telemetry/analytics.js';
import { setDiagnosticsEnabled } from '../../telemetry/diagnostics.js';
import type { RootStackParams } from '../../navigation/routes.js';
import { TermsAgreement, type TermsChoices } from './TermsAgreement.js';

/**
 * The current Terms of Use, for someone who set AirLink up before they existed
 * or before they last changed. Nothing social starts - not even the radios -
 * until they are accepted.
 */
export function TermsGateScreen(): React.JSX.Element {
  const client = useClient();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParams>>();
  const [choices, setChoices] = useState<TermsChoices>({ agreed: false, analytics: false, diagnostics: false });
  const [busy, setBusy] = useState(false);

  const accept = async (): Promise<void> => {
    if (!choices.agreed || busy) return;
    setBusy(true);
    if (choices.diagnostics) setDiagnosticsEnabled(true);
    if (choices.analytics) setAnalyticsEnabled(true);
    safetyCenterFor(client).acceptTerms();
    haptic('success');
    navigation.reset({ index: 0, routes: [{ name: 'Tabs' }] });
    await enterApp(client).catch(() => undefined);
  };

  return (
    <Screen scroll>
      <Gap size="lg" />
      <Label variant="largeTitle" accessibilityRole="header">
        {safetyCopy.terms.gateTitle}
      </Label>
      <Gap size="md" />
      <TermsAgreement
        lead={safetyCopy.terms.gateLead}
        choices={choices}
        onChange={setChoices}
        onOpen={(doc) => navigation.navigate('Legal', { doc })}
      />
      <Gap size="xl" />
      <View>
        <Button
          title={safetyCopy.terms.continue}
          onPress={() => void accept()}
          loading={busy}
          disabled={!choices.agreed}
          disabledReason={safetyCopy.terms.mustAgree}
        />
      </View>
    </Screen>
  );
}
