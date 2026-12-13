import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';

import type { StoredPlan } from '@/data/repos/plans';
import { editPlanDay, planClock } from '@/domain/coaching/progress';
import { PlanView, type PlanViewActions } from '@/features/plan/PlanView';
import { PLAN_STATES, SAMPLE_NOW, SAMPLE_PLAN, sampleStored } from '@/features/plan/samplePlan';
import type { PlanPage } from '@/services/plan';
import { Body, Chip, Row, Small, theme } from '@/ui/kit';

/**
 * Design review for the plan page. Everything here is SAMPLE data (src/features/plan/samplePlan.ts) written for
 * looking at the page in each of its states; none of it is anyone's usage, and nothing is stored or sent. The real
 * page is /plan.
 */
export default function PlanDesign() {
  const [stateId, setStateId] = useState('ready');
  const initial = PLAN_STATES.find((s) => s.id === stateId) ?? PLAN_STATES[0];
  // Local copy so the buttons on the page do something visible; picking a state starts over from it.
  const [page, setPage] = useState<PlanPage>(initial.page);
  const [error, setError] = useState<string | null>(initial.error ?? null);
  const [generating, setGenerating] = useState(false);

  const pick = (id: string) => {
    const next = PLAN_STATES.find((s) => s.id === id) ?? PLAN_STATES[0];
    setStateId(id);
    setPage(next.page);
    setError(next.error ?? null);
    setGenerating(false);
  };

  const patchRunning = (change: Partial<StoredPlan>) =>
    setPage((p) => {
      if (!p.running) return p;
      const next = { ...p.running, ...change };
      return { ...p, running: next, clock: planClock(next, SAMPLE_NOW) };
    });

  const actions: PlanViewActions = {
    accept: () =>
      setPage((p) => {
        const plan = sampleStored({ status: 'active', acceptedAt: SAMPLE_NOW, plan: p.draft?.plan ?? SAMPLE_PLAN });
        return { ...p, draft: null, running: plan, clock: planClock(plan, SAMPLE_NOW) };
      }),
    discard: () => setPage((p) => ({ ...p, draft: null })),
    pause: () => patchRunning({ status: 'paused', pausedAt: SAMPLE_NOW }),
    resume: () => patchRunning({ status: 'active', pausedAt: null }),
    repeat: () => patchRunning({ status: 'active', acceptedAt: SAMPLE_NOW }),
    rate: (_id, day, rating) =>
      setPage((p) => ({
        ...p,
        feedback: [...p.feedback.filter((f) => f.day !== day), { planId: 'sample', day, rating, note: null, updatedAt: SAMPLE_NOW }],
      })),
    edit: async (id, day, change) => {
      const target = page.draft?.id === id ? page.draft : page.running;
      if (!target) return { ok: false, reason: 'No plan.' };
      const result = editPlanDay(target.plan, day, change);
      if (result.ok) {
        setPage((p) =>
          p.draft?.id === id
            ? { ...p, draft: { ...p.draft, plan: result.plan } }
            : { ...p, running: p.running ? { ...p.running, plan: result.plan } : null },
        );
      }
      return result;
    },
    generate: () => {
      setError(null);
      setGenerating(true);
      setTimeout(() => {
        setGenerating(false);
        setPage((p) => ({ ...p, draft: sampleStored({ id: `sample-${Date.now()}` }), madeToday: p.madeToday + 1 }));
      }, 1500);
    },
    setSharing: (sharing) => setPage((p) => ({ ...p, sharing })),
    setIntensity: (intensity) => setPage((p) => ({ ...p, intensity })),
    clearError: () => setError(null),
    signIn: () => setPage((p) => ({ ...p, signedIn: true })),
  };

  return (
    <View style={{ flex: 1, backgroundColor: theme.bg }}>
      <View style={{ backgroundColor: theme.warnSoft, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 8, gap: 6 }}>
        <Body>
          Design preview with SAMPLE data. None of this is anyone’s usage, and nothing is stored or sent.
        </Body>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <Row>
            {PLAN_STATES.map((s) => (
              <Chip key={s.id} label={s.label} selected={s.id === stateId} onPress={() => pick(s.id)} />
            ))}
          </Row>
        </ScrollView>
        <Small>Buttons below act on the sample only.</Small>
      </View>
      <PlanView page={page} generating={generating} error={error} actions={actions} onBack={() => router.back()} />
    </View>
  );
}
