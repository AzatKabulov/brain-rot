import { useState } from 'react';
import { Pressable, View } from 'react-native';

import {
  COSMETIC_CATALOG,
  itemById,
  SLOT_LABELS,
  type CosmeticItem,
  type CosmeticSlot,
} from '../../domain/rewards/catalog';
import { haptic } from '../../platform/haptics';
import { useApp } from '../../state/app';
import { Brain } from '../../ui/brain/Brain';
import { lookFromLoads } from '../../ui/brain/scene';
import type { Cosmetics } from '../../ui/brain/types';
import { Body, Button, Card, Eyebrow, Heading, Icon, Pill, Row, Sheet, Small, Text, theme, useColumns } from '../../ui/kit';
import { color, radius, type IconName } from '../../ui/theme';

const SLOTS: CosmeticSlot[] = ['hat', 'tint', 'room'];
const SLOT_ICON: Record<CosmeticSlot, IconName> = { hat: 'hat', tint: 'palette', room: 'home' };
const rested = lookFromLoads(0, 0);

type Equipped = Partial<Record<CosmeticSlot, string>>;

/**
 * The cosmetics shop. Tapping an item tries it on a rested brain at the top, so nothing is bought blind; buying wears
 * it straight away. Nothing here changes how the brain is doing (PRODUCT_SPEC §5.7).
 */
export function ShopSheet({
  visible,
  balance,
  owned,
  equipped,
  onClose,
}: {
  visible: boolean;
  balance: number;
  owned: string[];
  equipped: Equipped;
  onClose: () => void;
}) {
  const { buy, wear } = useApp();
  const columns = useColumns(3);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const selected = selectedId ? itemById(selectedId) : undefined;
  // What the brain would look like: what it wears now, with the chosen item swapped in.
  const preview: Cosmetics = selected ? { ...equipped, [selected.slot]: selected.id } : equipped;

  const isOwned = (id: string) => owned.includes(id);
  const isWorn = (item: CosmeticItem) => equipped[item.slot] === item.id;

  const choose = (item: CosmeticItem) => {
    haptic('select');
    setMessage(null);
    setSelectedId(item.id === selectedId ? null : item.id);
  };

  const buyAndWear = async (item: CosmeticItem) => {
    const result = await buy(item.id);
    if (result.ok) {
      haptic('success');
      await wear(item.slot, item.id);
      setMessage(`${item.name} is yours, and it is on.`);
    } else {
      haptic('warning');
      setMessage(
        result.reason === 'not-enough-coins'
          ? 'Not enough coins yet.'
          : result.reason === 'already-owned'
            ? 'You already have that.'
            : 'That item is not available.',
      );
    }
  };

  const toggleWear = async (item: CosmeticItem) => {
    haptic('tap');
    setMessage(null);
    await wear(item.slot, isWorn(item) ? null : item.id);
  };

  return (
    <Sheet visible={visible} title="Shop" onClose={onClose}>
      <Card tone="tint" style={{ alignItems: 'center', gap: 8 }}>
        <Brain look={rested} condition={rested.condition} size={216} cosmetics={preview} />
        <Small style={{ textAlign: 'center' }} accessibilityLiveRegion="polite">
          {selected ? `Trying on: ${selected.name}` : 'Tap anything to try it on.'}
        </Small>
        <Row gap={8}>
          <Pill label={`${balance} coins`} tone="accent" icon="coins" />
        </Row>
      </Card>

      {selected ? (
        <Card style={{ gap: 8 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <View style={{ flex: 1 }}>
              <Eyebrow>{SLOT_LABELS[selected.slot]}</Eyebrow>
              <Heading>{selected.name}</Heading>
            </View>
            {isOwned(selected.id) ? (
              <Pill label={isWorn(selected) ? 'Wearing' : 'Owned'} tone="good" icon="check" />
            ) : (
              <Pill label={`${selected.price} coins`} tone="dim" />
            )}
          </Row>
          {isOwned(selected.id) ? (
            <Button
              label={isWorn(selected) ? 'Take it off' : 'Wear it'}
              tone={isWorn(selected) ? 'ghost' : 'primary'}
              onPress={() => void toggleWear(selected)}
            />
          ) : (
            <>
              <Button
                label={`Buy for ${selected.price} coins`}
                icon="coins"
                disabled={balance < selected.price}
                onPress={() => void buyAndWear(selected)}
              />
              {balance < selected.price ? (
                <Small>You need {selected.price - balance} more coins. Focus sessions earn them.</Small>
              ) : null}
            </>
          )}
          {message ? (
            <Body accessibilityLiveRegion="polite" style={{ color: color.good, fontWeight: '700' }}>
              {message}
            </Body>
          ) : null}
        </Card>
      ) : message ? (
        <Body style={{ color: color.good, fontWeight: '700' }}>{message}</Body>
      ) : null}

      {SLOTS.map((slot) => (
        <View key={slot} style={{ gap: 8 }}>
          <Row gap={8}>
            <Icon name={SLOT_ICON[slot]} size={22} tint={color.accentStrong} />
            <Heading>{SLOT_LABELS[slot]}</Heading>
          </Row>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {COSMETIC_CATALOG.filter((i) => i.slot === slot).map((item) => (
              <Tile
                key={item.id}
                item={item}
                owned={isOwned(item.id)}
                worn={isWorn(item)}
                selected={item.id === selectedId}
                columns={columns}
                onPress={() => choose(item)}
              />
            ))}
          </View>
        </View>
      ))}
      <Small>Cosmetics stay with you even if you clear your history.</Small>
    </Sheet>
  );
}

function Tile({
  item,
  owned,
  worn,
  selected,
  columns,
  onPress,
}: {
  item: CosmeticItem;
  owned: boolean;
  worn: boolean;
  selected: boolean;
  columns: number;
  onPress: () => void;
}) {
  const status = worn ? 'Wearing' : owned ? 'Owned' : `${item.price} coins`;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${item.name}, ${status}. Tap to try it on.`}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [
        {
          // Two gaps of 10 between three tiles is about 5.6% of the row; fewer columns, fewer gaps.
          width: columns === 1 ? '100%' : columns === 2 ? '48.5%' : '31.5%',
          minHeight: 112,
          borderRadius: radius.lg,
          borderWidth: 2,
          borderColor: selected ? color.accentStrong : color.line,
          backgroundColor: selected ? color.tint : color.surface,
          alignItems: 'center',
          justifyContent: 'center',
          gap: 6,
          padding: 10,
        },
        pressed && { opacity: 0.85 },
      ]}>
      <View
        style={{
          width: 48,
          height: 48,
          borderRadius: 24,
          backgroundColor: item.swatch,
          alignItems: 'center',
          justifyContent: 'center',
        }}>
        <Icon name={SLOT_ICON[item.slot]} size={26} tint={color.white} />
      </View>
      <Text numberOfLines={columns === 3 ? 1 : 2} style={{ fontSize: 14, lineHeight: 18, fontWeight: '700', color: theme.ink }}>
        {item.name}
      </Text>
      <Row gap={3}>
        {owned ? <Icon name="check" size={14} tint={color.good} /> : null}
        <Text style={{ fontSize: 12.5, lineHeight: 16, fontWeight: '700', color: owned ? color.good : color.inkSoft }}>
          {owned ? (worn ? 'Wearing' : 'Owned') : `${item.price} coins`}
        </Text>
      </Row>
    </Pressable>
  );
}

