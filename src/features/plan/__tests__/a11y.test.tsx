import { fireEvent, render, screen } from '@testing-library/react-native';

import { auditControls, headings } from '../../../ui/__tests__/a11y';
import { PlanView, type PlanViewActions } from '../PlanView';
import { PLAN_STATES } from '../samplePlan';

jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

const actions = (): PlanViewActions => ({
  accept: jest.fn(),
  discard: jest.fn(),
  pause: jest.fn(),
  resume: jest.fn(),
  repeat: jest.fn(),
  rate: jest.fn(),
  edit: jest.fn(async () => ({ ok: true as const, plan: PLAN_STATES[6].page.running!.plan })),
  generate: jest.fn(),
  setSharing: jest.fn(),
  setIntensity: jest.fn(),
  clearError: jest.fn(),
  signIn: jest.fn(),
});

async function show(id: string, a: PlanViewActions = actions(), generating = false) {
  const state = PLAN_STATES.find((s) => s.id === id)!;
  await render(
    <PlanView page={state.page} generating={generating} error={state.error ?? null} actions={a} onBack={jest.fn()} />,
  );
  return state;
}

describe.each(PLAN_STATES.map((s) => [s.label, s.id]))('Plan page, %s', (_label, id) => {
  test('every control has a spoken name and a target of at least 44 points', async () => {
    await show(id);
    expect(auditControls()).toEqual([]);
  });

  test('has a title and section headings to jump between', async () => {
    await show(id);
    const found = headings();
    expect(found[0]).toBe('Your 7-day plan');
    expect(found.length).toBeGreaterThanOrEqual(2);
  });
});

describe('what the page says in each situation', () => {
  test('gathering shows how far along it is, as a progress bar with words', async () => {
    await show('gathering');
    expect(screen.getByRole('progressbar', { name: '3 of 7 days observed' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Make my plan/ })).toBeNull();
  });

  test('without sharing the button is disabled and the page says why', async () => {
    await show('sharing-off');
    expect(screen.getByRole('button', { name: 'Make my plan' })).toBeDisabled();
    expect(screen.getByText(/Turn on “Use AI for plans” first/)).toBeTruthy();
  });

  test('at the daily limit the button is disabled and the count and the time are in words', async () => {
    await show('quota');
    expect(screen.getByRole('button', { name: 'Make my plan' })).toBeDisabled();
    expect(screen.getByText(/0 of 5 plans left/)).toBeTruthy();
  });

  test.each([
    ['offline', /Could not reach the server/],
    ['quota-error', /made all 5 plans for today.*in about 3 hours/],
    ['invalid', /did not produce a plan that passed the app’s checks/],
  ])('the %s message is announced politely and can be dismissed', async (id, pattern) => {
    const a = actions();
    await show(id, a);
    const message = screen.getByText(pattern);
    expect(message.props.accessibilityLiveRegion).toBe('polite');
    await fireEvent.press(screen.getByRole('button', { name: 'Dismiss' }));
    expect(a.clearError).toHaveBeenCalledTimes(1);
  });

  test('while the writer works the button says it is busy', async () => {
    await show('ready', actions(), true);
    expect(screen.getByRole('button', { name: 'Make my plan' })).toHaveProp('accessibilityState', {
      disabled: true,
      busy: true,
    });
    expect(screen.getByText(/can take up to a minute/)).toBeTruthy();
  });

  test('a draft is clearly a draft, with accept and discard', async () => {
    const a = actions();
    await show('draft', a);
    expect(screen.getByText('Draft')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Accept this plan' }));
    expect(a.accept).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByRole('button', { name: 'Discard' }));
    expect(a.discard).toHaveBeenCalledTimes(1);
  });

  test('a running plan marks today, tells earlier days from later ones, and exposes the ratings as selected', async () => {
    await show('running');
    expect(screen.getByText('Day 3 of 7')).toBeTruthy();
    expect(screen.getAllByText('Today')).toHaveLength(1);
    const chips = screen.getAllByRole('button', { name: 'Useful' });
    expect(chips[0]).toBeSelected(); // day 1 was rated useful
    expect(screen.getAllByRole('button', { name: 'Too hard' })[1]).toBeSelected(); // day 2 was too hard
    // only today and later days can be changed; earlier days can be rated
    expect(screen.getAllByRole('button', { name: 'Change this day' })).toHaveLength(5);
  });

  test('a paused plan offers to resume', async () => {
    await show('paused');
    expect(screen.getByText('Paused on day 2 of 7')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Resume' })).toBeTruthy();
  });

  test('a finished plan offers to repeat', async () => {
    await show('finished');
    expect(screen.getByText('Finished')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Repeat this plan' })).toBeTruthy();
  });

  test('every day says where its numbers come from, in the app’s words', async () => {
    await show('draft');
    expect(screen.getAllByText(/From your numbers:/).length).toBeGreaterThanOrEqual(5);
  });
});
