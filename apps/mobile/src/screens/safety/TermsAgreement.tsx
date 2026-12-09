import React from 'react';
import { View } from 'react-native';
import type { LegalDocId } from '@airlink/config';
import { Card, Gap, Label, useTheme } from '../../ui/index.js';
import { NavRow, Group, Chevron } from '../you/shared.js';
import { safetyCopy } from '../../safety/copy.js';
import { Checkbox } from './Checkbox.js';
import { legalTitle } from './LegalScreens.js';

export interface TermsChoices {
  agreed: boolean;
}

/**
 * The rules, the full texts one tap away, and an explicit, unticked agreement.
 * Shown as an onboarding step and, when the terms change, as a gate before the
 * app.
 */
export function TermsAgreement({
  choices,
  onChange,
  onOpen,
  lead,
}: {
  choices: TermsChoices;
  onChange: (next: TermsChoices) => void;
  onOpen: (doc: LegalDocId) => void;
  lead: string;
}): React.JSX.Element {
  const theme = useTheme();
  return (
    <View>
      <Label variant="body" tone="secondary">
        {lead}
      </Label>
      <Gap size="lg" />
      <Card>
        {safetyCopy.terms.rules.map((rule) => (
          <View key={rule} style={{ flexDirection: 'row', gap: theme.spacing.sm, paddingVertical: theme.spacing.xs }}>
            <Label variant="body" tone="accent" accessibilityLabel="">
              •
            </Label>
            <Label variant="body" style={{ flex: 1 }}>
              {rule}
            </Label>
          </View>
        ))}
      </Card>
      <Gap size="lg" />
      <Group>
        {(['terms', 'community', 'privacy'] as const).map((doc) => (
          <NavRow key={doc} title={legalTitle(doc)} right={<Chevron />} onPress={() => onOpen(doc)} />
        ))}
      </Group>
      <Gap size="lg" />
      <Checkbox
        checked={choices.agreed}
        onChange={(agreed) => onChange({ ...choices, agreed })}
        label={safetyCopy.terms.agree}
        hint={safetyCopy.terms.agreeHint}
      />
    </View>
  );
}
