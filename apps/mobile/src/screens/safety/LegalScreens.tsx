import React from 'react';
import { Linking, NativeModules, Platform, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { LEGAL, legalLanguageFor, siteUrl, type LegalDocId, type LegalDocument } from '@airlink/config';
import { Gap, Label, Screen, useTheme } from '../../ui/index.js';
import type { RootStackParams } from '../../navigation/routes.js';

/** The device language, for choosing between the English and Spanish texts. */
export function deviceLocale(): string {
  try {
    if (Platform.OS === 'ios') {
      const settings = NativeModules.SettingsManager?.settings as { AppleLocale?: string; AppleLanguages?: string[] } | undefined;
      return settings?.AppleLanguages?.[0] ?? settings?.AppleLocale ?? 'en';
    }
    return (NativeModules.I18nManager?.localeIdentifier as string | undefined) ?? 'en';
  } catch {
    return 'en';
  }
}

export function legalDocument(id: LegalDocId): LegalDocument {
  return LEGAL[legalLanguageFor(deviceLocale())][id];
}

const LINK = /\[([^\]]+)\]\(([^)]+)\)/g;

/** A paragraph with [text](url) links made tappable. */
function RichText({ text }: { text: string }): React.JSX.Element {
  const theme = useTheme();
  const parts: React.ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(LINK)) {
    const index = match.index ?? 0;
    if (index > last) parts.push(text.slice(last, index));
    const [, label, url] = match;
    parts.push(
      <Text
        key={index}
        accessibilityRole="link"
        onPress={() => void Linking.openURL(url as string).catch(() => undefined)}
        style={{ color: theme.colors.accent, textDecorationLine: 'underline' }}
      >
        {label}
      </Text>,
    );
    last = index + match[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return (
    <Text style={[theme.typography.body, { color: theme.colors.text }]}>{parts}</Text>
  );
}

/** Renders a legal document: headings, paragraphs and bullets. Works offline. */
export function LegalBody({ doc }: { doc: LegalDocument }): React.JSX.Element {
  const theme = useTheme();
  const updated = new Date(`${doc.updated}T00:00:00Z`).toLocaleDateString(doc.lang === 'es' ? 'es-ES' : undefined, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
  return (
    <View>
      <Label variant="callout" tone="secondary">
        {doc.summary}
      </Label>
      <Gap size="xs" />
      <Label variant="footnote" tone="tertiary">
        {doc.lang === 'es' ? `Actualizado: ${updated}` : `Updated ${updated}`}
      </Label>
      {doc.sections.map((section) => (
        <View key={section.heading} style={{ marginTop: theme.spacing.xl }}>
          <Label variant="headline" accessibilityRole="header">
            {section.heading}
          </Label>
          {section.body.map((paragraph, i) =>
            paragraph.startsWith('- ') ? (
              <View key={i} style={{ flexDirection: 'row', gap: theme.spacing.sm, marginTop: theme.spacing.sm }}>
                <Label variant="body" tone="secondary" accessibilityLabel="">
                  •
                </Label>
                <View style={{ flex: 1 }}>
                  <RichText text={paragraph.slice(2)} />
                </View>
              </View>
            ) : (
              <View key={i} style={{ marginTop: theme.spacing.sm }}>
                <RichText text={paragraph} />
              </View>
            ),
          )}
        </View>
      ))}
      <Gap size="xl" />
      <Label variant="footnote" tone="tertiary">
        {siteUrl(doc.id === 'community' ? 'community-guidelines/' : `${doc.id}/`)}
      </Label>
    </View>
  );
}

export function LegalScreen({ route }: NativeStackScreenProps<RootStackParams, 'Legal'>): React.JSX.Element {
  const doc = legalDocument(route.params.doc);
  return (
    <Screen scroll safeTop={false}>
      <Gap size="md" />
      <LegalBody doc={doc} />
    </Screen>
  );
}

export function legalTitle(id: LegalDocId): string {
  return legalDocument(id).title;
}
