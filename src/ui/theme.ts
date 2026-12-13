/**
 * Design tokens: the one place the app's look is defined. Plain data, no React, so tests can check it (the contrast
 * test below `src/ui/__tests__` fails if a text color stops being readable).
 *
 * Rules the values follow:
 *  - `accent` is the bright brand pink. It is for fills, graphics, and large numerals (3:1 is enough there), never
 *    for small text. Text and filled buttons use `accentStrong`.
 *  - Every text/background pair in `TEXT_PAIRS` meets WCAG AA (4.5:1).
 *  - Sizes are in points and scale with the system font size, up to `maxFontScale`.
 */

export const color = {
  bg: '#FFF8F4',
  surface: '#FFFFFF',
  tint: '#FFF1F6',
  ink: '#4A2C2A',
  inkSoft: '#6E5659',
  line: '#F3E4E0',
  track: '#F6EEEC',

  accent: '#E25088',
  accentStrong: '#BE2A5F',
  accentSoft: '#FFE4EE',

  good: '#1B7A47',
  goodSoft: '#E2F6EA',
  warn: '#8A5410',
  warnSoft: '#FFF0D9',
  bad: '#B3303A',
  badSoft: '#FDE7E9',

  // Playful accents for icons and decoration (never the only carrier of meaning).
  mint: '#74DDB2',
  sun: '#FFD560',
  lavender: '#A9A4DA',
  sky: '#9DDCFF',

  white: '#FFFFFF',
  overlay: 'rgba(59, 35, 64, 0.45)',
  // The off track of a switch must stand out from the card (3:1); the sheet grabber is only decoration.
  switchOff: '#8F7B7E',
  grabber: '#E4D6D2',
} as const;

/** Font family names registered by `loadFonts` (src/ui/fonts.ts). */
export const font = {
  regular: 'Nunito-Regular',
  semibold: 'Nunito-SemiBold',
  bold: 'Nunito-Bold',
  extrabold: 'Nunito-ExtraBold',
  icon: 'MaterialSymbols',
} as const;

/** The type scale: size, line height, and weight for each role. */
export const type = {
  hero: { size: 34, line: 40, weight: '800' },
  title: { size: 26, line: 32, weight: '800' },
  heading: { size: 18, line: 24, weight: '700' },
  body: { size: 16, line: 23, weight: '400' },
  label: { size: 16, line: 22, weight: '700' },
  small: { size: 14, line: 20, weight: '400' },
  caption: { size: 12.5, line: 16, weight: '700' },
  numeral: { size: 44, line: 50, weight: '800' },
} as const;

export type TypeRole = keyof typeof type;
export type Weight = '400' | '600' | '700' | '800';

/** Text may grow with the system setting, but not so far that a layout breaks. */
export const maxFontScale = 2;
/** Big display numbers (the timer, coins) already fill their space. */
export const maxNumeralScale = 1.35;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const radius = { sm: 12, md: 16, lg: 22, xl: 28, pill: 999 } as const;

/**
 * How many columns a grid of small tiles gets at a given system text scale. Words must never break in the middle, so as
 * text grows the tiles get wider and fewer (at 200% a three-wide row would cut "openings" into "openin" and "gs").
 */
export function columnsFor(fontScale: number, normal = 3): number {
  if (fontScale >= 1.75) return 1;
  if (fontScale >= 1.3) return Math.min(2, normal);
  return normal;
}

/** Touch targets are at least this many points on each side. */
export const MIN_TARGET = 44;

/** One soft elevation for cards, so the page reads in layers. */
export const elevation = {
  card: {
    shadowColor: '#6B3D4F',
    shadowOpacity: 0.08,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 1.5,
  },
  sheet: {
    shadowColor: '#3B2340',
    shadowOpacity: 0.18,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: -4 },
    elevation: 12,
  },
} as const;

export const motion = { fast: 120, base: 220, slow: 420 } as const;

/** The pairs of text color on background that the app uses; a test holds every one to WCAG AA. */
export const TEXT_PAIRS: readonly { name: string; fg: string; bg: string }[] = [
  { name: 'body text on the page', fg: color.ink, bg: color.bg },
  { name: 'body text on a card', fg: color.ink, bg: color.surface },
  { name: 'body text on a tinted card', fg: color.ink, bg: color.tint },
  { name: 'secondary text on the page', fg: color.inkSoft, bg: color.bg },
  { name: 'secondary text on a card', fg: color.inkSoft, bg: color.surface },
  { name: 'secondary text on a tinted card', fg: color.inkSoft, bg: color.tint },
  { name: 'secondary text on a track', fg: color.inkSoft, bg: color.track },
  { name: 'button label on a filled button', fg: color.white, bg: color.accentStrong },
  { name: 'link text on the page', fg: color.accentStrong, bg: color.bg },
  { name: 'link text on a card', fg: color.accentStrong, bg: color.surface },
  { name: 'button label on a soft button', fg: color.accentStrong, bg: color.accentSoft },
  { name: 'success text on its pill', fg: color.good, bg: color.goodSoft },
  { name: 'success text on a card', fg: color.good, bg: color.surface },
  { name: 'warning text on its pill', fg: color.warn, bg: color.warnSoft },
  { name: 'warning text on a card', fg: color.warn, bg: color.surface },
  { name: 'body text on a warning card', fg: color.ink, bg: color.warnSoft },
  { name: 'error text on a card', fg: color.bad, bg: color.surface },
  { name: 'error text on its pill', fg: color.bad, bg: color.badSoft },
  { name: 'body text on a soft button', fg: color.ink, bg: color.accentSoft },
];

/** Large numerals and graphics need 3:1, not 4.5:1. */
export const LARGE_PAIRS: readonly { name: string; fg: string; bg: string }[] = [
  { name: 'coin numeral on a card', fg: color.accent, bg: color.surface },
  { name: 'coin numeral on the page', fg: color.accent, bg: color.bg },
  { name: 'progress fill on its track', fg: color.accent, bg: color.track },
  { name: 'selected chip text on a strong fill', fg: color.white, bg: color.accentStrong },
  { name: 'switch off track on a card', fg: color.switchOff, bg: color.surface },
  { name: 'switch on track on a card', fg: color.accentStrong, bg: color.surface },
];

/** Relative luminance and contrast ratio, as WCAG defines them. */
export function luminance(hex: string): number {
  const h = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** The icons the app uses, as Material Symbols ligature names. */
export const ICONS = {
  settings: 'settings',
  coins: 'paid',
  shop: 'storefront',
  focus: 'self_improvement',
  timer: 'timer',
  stats: 'insights',
  plan: 'event_note',
  apps: 'apps',
  close: 'close',
  back: 'arrow_back_ios_new',
  chevron: 'chevron_right',
  check: 'check',
  add: 'add',
  remove: 'remove',
  info: 'info',
  lock: 'lock',
  account: 'account_circle',
  warning: 'warning',
  eye: 'visibility',
  phone: 'smartphone',
  bell: 'notifications',
  leaf: 'eco',
  walk: 'directions_walk',
  book: 'menu_book',
  music: 'music_note',
  code: 'code',
  moon: 'bedtime',
  sun: 'wb_sunny',
  spark: 'auto_awesome',
  pause: 'pause',
  play: 'play_arrow',
  edit: 'edit',
  swap: 'swap_horiz',
  thumbUp: 'thumb_up',
  thumbDown: 'thumb_down',
  refresh: 'refresh',
  heart: 'favorite',
  hat: 'checkroom',
  palette: 'palette',
  home: 'home',
} as const;

export type IconName = keyof typeof ICONS;
