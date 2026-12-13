import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { useApp } from '../../state/app';
import { usePlan } from '../../state/plan';
import { useForegroundRefresh, useInstalledApps } from '../../ui/hooks';
import { AccountSheet } from '../account/AccountSheet';
import { PlanView, type PlanViewActions } from './PlanView';

/** The plan page in the app: the view, bound to storage, the account, and navigation. */
export function PlanScreen() {
  const { labels } = useInstalledApps();
  const home = useApp((s) => s.home);
  const setPrefs = useApp((s) => s.setPrefs);
  const plan = usePlan();
  const { page, generating, error, load } = plan;
  const lastSyncAt = home?.account.lastSyncAt ?? null;
  const [accountSheet, setAccountSheet] = useState(false);

  useEffect(() => {
    void load(labels);
  }, [load, labels, lastSyncAt]);
  // The day changes at midnight and a plan may arrive from the other phone.
  const tick = useCallback(() => void load(labels), [load, labels]);
  useForegroundRefresh(tick, 5 * 60_000);

  const actions = useMemo<PlanViewActions>(() => {
    const changePrefs = async (patch: Parameters<typeof setPrefs>[0]) => {
      await setPrefs(patch);
      await load(labels);
    };
    return {
      accept: (id) => void plan.accept(id),
      discard: (id) => void plan.discard(id),
      pause: (id) => void plan.pause(id),
      resume: (id) => void plan.resume(id),
      repeat: (id) => void plan.repeat(id),
      rate: (id, day, rating) => void plan.rate(id, day, rating),
      edit: (id, day, change) => plan.edit(id, day, change),
      generate: () => void plan.generate(labels),
      setSharing: (aiSharing) => void changePrefs({ aiSharing }),
      setIntensity: (coachIntensity) => void changePrefs({ coachIntensity }),
      clearError: plan.clearError,
      signIn: () => setAccountSheet(true),
    };
  }, [plan, setPrefs, load, labels]);

  return (
    <>
      <PlanView
        page={page}
        generating={generating}
        error={error}
        actions={actions}
        onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))}
      />
      {home ? <AccountSheet visible={accountSheet} home={home} onClose={() => setAccountSheet(false)} /> : null}
    </>
  );
}
