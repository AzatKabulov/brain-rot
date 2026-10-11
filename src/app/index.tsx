import { router } from 'expo-router';
import { Platform, StyleSheet, Text, View } from 'react-native';

import { usageAvailability } from '@/platform/usage';
import { BrainCanvas } from '@/ui/brain/BrainCanvas';
import { brainScene, lookFromLoads } from '@/ui/brain/scene';
import { Body, Button, Card, DevScreen, Pill, devColors } from '@/ui/dev';

const fresh = lookFromLoads(0, 0);

/** Phase 1 home: a placeholder brain and the spike screens. The real Home arrives in Phase 3. */
export default function Home() {
  const access = usageAvailability();
  const platform = Platform.OS === 'android' ? 'Android' : Platform.OS === 'ios' ? 'iPhone (Expo Go)' : Platform.OS;
  return (
    <DevScreen>
      <View style={styles.hero}>
        <BrainCanvas scene={brainScene('gummy', fresh, fresh.condition)} size={200} />
        <Text style={styles.title}>Phase 1 build</Text>
        <View style={styles.status}>
          <Pill label={platform} tone="dim" />
          <Pill
            label={access === 'unavailable' ? 'Tracking unavailable on this device' : `Usage access ${access}`}
            tone={access === 'granted' ? 'good' : access === 'denied' ? 'warn' : 'dim'}
          />
        </View>
      </View>
      <Card title="Usage signals">
        <Body dim>Raw Android events, visits, 60-second openings, screen rest, and gaps.</Body>
        <Button label="Open" onPress={() => router.push('/dev/usage')} />
      </Card>
      <Card title="Focus monitor">
        <Body dim>Foreground service that reminds you when a tracked app opens; measures delay.</Body>
        <Button label="Open" onPress={() => router.push('/dev/focus')} />
      </Card>
      <Card title="Background job">
        <Body dim>Periodic reconciliation heartbeat; measures how often Android really runs it.</Body>
        <Button label="Open" onPress={() => router.push('/dev/background')} />
      </Card>
      <Card title="Brain sketches">
        <Body dim>Three art directions driven by fog and build-up.</Body>
        <Button label="Open" onPress={() => router.push('/dev/brain')} />
      </Card>
    </DevScreen>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', gap: 10, paddingVertical: 8 },
  title: { fontSize: 22, fontWeight: '800', color: devColors.ink },
  status: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' },
});
