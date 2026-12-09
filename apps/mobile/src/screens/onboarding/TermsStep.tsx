import React from 'react';
import { ScrollView } from 'react-native';
import type { LegalDocId } from '@airlink/config';
import { Gap, Label, useReadableInset, useTheme } from '../../ui/index.js';
import { safetyCopy } from '../../safety/copy.js';
import { TermsAgreement, type TermsChoices } from '../safety/TermsAgreement.js';

/** The rules, accepted explicitly before anything can reach another person. */
export function TermsStep({
  width,
  choices,
  onChange,
  onOpen,
}: {
  width: number;
  choices: TermsChoices;
  onChange: (next: TermsChoices) => void;
  onOpen: (doc: LegalDocId) => void;
}): React.JSX.Element {
  const theme = useTheme();
  const inset = useReadableInset(theme.spacing.lg);
  return (
    <ScrollView
      style={{ width }}
      contentContainerStyle={{ paddingHorizontal: inset, paddingVertical: theme.spacing.lg }}
      showsVerticalScrollIndicator={false}
    >
      <Label variant="title" accessibilityRole="header">
        {safetyCopy.terms.title}
      </Label>
      <Gap size="md" />
      <TermsAgreement lead={safetyCopy.terms.lead} choices={choices} onChange={onChange} onOpen={onOpen} />
    </ScrollView>
  );
}
