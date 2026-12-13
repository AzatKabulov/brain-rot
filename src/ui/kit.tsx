/**
 * The product UI kit: warm, rounded, and readable. Every color, size, and radius comes from `theme.ts`; screens
 * compose these pieces and do not invent their own. Targets are at least 44 points, text scales with the system
 * setting, and color is never the only carrier of meaning.
 */
import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text as NativeText,
  TextInput,
  useWindowDimensions,
  View,
  type StyleProp,
  type TextInputProps,
  type TextProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useFontsLoaded } from './fonts';
import {
  color,
  elevation,
  font,
  columnsFor,
  ICONS,
  maxFontScale,
  maxNumeralScale,
  MIN_TARGET,
  radius,
  space,
  type,
  type IconName,
  type TypeRole,
  type Weight,
} from './theme';

/** How many columns of small tiles fit at the phone's current text size (see `columnsFor`). */
export function useColumns(normal = 3): number {
  return columnsFor(useWindowDimensions().fontScale, normal);
}

/** Kept for the screens written before the tokens existed: the same names, now pointing at the tokens. */
export const theme = {
  bg: color.bg,
  card: color.surface,
  ink: color.ink,
  dim: color.inkSoft,
  line: color.line,
  accent: color.accent,
  accentStrong: color.accentStrong,
  accentSoft: color.accentSoft,
  good: color.good,
  goodSoft: color.goodSoft,
  warn: color.warn,
  warnSoft: color.warnSoft,
  bad: color.bad,
  overlay: color.overlay,
} as const;

// ---------------------------------------------------------------------------------------------------- text

const FAMILY: Record<Weight, string> = {
  '400': font.regular,
  '600': font.semibold,
  '700': font.bold,
  '800': font.extrabold,
};

function weightOf(value: TextStyle['fontWeight']): Weight {
  switch (value) {
    case '800':
    case '900':
      return '800';
    case 'bold':
    case '700':
      return '700';
    case '600':
      return '600';
    default:
      return '400';
  }
}

/**
 * The app's text. Custom fonts have one file per weight, so `fontWeight` in a style is turned into the matching
 * family here (and passed through untouched if the fonts did not load). Text may grow with the system setting.
 */
export function Text({ style, ...props }: TextProps) {
  const loaded = useFontsLoaded();
  const flat = StyleSheet.flatten(style) ?? {};
  const resolved: TextStyle = loaded
    ? { ...flat, fontFamily: FAMILY[weightOf(flat.fontWeight)], fontWeight: undefined }
    : flat;
  return <NativeText maxFontSizeMultiplier={maxFontScale} {...props} style={resolved} />;
}

const role = (r: TypeRole): TextStyle => ({
  fontSize: type[r].size,
  lineHeight: type[r].line,
  fontWeight: type[r].weight,
  color: color.ink,
});

export function Hero({ children, style, ...rest }: TextProps) {
  return (
    <Text accessibilityRole="header" {...rest} style={[role('hero'), style]}>
      {children}
    </Text>
  );
}

export function Title({ children, style, ...rest }: TextProps) {
  return (
    <Text accessibilityRole="header" {...rest} style={[role('title'), style]}>
      {children}
    </Text>
  );
}

export function Heading({ children, style, ...rest }: TextProps) {
  return (
    <Text accessibilityRole="header" {...rest} style={[role('heading'), style]}>
      {children}
    </Text>
  );
}

/** A card heading with a small icon in front. The icon is decoration; the words name the section. */
export function SectionTitle({ icon, children }: { icon: IconName; children: ReactNode }) {
  return (
    <Row gap={8}>
      <Icon name={icon} size={22} tint={color.accentStrong} />
      <Heading style={{ flex: 1 }}>{children}</Heading>
    </Row>
  );
}

export function Body({ children, dim, style, ...rest }: TextProps & { dim?: boolean }) {
  return (
    <Text {...rest} style={[role('body'), dim && { color: color.inkSoft }, style]}>
      {children}
    </Text>
  );
}

export function Small({ children, style, ...rest }: TextProps) {
  return (
    <Text {...rest} style={[role('small'), { color: color.inkSoft }, style]}>
      {children}
    </Text>
  );
}

/** A small uppercase label above a group of things. */
export function Eyebrow({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) {
  return (
    <Text
      style={[
        { fontSize: type.caption.size, lineHeight: type.caption.line, fontWeight: '800', letterSpacing: 0.9, color: color.accentStrong },
        style,
      ]}>
      {typeof children === 'string' ? children.toUpperCase() : children}
    </Text>
  );
}

/** A big number (the timer, coins). Scales less than body text, because it already fills its space. */
export function Numeral({
  children,
  tone = 'ink',
  size = type.numeral.size,
  style,
  accessibilityLabel,
}: {
  children: ReactNode;
  tone?: 'ink' | 'accent' | 'dim';
  size?: number;
  style?: StyleProp<TextStyle>;
  accessibilityLabel?: string;
}) {
  const fill = tone === 'accent' ? color.accent : tone === 'dim' ? color.inkSoft : color.ink;
  return (
    <Text
      accessibilityLabel={accessibilityLabel}
      maxFontSizeMultiplier={maxNumeralScale}
      style={[{ fontSize: size, lineHeight: Math.round(size * 1.14), fontWeight: '800', color: fill, fontVariant: ['tabular-nums'] }, style]}>
      {children}
    </Text>
  );
}

// ---------------------------------------------------------------------------------------------------- icons

/** A Material Symbols icon. Decorative: it is hidden from screen readers, so always pair it with text or a label. */
export function Icon({
  name,
  size = 24,
  tint = color.ink,
  style,
}: {
  name: IconName;
  size?: number;
  tint?: string;
  style?: StyleProp<TextStyle>;
}) {
  const loaded = useFontsLoaded();
  if (!loaded) return <View style={{ width: size, height: size }} />;
  return (
    <NativeText
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      allowFontScaling={false}
      style={[
        { fontFamily: font.icon, fontSize: size, lineHeight: size, width: size, height: size, textAlign: 'center', color: tint },
        style,
      ]}>
      {ICONS[name]}
    </NativeText>
  );
}

/** A round icon-only button with a proper touch target and a spoken label. */
export function IconButton({
  icon,
  label,
  onPress,
  tint = color.inkSoft,
  size = 24,
  filled,
  disabled,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  tint?: string;
  size?: number;
  filled?: boolean;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      hitSlop={4}
      onPress={onPress}
      style={({ pressed }) => [
        {
          width: MIN_TARGET,
          height: MIN_TARGET,
          borderRadius: MIN_TARGET / 2,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: filled ? color.accentSoft : 'transparent',
        },
        disabled && { opacity: 0.4 },
        pressed && { opacity: 0.7 },
      ]}>
      <Icon name={icon} size={size} tint={tint} />
    </Pressable>
  );
}

// ---------------------------------------------------------------------------------------------------- layout

export function Screen({ children, contentStyle }: { children: ReactNode; contentStyle?: StyleProp<ViewStyle> }) {
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[
        { paddingTop: insets.top + space.sm, paddingBottom: insets.bottom + space.xxl + space.sm, paddingHorizontal: space.lg, gap: 14 },
        contentStyle,
      ]}
      keyboardShouldPersistTaps="handled">
      {children}
    </ScrollView>
  );
}

type CardTone = 'default' | 'tint' | 'warn' | 'good' | 'bad' | 'flat';

const CARD_TONE: Record<CardTone, ViewStyle> = {
  default: { backgroundColor: color.surface },
  tint: { backgroundColor: color.tint },
  warn: { backgroundColor: color.warnSoft, borderColor: color.warnSoft },
  good: { backgroundColor: color.goodSoft, borderColor: color.goodSoft },
  bad: { backgroundColor: color.badSoft, borderColor: color.badSoft },
  flat: { backgroundColor: color.surface },
};

export function Card({
  children,
  style,
  tone = 'default',
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  tone?: CardTone;
}) {
  return <View style={[styles.card, tone !== 'flat' && elevation.card, CARD_TONE[tone], style]}>{children}</View>;
}

export function Row({
  children,
  gap = 10,
  style,
}: {
  children: ReactNode;
  gap?: number;
  style?: StyleProp<ViewStyle>;
}) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center', gap }, style]}>{children}</View>;
}

export function Divider() {
  return <View style={styles.divider} />;
}

// ---------------------------------------------------------------------------------------------------- controls

type ButtonTone = 'primary' | 'secondary' | 'ghost' | 'danger';

export function Button({
  label,
  onPress,
  tone = 'primary',
  disabled,
  loading,
  style,
  icon,
}: {
  label: string;
  onPress: () => void;
  tone?: ButtonTone;
  disabled?: boolean;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
  icon?: IconName;
}) {
  const inactive = disabled || loading;
  const labelColor = buttonLabelColor[tone];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!inactive, busy: !!loading }}
      onPress={onPress}
      disabled={inactive}
      style={({ pressed }) => [
        styles.button,
        buttonTone[tone],
        inactive && { opacity: 0.45 },
        pressed && { opacity: 0.85, transform: [{ scale: 0.985 }] },
        style,
      ]}>
      {loading ? (
        <ActivityIndicator color={labelColor} />
      ) : (
        <Row gap={8} style={{ justifyContent: 'center' }}>
          {icon ? <Icon name={icon} size={20} tint={labelColor} /> : null}
          <Text style={{ fontSize: type.label.size, lineHeight: type.label.line, fontWeight: '700', color: labelColor }}>{label}</Text>
        </Row>
      )}
    </Pressable>
  );
}

export function Chip({
  label,
  selected,
  onPress,
  icon,
}: {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  icon?: IconName;
}) {
  const fg = selected ? color.white : color.ink;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: !!selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        selected && { backgroundColor: color.accentStrong, borderColor: color.accentStrong },
        pressed && { opacity: 0.8 },
      ]}>
      <Row gap={6}>
        {icon ? <Icon name={icon} size={18} tint={fg} /> : null}
        <Text style={{ fontSize: 15, lineHeight: 20, fontWeight: '700', color: fg }}>{label}</Text>
      </Row>
    </Pressable>
  );
}

type PillTone = 'dim' | 'good' | 'warn' | 'bad' | 'accent';

const PILL: Record<PillTone, { fg: string; bg: string }> = {
  dim: { fg: color.inkSoft, bg: color.track },
  good: { fg: color.good, bg: color.goodSoft },
  warn: { fg: color.warn, bg: color.warnSoft },
  bad: { fg: color.bad, bg: color.badSoft },
  accent: { fg: color.accentStrong, bg: color.accentSoft },
};

/** A short status label. The words carry the meaning; the tone and icon only help. */
export function Pill({ label, tone = 'dim', icon }: { label: string; tone?: PillTone; icon?: IconName }) {
  const { fg, bg } = PILL[tone];
  return (
    <View style={[styles.pill, { backgroundColor: bg }]}>
      <Row gap={4}>
        {icon ? <Icon name={icon} size={14} tint={fg} /> : null}
        <Text style={{ fontSize: type.caption.size, lineHeight: type.caption.line, fontWeight: '800', color: fg }}>{label}</Text>
      </Row>
    </View>
  );
}

export function ProgressBar({ value, label }: { value: number; label?: string }) {
  const share = Math.min(1, Math.max(0, value));
  return (
    <View
      accessible
      style={styles.progressTrack}
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(share * 100) }}>
      <View style={[styles.progressFill, { width: `${Math.round(share * 100)}%` }]} />
    </View>
  );
}

export function Field({
  label,
  value,
  onChangeText,
  placeholder,
  maxLength,
  ...input
}: {
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  maxLength?: number;
} & Pick<TextInputProps, 'keyboardType' | 'autoCapitalize' | 'autoComplete' | 'autoCorrect' | 'secureTextEntry'>) {
  const loaded = useFontsLoaded();
  return (
    <View style={{ gap: 6 }}>
      <Small>{label}</Small>
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={color.inkSoft}
        maxLength={maxLength}
        maxFontSizeMultiplier={maxFontScale}
        style={[styles.field, loaded && { fontFamily: font.regular }]}
        {...input}
      />
    </View>
  );
}

/**
 * The look of a switch, and nothing else: the row around it is the control. A bare native switch is only about 31
 * points tall on iPhone, and nesting one inside a pressable row gives a screen reader two controls for one choice.
 */
export function Toggle({ value }: { value: boolean }) {
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Switch value={value} trackColor={{ true: color.accentStrong, false: color.switchOff }} thumbColor={color.white} />
    </View>
  );
}

export function SwitchRow({
  label,
  hint,
  value,
  onValueChange,
}: {
  label: string;
  hint?: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
}) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ checked: value }}
      onPress={() => onValueChange(!value)}
      style={({ pressed }) => [{ minHeight: 52, justifyContent: 'center' }, pressed && { opacity: 0.8 }]}>
      <Row style={{ justifyContent: 'space-between' }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ fontSize: type.body.size, lineHeight: type.body.line, fontWeight: '600', color: color.ink }}>{label}</Text>
          {hint ? <Small>{hint}</Small> : null}
        </View>
        <Toggle value={value} />
      </Row>
    </Pressable>
  );
}

export function Stepper({
  label,
  value,
  min,
  max,
  step = 1,
  suffix = '',
  onChange,
  format,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  onChange: (value: number) => void;
  format?: (value: number) => string;
}) {
  const bump = (delta: number) => onChange(Math.min(max, Math.max(min, value + delta)));
  return (
    <Row style={{ justifyContent: 'space-between' }}>
      <Body style={{ flex: 1 }}>{label}</Body>
      <Row gap={6}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Less ${label}`}
          onPress={() => bump(-step)}
          disabled={value <= min}
          style={[styles.stepButton, value <= min && { opacity: 0.35 }]}>
          <Icon name="remove" size={22} tint={color.accentStrong} />
        </Pressable>
        <Text
          accessibilityLabel={`${label}: ${format ? format(value) : value}${suffix}`}
          style={{ minWidth: 64, textAlign: 'center', fontSize: type.body.size, fontWeight: '800', color: color.ink }}>
          {format ? format(value) : value}
          {suffix}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`More ${label}`}
          onPress={() => bump(step)}
          disabled={value >= max}
          style={[styles.stepButton, value >= max && { opacity: 0.35 }]}>
          <Icon name="add" size={22} tint={color.accentStrong} />
        </Pressable>
      </Row>
    </Row>
  );
}

/** A bottom sheet: dims the screen, slides up, scrolls, and closes on a tap outside or the back button. */
export function Sheet({
  visible,
  title,
  onClose,
  children,
  footer,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close" accessibilityRole="button" />
        <View
          accessibilityViewIsModal
          style={[styles.sheet, elevation.sheet, { paddingBottom: insets.bottom + space.md }]}>
          <View style={styles.grabber} />
          <Row style={{ justifyContent: 'space-between', marginBottom: space.sm }}>
            <Title style={{ fontSize: 22, lineHeight: 28, flex: 1 }}>{title}</Title>
            <IconButton icon="close" label="Close" onPress={onClose} filled />
          </Row>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: space.md, paddingBottom: space.sm }}>
            {children}
          </ScrollView>
          {footer ? <View style={{ paddingTop: space.sm, gap: space.sm }}>{footer}</View> : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const buttonTone: Record<ButtonTone, ViewStyle> = {
  primary: { backgroundColor: color.accentStrong },
  secondary: { backgroundColor: color.accentSoft },
  ghost: { backgroundColor: 'transparent', borderWidth: 1.5, borderColor: color.line },
  danger: { backgroundColor: color.bad },
};
const buttonLabelColor: Record<ButtonTone, string> = {
  primary: color.white,
  secondary: color.accentStrong,
  ghost: color.ink,
  danger: color.white,
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  card: {
    borderRadius: radius.lg,
    padding: space.lg,
    gap: 10,
    borderWidth: 1,
    borderColor: color.line,
  },
  divider: { height: 1, backgroundColor: color.line },
  button: {
    minHeight: 52,
    borderRadius: radius.md,
    paddingHorizontal: 20,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chip: {
    minHeight: MIN_TARGET,
    paddingHorizontal: 16,
    borderRadius: radius.pill,
    borderWidth: 1.5,
    borderColor: color.line,
    justifyContent: 'center',
    backgroundColor: color.surface,
  },
  pill: { borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4, alignSelf: 'flex-start' },
  progressTrack: { height: 12, borderRadius: radius.pill, backgroundColor: color.track, overflow: 'hidden' },
  progressFill: { height: 12, borderRadius: radius.pill, backgroundColor: color.accent },
  field: {
    minHeight: 52,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: color.line,
    paddingHorizontal: 14,
    fontSize: type.body.size,
    color: color.ink,
    backgroundColor: '#FFFDFC',
  },
  stepButton: {
    width: MIN_TARGET,
    height: MIN_TARGET,
    borderRadius: radius.md,
    backgroundColor: color.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: color.overlay },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    maxHeight: '90%',
    backgroundColor: color.bg,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingHorizontal: space.lg,
    paddingTop: 10,
  },
  grabber: { alignSelf: 'center', width: 44, height: 5, borderRadius: 3, backgroundColor: color.grabber, marginBottom: 10 },
});
