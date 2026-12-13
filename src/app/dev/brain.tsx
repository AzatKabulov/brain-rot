import Slider from '@react-native-community/slider';
import { useState } from 'react';
import { StyleSheet, Switch, Text, View, useWindowDimensions } from 'react-native';

import { STATE_LABELS } from '@/domain/condition/curve';
import { COSMETIC_CATALOG, SLOT_LABELS, type CosmeticSlot } from '@/domain/rewards/catalog';
import { Brain } from '@/ui/brain/Brain';
import { BAND_EXAMPLES, BRAIN_PRESETS } from '@/ui/brain/presets';
import { lookFromLoads } from '@/ui/brain/scene';
import type { BrainMode, Cosmetics } from '@/ui/brain/types';
import { Body, Button, Card, DevScreen, Row, devColors } from '@/ui/dev';

const MODES: { id: BrainMode; label: string }[] = [
  { id: 'live', label: 'Live' },
  { id: 'paused', label: 'Paused' },
  { id: 'stale', label: 'Stale' },
  { id: 'gathering', label: 'Gathering' },
];

/** Dev-only design review: drives the brain directly from fog and build-up. Never feeds real progress. */
export default function BrainDesign() {
  const { width } = useWindowDimensions();
  const [fog, setFog] = useState(0);
  const [buildup, setBuildup] = useState(0);
  const [mode, setMode] = useState<BrainMode>('live');
  const [animated, setAnimated] = useState(true);
  const [celebrate, setCelebrate] = useState(0);
  const [worn, setWorn] = useState<Cosmetics>({});
  const look = lookFromLoads(fog, buildup);
  const size = Math.min(width - 32, 380);
  const thumb = Math.floor((width - 32 - 16) / 3);

  return (
    <DevScreen>
      <View style={styles.stage}>
        <Brain
          look={look}
          condition={look.condition}
          mode={mode}
          size={size}
          animated={animated}
          celebrate={celebrate}
          transitionMs={160}
          cosmetics={worn}
        />
      </View>
      <Text style={styles.state}>
        {Math.round(look.condition)} · {STATE_LABELS[look.state]}
      </Text>

      <Row>
        {MODES.map((m) => (
          <Button key={m.id} label={m.label} tone={m.id === mode ? 'primary' : 'plain'} onPress={() => setMode(m.id)} />
        ))}
      </Row>
      <Row>
        <Button label="Play recovery moment" tone="plain" onPress={() => setCelebrate((n) => n + 1)} />
        <Text style={styles.switchLabel}>Idle motion</Text>
        <Switch value={animated} onValueChange={setAnimated} />
      </Row>

      <Card title={`Fog ${Math.round(fog)} ME (face ${look.face.toFixed(2)})`}>
        <Slider
          minimumValue={0}
          maximumValue={400}
          value={fog}
          onValueChange={setFog}
          minimumTrackTintColor={devColors.accent}
          thumbTintColor={devColors.accent}
        />
        <Body dim>Short-term: rises while scrolling, clears in hours. Drives the face.</Body>
      </Card>
      <Card title={`Build-up ${Math.round(buildup)} ME (body ${look.body.toFixed(2)})`}>
        <Slider
          minimumValue={0}
          maximumValue={250}
          value={buildup}
          onValueChange={setBuildup}
          minimumTrackTintColor={devColors.accent}
          thumbTintColor={devColors.accent}
        />
        <Body dim>Long-term: builds over heavy days, fades over lighter ones. Drives the body.</Body>
      </Card>

      <Card title="Cosmetics (every item, free to try here)">
        {(['hat', 'tint', 'room'] as CosmeticSlot[]).map((slot) => (
          <View key={slot} style={{ gap: 6 }}>
            <Text style={styles.thumbLabel}>{SLOT_LABELS[slot]}</Text>
            <Row>
              <Button label="None" tone={worn[slot] ? 'plain' : 'primary'} onPress={() => setWorn({ ...worn, [slot]: null })} />
              {COSMETIC_CATALOG.filter((i) => i.slot === slot).map((item) => (
                <Button
                  key={item.id}
                  label={item.name}
                  tone={worn[slot] === item.id ? 'primary' : 'plain'}
                  onPress={() => setWorn({ ...worn, [slot]: item.id })}
                />
              ))}
            </Row>
          </View>
        ))}
      </Card>

      <Card title="Presets">
        <Row>
          {BRAIN_PRESETS.map((p) => (
            <Button
              key={p.name}
              label={p.name}
              tone="plain"
              onPress={() => {
                setFog(p.fog);
                setBuildup(p.buildup);
              }}
            />
          ))}
        </Row>
      </Card>

      <Card title="The five states">
        <View style={styles.thumbs}>
          {BAND_EXAMPLES.map((example) => {
            const l = lookFromLoads(example.fog, example.buildup);
            return (
              <View key={example.name} style={styles.thumb}>
                <Brain look={l} condition={l.condition} size={thumb} animated={false} />
                <Text style={styles.thumbLabel}>{example.name}</Text>
              </View>
            );
          })}
        </View>
      </Card>
      <Body dim>Design preview only. These controls never change real progress.</Body>
    </DevScreen>
  );
}

const styles = StyleSheet.create({
  stage: { alignItems: 'center' },
  state: { textAlign: 'center', fontSize: 18, fontWeight: '800', color: devColors.ink },
  switchLabel: { fontSize: 14, color: devColors.ink, marginLeft: 8 },
  thumbs: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  thumb: { alignItems: 'center', gap: 4 },
  thumbLabel: { fontSize: 12, color: devColors.dim },
});
