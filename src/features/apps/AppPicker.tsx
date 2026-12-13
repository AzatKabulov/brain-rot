import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';

import { APP_CATALOG, suggestInstalled } from '../../domain/catalog/catalog';
import type { InstalledApp } from '../../../modules/brainrot-usage';
import { Body, Field, Heading, Row, Small, Text, Toggle } from '../../ui/kit';
import { color } from '../../ui/theme';

const CATEGORY_LABELS = { social: 'Social', video: 'Video', games: 'Games' } as const;

/** Choose which apps to track: suggestions from the catalog that are installed, then everything else. */
export function AppPicker({
  apps,
  selected,
  onChange,
}: {
  apps: InstalledApp[];
  selected: ReadonlySet<string>;
  onChange: (next: Set<string>) => void;
}) {
  const [query, setQuery] = useState('');
  const installed = useMemo(() => new Set(apps.map((a) => a.packageName)), [apps]);
  const suggested = useMemo(() => suggestInstalled(installed), [installed]);
  const suggestedPackages = useMemo(
    () => new Set(suggested.flatMap((s) => s.packages.filter((p) => installed.has(p)))),
    [suggested, installed],
  );

  const toggle = (pkg: string, on: boolean) => {
    const next = new Set(selected);
    if (on) next.add(pkg);
    else next.delete(pkg);
    onChange(next);
  };

  const others = apps
    .filter((a) => !suggestedPackages.has(a.packageName))
    .filter((a) => a.label.toLowerCase().includes(query.trim().toLowerCase()));

  if (apps.length === 0) return <Body dim>No apps to choose from on this device.</Body>;

  return (
    <View style={{ gap: 10 }}>
      {suggested.length > 0 && query.trim() === '' ? (
        <View style={{ gap: 6 }}>
          <Heading>Suggested</Heading>
          <Small>
            Common social, video, and game apps found on your phone. All of them stay usable; this only chooses what
            gets counted.
          </Small>
          {suggested.map((entry) => {
            const pkg = entry.packages.find((p) => installed.has(p)) as string;
            return (
              <AppRow
                key={entry.name}
                label={entry.name}
                hint={CATEGORY_LABELS[entry.category]}
                value={selected.has(pkg)}
                onChange={(on) => toggle(pkg, on)}
              />
            );
          })}
        </View>
      ) : null}
      <Heading>All apps</Heading>
      <Field label="Search" value={query} onChangeText={setQuery} placeholder="Find an app" />
      {others.map((a) => (
        <AppRow
          key={a.packageName}
          label={a.label}
          value={selected.has(a.packageName)}
          onChange={(on) => toggle(a.packageName, on)}
        />
      ))}
      {others.length === 0 ? <Small>No apps match “{query}”.</Small> : null}
    </View>
  );
}

function AppRow({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint?: string;
  value: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={hint ? `${label}, ${hint}` : label}
      accessibilityState={{ checked: value }}
      onPress={() => onChange(!value)}>
      <Row style={{ minHeight: 52, justifyContent: 'space-between' }}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 16, lineHeight: 22, fontWeight: '600', color: color.ink }}>{label}</Text>
          {hint ? <Small>{hint}</Small> : null}
        </View>
        <Toggle value={value} />
      </Row>
    </Pressable>
  );
}

/** The suggested starting selection: catalog apps that are installed. */
export function suggestedSelection(apps: InstalledApp[]): Set<string> {
  const installed = new Set(apps.map((a) => a.packageName));
  return new Set(suggestInstalled(installed).flatMap((s) => s.packages.filter((p) => installed.has(p))));
}

export const CATALOG_SIZE = APP_CATALOG.length;
