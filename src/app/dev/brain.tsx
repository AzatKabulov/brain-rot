import Slider from '@react-native-community/slider';
import { useState } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import { STATE_LABELS } from '@/domain/condition/curve';
import { BrainCanvas } from '@/ui/brain/BrainCanvas';
import { BRAIN_PRESETS } from '@/ui/brain/presets';
import { BRAIN_DIRECTIONS, brainScene, lookFromLoads, type BrainDirection } from '@/ui/brain/scene';
import { Body, Button, Card, DevScreen, Row, devColors } from '@/ui/dev';

/** Dev-only design review: drives the brain directly from fog and build-up. Never feeds real progress. */
export default function BrainSketches() {
  const { width } = useWindowDimensions();
  const [direction, setDirection] = useState<BrainDirection>('gummy');
  const [fog, setFog] = useState(0);
  const [buildup, setBuildup] = useState(0);
  const look = lookFromLoads(fog, buildup);
  const size = Math.min(width - 32, 360);
  const info = BRAIN_DIRECTIONS.find((d) => d.id === direction);

  return (
    <DevScreen>
      <Row>
        {BRAIN_DIRECTIONS.map((d) => (
          <Button
            key={d.id}
            label={d.name}
            tone={d.id === direction ? 'primary' : 'plain'}
            onPress={() => setDirection(d.id)}
          />
        ))}
      </Row>
      <Body dim>{info?.note}</Body>

      <View style={styles.stage}>
        <BrainCanvas scene={brainScene(direction, look, look.condition)} size={size} />
      </View>
      <Text style={styles.state}>
        {Math.round(look.condition)} · {STATE_LABELS[look.state]}
      </Text>

      <Card title={`Fog ${Math.round(fog)} ME (face ${look.face.toFixed(2)})`}>
        <Slider
          minimumValue={0}
          maximumValue={400}
          value={fog}
          onValueChange={setFog}
          minimumTrackTintColor={devColors.accent}
          thumbTintColor={devColors.accent}
        />
        <Body dim>Short-term: rises while scrolling, clears in hours.</Body>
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
        <Body dim>Long-term: builds over heavy days, fades over lighter ones.</Body>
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
      <Body dim>Design preview only. These sliders never change real progress.</Body>
    </DevScreen>
  );
}

const styles = StyleSheet.create({
  stage: { alignItems: 'center' },
  state: { textAlign: 'center', fontSize: 18, fontWeight: '800', color: devColors.ink },
});
