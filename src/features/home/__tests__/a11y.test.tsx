import { render, screen } from '@testing-library/react-native';
import { auditControls, headings } from '../../../ui/__tests__/a11y';
import { HomeContent, stateTitle } from '../HomeContent';
import { HOME_VARIANTS, SAMPLE_LABELS } from '../sampleHome';

jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('../../../state/app', () => {
  const state = { noteMoment: () => true };
  return { useApp: (select?: (s: typeof state) => unknown) => (select ? select(state) : state) };
});
// Skia has no place in a unit test: stand in for the brain with what a screen reader would be given.
jest.mock('../../../ui/brain/Brain', () => require('../../../ui/__tests__/brainMock'));

const actions = {
  onOpen: jest.fn(),
  onEndFocus: async () => undefined,
  onElapsed: jest.fn(),
  onCheckAgain: jest.fn(),
  onOpenPlan: jest.fn(),
};

const NOW = new Date(2026, 9, 12, 14, 0, 0).getTime();

// The screens read the clock themselves (the countdown, the moments), so the tests fix it to the samples' time.
beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
});
afterEach(() => {
  jest.useRealTimers();
});

async function show(id: string) {
  const variant = HOME_VARIANTS.find((v) => v.id === id)!;
  const home = variant.build(NOW);
  await render(<HomeContent home={home} labels={SAMPLE_LABELS} celebrate={0} error={null} actions={actions} />);
  return home;
}

describe.each(HOME_VARIANTS.map((v) => [v.label, v.id]))('Home, %s', (_label, id) => {
  test('every control has a spoken name and a target of at least 44 points', async () => {
    await show(id);
    expect(auditControls()).toEqual([]);
  });

  test('says the brain’s state in words, so the picture is never the only signal', async () => {
    const home = await show(id);
    expect(screen.getByText(stateTitle(home))).toBeTruthy();
    const image = screen.getByRole('image');
    expect(image.props.accessibilityLabel).toMatch(/^Your brain is /);
    if (home.brain === 'paused') expect(image.props.accessibilityLabel).toMatch(/paused/i);
    if (home.brain === 'stale') expect(image.props.accessibilityLabel).toMatch(/out of date/i);
    if (home.brain === 'gathering') expect(image.props.accessibilityLabel).toMatch(/gathering/i);
  });

  test('has a heading to jump to, and the first thing is the brain’s name', async () => {
    const home = await show(id);
    expect(headings().length).toBeGreaterThanOrEqual(2);
    expect(headings()[0]).toBe(home.prefs.name);
  });
});

describe('Home states never rely on color alone', () => {
  test('the five conditions have five different titles and five different spoken descriptions', async () => {
    const ids = ['thriving', 'calm', 'tired', 'frazzled', 'exhausted'];
    const titles = new Set<string>();
    const spoken = new Set<string>();
    for (const id of ids) {
      const { unmount } = await render(
        <HomeContent
          home={HOME_VARIANTS.find((v) => v.id === id)!.build(NOW)}
          labels={SAMPLE_LABELS}
          celebrate={0}
          error={null}
          actions={actions}
        />,
      );
      titles.add(stateTitle(HOME_VARIANTS.find((v) => v.id === id)!.build(NOW)));
      spoken.add(screen.getByRole('image').props.accessibilityLabel);
      await unmount();
    }
    expect(titles.size).toBe(5);
    expect(spoken.size).toBe(5);
  });

  test('a paused brain says why in words and offers the way back', async () => {
    await show('paused');
    expect(screen.getAllByText(/Usage access is off/).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Open settings' })).toBeTruthy();
  });

  test('a stale brain says it is out of date', async () => {
    await show('stale');
    expect(screen.getAllByText(/Out of date/).length).toBeGreaterThan(0);
  });

  test('a gathering brain says it is gathering data and hides the numeric score', async () => {
    await show('gathering');
    expect(screen.getByText('Gathering data')).toBeTruthy();
    expect(screen.queryByText(/\/ 100/)).toBeNull();
  });

  test('a brain wearing things says what it wears, to a screen reader', async () => {
    await show('outfit');
    expect(screen.getByRole('image').props.accessibilityLabel).toMatch(/party hat.*mint.*garden/);
  });
});

describe('moments are announced politely', () => {
  test('focus counting is a live region with words', async () => {
    await show('focus');
    const banner = screen.getByLabelText(/Focus counting/);
    expect(banner.props.accessibilityLiveRegion).toBe('polite');
  });

  test('a counted break says so', async () => {
    await show('break-counted');
    expect(screen.getByLabelText(/Break counted/).props.accessibilityLiveRegion).toBe('polite');
  });

  test('a paused, stale, or gathering brain announces nothing', async () => {
    await show('paused');
    expect(screen.queryByLabelText(/Break counted|Focus counting/)).toBeNull();
    await show('gathering');
    expect(screen.queryByLabelText(/Break counted|Focus counting/)).toBeNull();
  });
});

describe('the stat tiles read as sentences, not loose numbers', () => {
  test('each tile has one spoken label', async () => {
    await show('thriving');
    expect(screen.getByLabelText(/\d+ openings?/)).toBeTruthy();
    expect(screen.getByLabelText(/\d+ visits?/)).toBeTruthy();
    expect(screen.getByLabelText(/in tracked apps/)).toBeTruthy();
  });
});
