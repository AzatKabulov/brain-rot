import { useState, type ReactNode } from 'react';
import type { StoredPlan } from '../../data/repos/plans';
import {
  DAILY_PLAN_LIMIT,
  INTENSITIES,
  INTENSITY_LIMITS,
  PLAN_DAYS,
  type FeedbackRating,
  type Intensity,
} from '../../domain/coaching/plan-schema';
import type { EditResult, PlanClock } from '../../domain/coaching/progress';
import { planQuotaLeft, type PlanPage } from '../../services/plan';
import { formatDateTime } from '../../ui/format';
import {
  Body,
  Button,
  Card,
  Chip,
  Heading,
  IconButton,
  Pill,
  ProgressBar,
  Row,
  Screen,
  SectionTitle,
  Small,
  SwitchRow,
  Title,
} from '../../ui/kit';
import { DayCard, type DayTiming } from './DayCard';
import { EditDaySheet } from './EditDaySheet';
import { FactsSheet } from './FactsSheet';

const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function timingFor(day: number, clock: PlanClock | null): DayTiming {
  if (!clock || clock.state === 'draft' || clock.state === 'archived') return 'draft';
  if (clock.state === 'finished') return 'earlier';
  if (clock.state === 'paused') return day < clock.day ? 'earlier' : 'upcoming';
  return day < clock.day ? 'earlier' : day === clock.day ? 'today' : 'upcoming';
}

function statusLine(clock: PlanClock | null): string | null {
  if (!clock) return null;
  if (clock.state === 'running') return `Day ${clock.day} of ${PLAN_DAYS}`;
  if (clock.state === 'paused') return `Paused on day ${clock.day} of ${PLAN_DAYS}`;
  if (clock.state === 'finished') return 'Finished';
  return null;
}

type Which = 'ready' | 'draft' | 'running';

/** Everything the plan page can do. The app binds these to storage and the server; the design page binds them to nothing. */
export type PlanViewActions = {
  accept(id: string): void;
  discard(id: string): void;
  pause(id: string): void;
  resume(id: string): void;
  repeat(id: string): void;
  rate(id: string, day: number, rating: FeedbackRating): void;
  edit(id: string, day: number, change: { activityId: string; minutes: number }): Promise<EditResult>;
  generate(): void;
  setSharing(value: boolean): void;
  setIntensity(value: Intensity): void;
  clearError(): void;
  signIn(): void;
};

/** The plan page, given everything it shows. No storage, network, or navigation of its own. */
export function PlanView({
  page,
  generating,
  error,
  actions,
  onBack,
  banner,
}: {
  page: PlanPage | null;
  generating: boolean;
  error: string | null;
  actions: PlanViewActions;
  onBack: () => void;
  /** Shown above the page (the design page uses it to say its data is a sample). */
  banner?: ReactNode;
}) {
  const [factsFor, setFactsFor] = useState<Which | null>(null);
  const [editing, setEditing] = useState<{ planId: string; day: number } | null>(null);

  const shownFacts =
    factsFor === 'ready'
      ? page?.readiness.kind === 'ready'
        ? page.readiness.facts
        : null
      : factsFor === 'draft'
        ? (page?.draft?.facts ?? null)
        : factsFor === 'running'
          ? (page?.running?.facts ?? null)
          : null;

  const editTarget = editing ? [page?.draft, page?.running].find((p) => p?.id === editing.planId) : undefined;
  const editDay = editTarget?.plan.days.find((d) => d.day === editing?.day) ?? null;

  return (
    <>
      <Screen>
        <Row>
          <IconButton icon="back" label="Back" onPress={onBack} size={22} />
          <Title style={{ flex: 1 }}>Your 7-day plan</Title>
        </Row>
        {banner}

        <Card tone="tint">
          <Body>
            A small plan of swaps for your own habits, written by an AI from your numbers. The app works out every
            number; the AI only picks short activities from a fixed list and says why.
          </Body>
          <Small>
            It is advice, not rules. Nothing is blocked, limited, or scored, and the brain never depends on following
            it.
          </Small>
        </Card>

        {!page ? (
          <Body dim>Loading…</Body>
        ) : (
          <>
            {page.draft ? (
              <PlanSection
                stored={page.draft}
                clock={null}
                feedback={[]}
                onShowFacts={() => setFactsFor('draft')}
                onEdit={(day) => setEditing({ planId: page.draft!.id, day })}
                actions={
                  <>
                    <Button label="Accept this plan" onPress={() => actions.accept(page.draft!.id)} />
                    <Button label="Discard" tone="ghost" onPress={() => actions.discard(page.draft!.id)} />
                  </>
                }
                title="Your new plan"
                note={
                  page.running && page.clock?.state !== 'finished'
                    ? 'This is a draft. Accepting it replaces your current plan.'
                    : 'This is a draft. Nothing starts until you accept it, and you can change any day first.'
                }
                onRate={() => undefined}
              />
            ) : null}

            {page.running ? (
              <PlanSection
                stored={page.running}
                clock={page.clock}
                feedback={page.feedback}
                onShowFacts={() => setFactsFor('running')}
                onEdit={(day) => setEditing({ planId: page.running!.id, day })}
                actions={
                  page.clock?.state === 'paused' ? (
                    <Button label="Resume" onPress={() => actions.resume(page.running!.id)} />
                  ) : page.clock?.state === 'finished' ? (
                    <Button label="Repeat this plan" onPress={() => actions.repeat(page.running!.id)} />
                  ) : (
                    <Button label="Pause" tone="ghost" onPress={() => actions.pause(page.running!.id)} />
                  )
                }
                title={page.draft ? 'Your current plan' : 'Your plan'}
                note={null}
                onRate={(day, rating) => actions.rate(page.running!.id, day, rating)}
              />
            ) : null}

            <MakePanel
              page={page}
              generating={generating}
              error={error}
              hasPlan={page.draft !== null || page.running !== null}
              onGenerate={actions.generate}
              onSignIn={actions.signIn}
              onShowFacts={() => setFactsFor('ready')}
              onSharing={actions.setSharing}
              onIntensity={actions.setIntensity}
              onDismissError={actions.clearError}
            />
          </>
        )}
      </Screen>

      <FactsSheet
        visible={factsFor !== null && shownFacts !== null}
        facts={shownFacts}
        sent={factsFor !== 'ready'}
        onClose={() => setFactsFor(null)}
      />
      {editTarget ? (
        <EditDaySheet
          plan={editTarget.plan}
          day={editDay}
          onClose={() => setEditing(null)}
          onSave={async (change) => {
            const result = await actions.edit(editTarget.id, editing!.day, change);
            return result.ok ? null : result.reason;
          }}
        />
      ) : null}
    </>
  );
}

function PlanSection({
  stored,
  clock,
  feedback,
  title,
  note,
  actions,
  onShowFacts,
  onEdit,
  onRate,
}: {
  stored: StoredPlan;
  clock: PlanClock | null;
  feedback: PlanPage['feedback'];
  title: string;
  note: string | null;
  actions: ReactNode;
  onShowFacts: () => void;
  onEdit: (day: number) => void;
  onRate: (day: number, rating: FeedbackRating) => void;
}) {
  const status = statusLine(clock);
  const finished = clock?.state === 'finished';
  return (
    <>
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <Heading>{title}</Heading>
          {status ? <Pill label={status} tone={finished ? 'dim' : 'accent'} /> : <Pill label="Draft" tone="warn" />}
        </Row>
        <Body>{stored.plan.summary}</Body>
        {note ? <Small>{note}</Small> : null}
        <Small>
          {cap(stored.plan.intensity)} intensity · made {formatDateTime(stored.createdAt)} · written by an AI (
          {stored.plan.model})
        </Small>
        <Button label="What this was made from" tone="ghost" icon="eye" onPress={onShowFacts} />
        {finished ? (
          <Body dim>
            That is all seven days. Nothing is owed: run it again, or make a new plan from your latest numbers.
          </Body>
        ) : null}
        {actions}
      </Card>
      {stored.plan.days.map((day) => {
        const timing = timingFor(day.day, clock);
        return (
          <DayCard
            key={day.day}
            day={day}
            facts={stored.facts}
            timing={timing}
            rating={feedback.find((f) => f.day === day.day)?.rating ?? null}
            canEdit={timing === 'draft' || timing === 'today' || timing === 'upcoming'}
            onEdit={() => onEdit(day.day)}
            onRate={(rating) => onRate(day.day, rating)}
          />
        );
      })}
    </>
  );
}

function MakePanel({
  page,
  generating,
  error,
  hasPlan,
  onGenerate,
  onSignIn,
  onShowFacts,
  onSharing,
  onIntensity,
  onDismissError,
}: {
  page: PlanPage;
  generating: boolean;
  error: string | null;
  hasPlan: boolean;
  onGenerate: () => void;
  onSignIn: () => void;
  onShowFacts: () => void;
  onSharing: (value: boolean) => void;
  onIntensity: (value: Intensity) => void;
  onDismissError: () => void;
}) {
  const { readiness } = page;
  const left = planQuotaLeft(page.madeToday);

  if (!page.configured) {
    return (
      <Card>
        <SectionTitle icon="account">Plans need an account</SectionTitle>
        <Body dim>This build has no server to write plans, so this page stays empty. Everything else works as usual.</Body>
      </Card>
    );
  }

  if (readiness.kind === 'no-source') {
    return (
      <Card>
        <SectionTitle icon="phone">{hasPlan ? 'Make a new plan' : 'Waiting for your Android phone'}</SectionTitle>
        <Body dim>
          Plans are made from the phone that watches your apps. This phone cannot, so link your Android phone to the
          same account and its numbers will show up here.
        </Body>
        {!page.signedIn ? <Button label="Sign in" onPress={onSignIn} /> : null}
      </Card>
    );
  }

  if (readiness.kind === 'gathering') {
    return (
      <Card>
        <SectionTitle icon="moon">{hasPlan ? 'A new plan later' : 'Getting to know your week'}</SectionTitle>
        <ProgressBar
          value={readiness.observedDays / readiness.needed}
          label={`${readiness.observedDays} of ${readiness.needed} days observed`}
        />
        <Body>
          {readiness.observedDays} of {readiness.needed} days observed so far.
        </Body>
        <Small>
          A day counts when the phone watched at least 80% of it, and today is never counted. Days it could not see are
          skipped, not treated as quiet. Open Brainrot at least every few days so no day is lost. Until there are{' '}
          {readiness.needed} days there is no plan, because a plan made from less would be guesswork.
        </Small>
      </Card>
    );
  }

  return (
    <Card>
      <SectionTitle icon="spark">{hasPlan ? 'Make another plan' : 'Make your plan'}</SectionTitle>
      <Body dim>
        {readiness.facts.observedDays} observed days are ready. Choose how ambitious the suggestions should be.
      </Body>
      <Row style={{ flexWrap: 'wrap' }}>
        {INTENSITIES.map((i) => (
          <Chip key={i} label={cap(i)} selected={page.intensity === i} onPress={() => onIntensity(i)} />
        ))}
      </Row>
      <Small>
        {INTENSITY_LIMITS[page.intensity].description} Up to {INTENSITY_LIMITS[page.intensity].maxMinutes} minutes for
        one activity.
      </Small>

      <SwitchRow
        label="Use AI for plans"
        hint="Sends a summary of your numbers (you can see exactly what, just below) to an AI service (Groq) through your account, only when you press the button. Off by default."
        value={page.sharing}
        onValueChange={onSharing}
      />
      <Button label="See exactly what is sent" tone="ghost" icon="eye" onPress={onShowFacts} />

      {!page.signedIn ? (
        <>
          <Body dim>Sign in so the request can go through your account.</Body>
          <Button label="Sign in" onPress={onSignIn} />
        </>
      ) : (
        <>
          {error ? (
            <Card tone="warn">
              <Body accessibilityLiveRegion="polite">{error}</Body>
              <Button label="Dismiss" tone="ghost" onPress={onDismissError} />
            </Card>
          ) : null}
          <Button
            label={hasPlan ? 'Make a new plan' : 'Make my plan'}
            icon="spark"
            onPress={onGenerate}
            loading={generating}
            disabled={!page.sharing || left === 0}
          />
          {generating ? <Small>Writing your plan. This can take up to a minute.</Small> : null}
          {!page.sharing ? <Small>Turn on “Use AI for plans” first.</Small> : null}
          <Small>
            {left} of {DAILY_PLAN_LIMIT} plans left in the last 24 hours.
            {left === 0 ? ' You can make another later today.' : ''}
          </Small>
        </>
      )}
    </Card>
  );
}
