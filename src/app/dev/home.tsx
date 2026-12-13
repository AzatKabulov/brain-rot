import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { AccountSheet } from '@/features/account/AccountSheet';
import { BrainInfoSheet } from '@/features/home/BrainInfoSheet';
import { FocusStartSheet } from '@/features/home/FocusStartSheet';
import { HomeContent, type SheetName } from '@/features/home/HomeContent';
import { HOME_VARIANTS, SAMPLE_LABELS } from '@/features/home/sampleHome';
import { SettingsSheet } from '@/features/home/SettingsSheet';
import { ShopSheet } from '@/features/home/ShopSheet';
import { Body, Chip, Row, Small, theme } from '@/ui/kit';

/**
 * Design review for Home. Everything here is SAMPLE data (src/features/home/sampleHome.ts) written for looking at the
 * screen in each of its states; none of it is anyone's usage, and nothing is stored or sent. The real screen is the
 * app's front page.
 */
export default function HomeDesign() {
  const [variantId, setVariantId] = useState('thriving');
  const [celebrate, setCelebrate] = useState(0);
  const [sheet, setSheet] = useState<SheetName>(null);
  const variant = HOME_VARIANTS.find((v) => v.id === variantId) ?? HOME_VARIANTS[0];
  // The sample's clock is fixed when the page opens, so what you look at holds still.
  const [now] = useState(() => Date.now());
  const data = useMemo(() => variant.build(now), [variant, now]);

  return (
    <View style={{ flex: 1, backgroundColor: theme.bg }}>
      <View style={{ backgroundColor: theme.warnSoft, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 8, gap: 6 }}>
        <Body>Design preview with SAMPLE data. None of this is anyone’s usage, and nothing is stored or sent.</Body>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <Row>
            {HOME_VARIANTS.map((v) => (
              <Chip key={v.id} label={v.label} selected={v.id === variantId} onPress={() => setVariantId(v.id)} />
            ))}
            <Chip label="Play recovery moment" onPress={() => setCelebrate((n) => n + 1)} />
          </Row>
        </ScrollView>
        <Small>Cards and sheets open for looking; anything that saves does nothing here.</Small>
      </View>
      <HomeContent
        home={data}
        labels={SAMPLE_LABELS}
        celebrate={celebrate}
        error={null}
        actions={{
          onOpen: setSheet,
          onEndFocus: async () => undefined,
          onElapsed: () => undefined,
          onCheckAgain: () => undefined,
          onOpenPlan: () => router.push('/dev/plan'),
        }}
      />
      <FocusStartSheet visible={sheet === 'focus'} routines={data.routines} observed onClose={() => setSheet(null)} />
      <ShopSheet
        visible={sheet === 'shop'}
        balance={data.balance}
        owned={data.owned}
        equipped={data.equipped}
        onClose={() => setSheet(null)}
      />
      <BrainInfoSheet visible={sheet === 'info'} home={data} onClose={() => setSheet(null)} />
      <SettingsSheet
        visible={sheet === 'settings'}
        home={data}
        onClose={() => setSheet(null)}
        onOpenApps={() => setSheet(null)}
        onOpenAccount={() => setSheet('account')}
      />
      <AccountSheet visible={sheet === 'account'} home={data} onClose={() => setSheet(null)} />
    </View>
  );
}
