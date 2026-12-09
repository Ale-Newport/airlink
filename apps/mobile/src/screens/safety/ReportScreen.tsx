import React, { useState } from 'react';
import { Alert, Linking, Pressable, Switch, TextInput, View, type TextStyle } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { REPORT_CATEGORIES, REPORT_LIMITS, type ReportCategory } from '@airlink/core';
import { brand, strings } from '@airlink/config';
import { Button, Card, Gap, Label, Screen, SectionHeading, haptic, useTheme } from '../../ui/index.js';
import { Group } from '../you/shared.js';
import type { RootStackParams } from '../../navigation/routes.js';
import { useSafety } from '../../safety/useSafety.js';
import { safetyCopy } from '../../safety/copy.js';
import type { StoredReport } from '../../safety/safetyCenter.js';

/**
 * Reporting a person or something they sent.
 *
 * A category is required and nothing else is. What will be sent is shown
 * before it is sent, so nobody is surprised by what leaves their phone. The
 * confirmation says exactly what happened - received, or saved until there is
 * internet - and never claims more.
 */
export function ReportScreen({ route, navigation }: NativeStackScreenProps<RootStackParams, 'Report'>): React.JSX.Element {
  const theme = useTheme();
  const safety = useSafety();
  const { peerId, name, peerKey, content } = route.params;
  const [category, setCategory] = useState<ReportCategory | null>(null);
  const [details, setDetails] = useState('');
  const [alsoBlock, setAlsoBlock] = useState(!safety.isRefused(peerId));
  const alreadyBlocked = safety.isRefused(peerId);

  const submit = (): void => {
    if (!category) return;
    const stored = safety.report({
      subjectPeerId: peerId,
      subjectName: name,
      category,
      ...(details.trim() ? { description: details } : {}),
      ...(content ? { content } : {}),
    });
    if (alsoBlock && !alreadyBlocked) safety.block(peerId, name, peerKey);
    haptic('success');
    navigation.goBack();
    // Give the delivery attempt a moment, then say truthfully where it stands.
    setTimeout(() => announce(safety.reports().find((r) => r.reference === stored.reference) ?? stored, safety.backendConfigured), 900);
  };

  return (
    <Screen scroll safeTop={false}>
      <Gap size="md" />
      <SectionHeading>{safetyCopy.report.whatHappened}</SectionHeading>
      <Group>
        {REPORT_CATEGORIES.map((option) => {
          const selected = category === option;
          return (
            <Pressable
              key={option}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              accessibilityLabel={safetyCopy.report.categories[option]}
              onPress={() => {
                haptic('selection');
                setCategory(option);
              }}
              style={({ pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                minHeight: 48,
                paddingVertical: theme.spacing.sm,
                opacity: pressed ? 0.7 : 1,
              })}
            >
              <Label variant="body" style={{ flex: 1 }}>
                {safetyCopy.report.categories[option]}
              </Label>
              {selected ? (
                <Label variant="headline" tone="accent" accessibilityLabel="">
                  ✓
                </Label>
              ) : null}
            </Pressable>
          );
        })}
      </Group>

      <Gap size="lg" />
      <SectionHeading>{safetyCopy.report.detailsLabel}</SectionHeading>
      <TextInput
        accessibilityLabel={safetyCopy.report.detailsLabel}
        value={details}
        onChangeText={setDetails}
        placeholder={safetyCopy.report.detailsPlaceholder}
        placeholderTextColor={theme.colors.textTertiary}
        multiline
        maxLength={REPORT_LIMITS.description}
        textAlignVertical="top"
        style={[
          theme.typography.body as TextStyle,
          {
            color: theme.colors.text,
            backgroundColor: theme.colors.surface,
            borderRadius: theme.radius.md,
            padding: theme.spacing.md,
            minHeight: 110,
          },
        ]}
      />
      <Label variant="caption" tone="tertiary" align="right" style={{ marginTop: theme.spacing.xs }}>
        {`${[...details].length}/${REPORT_LIMITS.description}`}
      </Label>

      <Gap size="lg" />
      <SectionHeading>{safetyCopy.report.evidence}</SectionHeading>
      <Card>
        <Label variant="footnote" tone="secondary">
          {name}
        </Label>
        <Gap size="xs" />
        {content?.text ? (
          <Label variant="body">{`“${content.text}”`}</Label>
        ) : (
          <Label variant="footnote" tone="secondary">
            {safetyCopy.report.evidenceNone}
          </Label>
        )}
      </Card>

      {alreadyBlocked ? null : (
        <>
          <Gap size="lg" />
          <Card>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md, minHeight: 44 }}>
              <View style={{ flex: 1 }}>
                <Label variant="body">{safetyCopy.report.alsoBlock(name)}</Label>
                <Label variant="footnote" tone="secondary">
                  {safetyCopy.report.alsoBlockHint}
                </Label>
              </View>
              <Switch
                value={alsoBlock}
                onValueChange={setAlsoBlock}
                accessibilityLabel={safetyCopy.report.alsoBlock(name)}
                trackColor={{ false: theme.colors.separator, true: theme.colors.accent }}
              />
            </View>
          </Card>
        </>
      )}

      <Gap size="xl" />
      <Button title={safetyCopy.report.submit} onPress={submit} disabled={!category} disabledReason={safetyCopy.report.whatHappened} />
      <Gap size="sm" />
      <Label variant="footnote" tone="tertiary" align="center">
        {safety.backendConfigured ? safetyCopy.report.offlineNote : safetyCopy.report.notConfigured}
      </Label>
    </Screen>
  );
}

/** The honest confirmation: received, or saved until there is internet. */
export function announce(report: StoredReport, backendConfigured: boolean): void {
  const received = report.status === 'received';
  const buttons: { text: string; style?: 'cancel'; onPress?: () => void }[] = [{ text: strings.common.done, style: 'cancel' }];
  if (!received) buttons.unshift({ text: safetyCopy.report.emailReport, onPress: () => emailReport(report) });
  Alert.alert(
    safetyCopy.report.sentTitle,
    received
      ? safetyCopy.report.sentBodyReceived(report.reference)
      : backendConfigured
        ? safetyCopy.report.sentBodyPending(report.reference)
        : `${safetyCopy.report.sentBodyPending(report.reference)}\n\n${safetyCopy.report.notConfigured}`,
    buttons,
  );
}

/** A mail draft the person sends themselves, with the evidence they chose to report. */
export function emailReport(report: StoredReport): void {
  const lines = [
    `Reference: ${report.reference}`,
    `Category: ${report.category}`,
    `Reported AirLink ID: ${report.subjectPeerId}`,
    `Reported name: ${report.subjectName}`,
    report.body?.description ? `Details: ${report.body.description}` : '',
    report.body?.content?.text ? `Reported content: ${report.body.content.text}` : '',
    `Created: ${new Date(report.createdAt).toISOString()}`,
  ].filter(Boolean);
  const url = `mailto:${brand.supportEmail}?subject=${encodeURIComponent(safetyCopy.report.emailSubject(report.reference))}&body=${encodeURIComponent(lines.join('\n'))}`;
  void Linking.openURL(url).catch(() => undefined);
}
