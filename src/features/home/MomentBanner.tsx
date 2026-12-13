import { useEffect } from 'react';
import { AccessibilityInfo, View } from 'react-native';

import { deriveMoment } from '../../domain/condition/moments';
import type { HomeData } from '../../services/home';
import { useApp } from '../../state/app';
import { useNow } from '../../ui/hooks';
import { Icon, Small, Text } from '../../ui/kit';
import { color, radius, type IconName } from '../../ui/theme';

const ICON: Record<string, IconName> = { 'focus-counting': 'focus', 'block-done': 'check', 'break-counted': 'leaf' };

/**
 * A short line about something that really happened (focus counting, a block done, a break that counted). The first
 * time each one appears the brain plays its recovery moment, the phone gives a small vibration, and a screen reader
 * hears it. Nothing shows for a brain that is paused or out of date.
 */
export function MomentBanner({ home }: { home: HomeData }) {
  const now = useNow(2000);
  const noteMoment = useApp((s) => s.noteMoment);
  const moment = deriveMoment({
    brain: home.brain,
    now,
    session: home.session,
    awayMin: home.awayMin,
    breakCounted: home.breakCounted,
    inTrackedApp: home.inTrackedApp,
  });
  const key = moment?.key;
  const announce = moment ? `${moment.title}. ${moment.detail}` : null;
  const celebrate = moment?.celebrate ?? false;

  useEffect(() => {
    if (!key || !announce) return;
    if (noteMoment(key, celebrate)) void AccessibilityInfo.announceForAccessibility(announce);
  }, [key, announce, celebrate, noteMoment]);

  if (!moment) return null;
  return (
    <View
      accessible
      accessibilityLiveRegion="polite"
      accessibilityLabel={`${moment.title}. ${moment.detail}`}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        backgroundColor: moment.kind === 'focus-counting' ? color.accentSoft : color.goodSoft,
        borderRadius: radius.lg,
        paddingVertical: 10,
        paddingHorizontal: 14,
      }}>
      <Icon name={ICON[moment.kind]} size={22} tint={moment.kind === 'focus-counting' ? color.accentStrong : color.good} />
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 16, lineHeight: 21, fontWeight: '800', color: color.ink }}>{moment.title}</Text>
        <Small style={{ color: color.ink }}>{moment.detail}</Small>
      </View>
    </View>
  );
}
