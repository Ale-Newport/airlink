import React from 'react';
import { Pressable, View } from 'react-native';
import { Label, haptic, useTheme } from '../../ui/index.js';

/**
 * A checkbox that starts unticked and says what it is to VoiceOver, Voice
 * Control and Switch Control. The whole row is the target, at least 44pt tall.
 */
export function Checkbox({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  hint?: string;
}): React.JSX.Element {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      accessibilityLabel={label}
      {...(hint ? { accessibilityHint: hint } : {})}
      onPress={() => {
        haptic('selection');
        onChange(!checked);
      }}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: theme.spacing.md,
        paddingVertical: theme.spacing.sm,
        minHeight: 44,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <View
        style={{
          width: 26,
          height: 26,
          marginTop: 1,
          borderRadius: 7,
          borderWidth: 2,
          borderColor: checked ? theme.colors.accent : theme.colors.textTertiary,
          backgroundColor: checked ? theme.colors.accent : 'transparent',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {checked ? (
          <Label variant="footnote" tone="onAccent" style={{ fontWeight: '800' }}>
            ✓
          </Label>
        ) : null}
      </View>
      <View style={{ flex: 1 }}>
        <Label variant="body">{label}</Label>
        {hint ? (
          <Label variant="footnote" tone="secondary">
            {hint}
          </Label>
        ) : null}
      </View>
    </Pressable>
  );
}
