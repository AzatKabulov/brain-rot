import { useState } from 'react';

import { useApp } from '../../state/app';
import { useInstalledApps } from '../../ui/hooks';
import { Body, Button, Sheet } from '../../ui/kit';
import { AppPicker } from './AppPicker';

/** Change which apps are tracked. Changes apply from now on; past usage is never rewritten. */
export function TrackedAppsSheet({
  visible,
  tracked,
  canTrack,
  onClose,
}: {
  visible: boolean;
  tracked: string[];
  canTrack: boolean;
  onClose: () => void;
}) {
  const { apps, loading } = useInstalledApps();
  const { setTracked } = useApp();
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const [saving, setSaving] = useState(false);
  const selected = picked ?? new Set(tracked);
  const changed = picked !== null && (picked.size !== tracked.length || tracked.some((p) => !picked.has(p)));

  const save = async () => {
    if (!picked) return;
    setSaving(true);
    try {
      await setTracked([...picked]);
      setPicked(null);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const close = () => {
    setPicked(null);
    onClose();
  };

  return (
    <Sheet
      visible={visible}
      title="Tracked apps"
      onClose={close}
      footer={canTrack ? <Button label="Save" onPress={save} disabled={!changed} loading={saving} /> : undefined}>
      {!canTrack ? (
        <Body dim>This phone cannot see other apps. Tracking runs on your Android phone.</Body>
      ) : loading ? (
        <Body dim>Loading your apps…</Body>
      ) : (
        <>
          <Body dim>
            Pick the apps whose time and openings should count. Changes start from now and never rewrite what already
            happened.
          </Body>
          <AppPicker apps={apps} selected={selected} onChange={setPicked} />
        </>
      )}
    </Sheet>
  );
}
