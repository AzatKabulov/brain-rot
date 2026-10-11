/** Plain building blocks for the Phase 1 dev screens. The real design system arrives in Phase 6. */
import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

export const devColors = {
  background: '#FFF8FB',
  card: '#FFFFFF',
  ink: '#3B2340',
  dim: '#8A7A8C',
  accent: '#E8578A',
  good: '#2E9E62',
  warn: '#C9822B',
  bad: '#C2414B',
  line: '#F1E4EA',
};

export function DevScreen({ children }: { children: ReactNode }) {
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      {children}
    </ScrollView>
  );
}

export function Card({
  title,
  children,
  style,
}: {
  title?: string;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.card, style]}>
      {title ? <Text style={styles.cardTitle}>{title}</Text> : null}
      {children}
    </View>
  );
}

export function Body({ children, dim }: { children: ReactNode; dim?: boolean }) {
  return <Text style={[styles.body, dim && styles.dim]}>{children}</Text>;
}

export function Mono({ children }: { children: ReactNode }) {
  return <Text style={styles.mono}>{children}</Text>;
}

export function Button({
  label,
  onPress,
  disabled,
  tone = 'primary',
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  tone?: 'primary' | 'plain';
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.button,
        tone === 'plain' && styles.buttonPlain,
        (pressed || disabled) && { opacity: disabled ? 0.4 : 0.75 },
      ]}>
      <Text style={[styles.buttonLabel, tone === 'plain' && styles.buttonLabelPlain]}>{label}</Text>
    </Pressable>
  );
}

export function Row({ children }: { children: ReactNode }) {
  return <View style={styles.row}>{children}</View>;
}

export function Pill({ label, tone }: { label: string; tone: 'good' | 'warn' | 'bad' | 'dim' }) {
  const color = tone === 'dim' ? devColors.dim : devColors[tone];
  return (
    <View style={[styles.pill, { borderColor: color }]}>
      <Text style={[styles.pillLabel, { color }]}>{label}</Text>
    </View>
  );
}

export const formatTime = (ms: number) =>
  new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

export const formatDuration = (ms: number) => {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: devColors.background },
  content: { padding: 16, gap: 12, paddingBottom: 48 },
  card: {
    backgroundColor: devColors.card,
    borderRadius: 16,
    padding: 14,
    gap: 8,
    borderWidth: 1,
    borderColor: devColors.line,
  },
  cardTitle: { fontSize: 16, fontWeight: '700', color: devColors.ink },
  body: { fontSize: 14, lineHeight: 20, color: devColors.ink },
  dim: { color: devColors.dim },
  mono: { fontFamily: 'monospace', fontSize: 12, lineHeight: 17, color: devColors.ink },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  button: {
    backgroundColor: devColors.accent,
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 14,
    minHeight: 44,
    justifyContent: 'center',
  },
  buttonPlain: { backgroundColor: 'transparent', borderWidth: 1, borderColor: devColors.accent },
  buttonLabel: { color: '#FFFFFF', fontWeight: '700', fontSize: 14 },
  buttonLabelPlain: { color: devColors.accent },
  pill: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 },
  pillLabel: { fontSize: 12, fontWeight: '700' },
});
