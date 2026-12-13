import {
  ACTIVITIES,
  ACTIVITY_KINDS,
  CATALOG_LINKS,
  LINKS_VERIFIED_ON,
  activityById,
  type Activity,
} from '../catalog';
import { ASSUMPTIONS, estimateFor } from '../estimate';
import { MIN_CARD_MINUTES, candidatesFor, hashString, selectCard, type CardSource } from '../select';

const source = (minutes: number, extra: Partial<CardSource> = {}): CardSource => ({
  label: 'Instagram',
  minutes,
  date: '2026-10-11',
  partial: false,
  ...extra,
});

describe('the catalog', () => {
  test('has unique ids, sane durations, and every kind the product promises', () => {
    expect(new Set(ACTIVITIES.map((a) => a.id)).size).toBe(ACTIVITIES.length);
    for (const a of ACTIVITIES) {
      expect(a.minutes.min).toBeGreaterThan(0);
      expect(a.minutes.min).toBeLessThanOrEqual(a.minutes.default);
      expect(a.minutes.default).toBeLessThanOrEqual(a.minutes.max);
      expect(a.unit.minutes).toBeGreaterThan(0);
      expect(a.title.length).toBeGreaterThan(5);
    }
    for (const kind of ACTIVITY_KINDS) {
      expect(ACTIVITIES.filter((a) => a.kind === kind).length).toBeGreaterThanOrEqual(3);
      expect(ASSUMPTIONS[kind].length).toBeGreaterThan(20);
    }
  });

  test('assumes no equipment or interest: nothing needs an instrument, a bike, or a gym', () => {
    const text = ACTIVITIES.map((a) => a.title.toLowerCase()).join(' | ');
    expect(text).not.toMatch(/guitar|bike|cycle|gym|swim|your instrument|treadmill/);
  });

  test('only named lessons and sites carry a link, and every link is https and recently verified', () => {
    expect(CATALOG_LINKS.length).toBeGreaterThan(8);
    for (const link of CATALOG_LINKS) {
      expect(link.url).toMatch(/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i);
      expect(link.label.length).toBeGreaterThan(2);
    }
    expect(new Set(CATALOG_LINKS.map((l) => l.url)).size).toBe(CATALOG_LINKS.length);
    for (const generic of ['walk-block', 'walk-call', 'rest-nap', 'music-sing']) {
      expect(activityById(generic)?.resource).toBeUndefined();
    }
    expect(LINKS_VERIFIED_ON).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('estimates', () => {
  const get = (id: string): Activity => activityById(id) as Activity;

  test('every estimate is marked approximate and uses whole units', () => {
    expect(estimateFor(get('learn-khan'), 45)).toEqual({ phrase: 'about 4 short lessons', amount: 4 });
    expect(estimateFor(get('learn-khan'), 10)).toEqual({ phrase: 'about 1 short lesson', amount: 1 });
    expect(estimateFor(get('code-fcc'), 95)).toEqual({ phrase: 'about 9 small exercises', amount: 9 });
    expect(estimateFor(get('rest-nap'), 45)?.phrase).toBe('about 2 power naps');
  });

  test('reading is counted in pages at about 0.9 pages a minute', () => {
    expect(estimateFor(get('read-classic'), 15)).toEqual({ phrase: 'about 14 pages', amount: 14 });
    expect(estimateFor(get('read-classic'), 30)?.amount).toBe(27);
  });

  test('walks are counted in kilometres at 80 metres a minute, except a call on foot', () => {
    expect(estimateFor(get('walk-block'), 15)).toEqual({ phrase: 'about 1.2 km on foot', amount: 1.2 });
    expect(estimateFor(get('walk-new'), 60)?.phrase).toBe('about 4.8 km on foot');
    expect(estimateFor(get('walk-call'), 30)?.phrase).toBe('about 3 calls');
  });

  test('time shorter than one unit gives no estimate, and bad input gives none', () => {
    expect(estimateFor(get('learn-khan'), 9)).toBeNull();
    expect(estimateFor(get('rest-nap'), 19)).toBeNull();
    expect(estimateFor(get('learn-khan'), 0)).toBeNull();
    expect(estimateFor(get('learn-khan'), Number.NaN)).toBeNull();
    expect(estimateFor(get('learn-khan'), -5)).toBeNull();
  });
});

describe('card selection', () => {
  test('no card without observed time: missing source, too few minutes, or nonsense', () => {
    expect(selectCard(null)).toBeNull();
    expect(selectCard(source(MIN_CARD_MINUTES - 1))).toBeNull();
    expect(selectCard(source(Number.NaN))).toBeNull();
    expect(selectCard(source(0))).toBeNull();
  });

  test('a card talks about the observed minutes and the app, in capitals', () => {
    const card = selectCard(source(45)) as NonNullable<ReturnType<typeof selectCard>>;
    expect(card.header).toBe('45 MIN ON INSTAGRAM');
    expect(card.body).toContain(card.estimate.phrase);
    expect(card.body).toContain(card.activity.title);
    expect(card.estimate.phrase.startsWith('about ')).toBe(true);
    expect(card.assumptions).toBe(ASSUMPTIONS[card.activity.kind]);
  });

  test('the activity always fits the time: no 30-minute lesson for a 12-minute scroll', () => {
    for (const minutes of [10, 12, 15, 20, 30, 45, 90, 240]) {
      for (let offset = 0; offset < 30; offset++) {
        const card = selectCard(source(minutes), offset);
        expect(card).not.toBeNull();
        expect(minutes).toBeGreaterThanOrEqual(card!.activity.minutes.min);
        expect(estimateFor(card!.activity, minutes)).not.toBeNull();
      }
    }
  });

  test('the order is repeatable for the same day and app, and changes with either', () => {
    const ids = (s: CardSource) => candidatesFor(s).map((a) => a.id).join(',');
    expect(ids(source(45))).toBe(ids(source(45)));
    expect(ids(source(45))).not.toBe(ids(source(45, { date: '2026-10-12' })));
    expect(ids(source(45))).not.toBe(ids(source(45, { label: 'TikTok' })));
  });

  test('show another walks through every fitting activity before it repeats, and wraps around', () => {
    const s = source(45);
    const count = candidatesFor(s).length;
    const seen = new Set<string>();
    for (let i = 0; i < count; i++) seen.add(selectCard(s, i)!.activity.id);
    expect(seen.size).toBe(count);
    expect(selectCard(s, count)!.activity.id).toBe(selectCard(s, 0)!.activity.id);
    expect(selectCard(s, -1)!.activity.id).toBe(selectCard(s, count - 1)!.activity.id);
  });

  test('a longer scroll has more to offer than a short one', () => {
    expect(candidatesFor(source(10)).length).toBeLessThan(candidatesFor(source(90)).length);
  });

  test('a card links only to what the activity names, and the key identifies the card', () => {
    for (let i = 0; i < 20; i++) {
      const card = selectCard(source(60), i)!;
      expect(card.resource).toEqual(card.activity.resource);
    }
    expect(selectCard(source(60), 0)!.key).not.toBe(selectCard(source(60), 1)!.key);
  });

  test('copy is playful but never an insult, a lecture, or an order', () => {
    const text = [0, 1, 2, 3, 4, 5, 6, 7]
      .flatMap((i) => [15, 45, 120].map((m) => selectCard(source(m, { date: `2026-10-${10 + i}` }), i)!.body))
      .join(' ')
      .toLowerCase();
    expect(text).not.toMatch(/\b(waste|wasted|lazy|should|must|stop|addict|shame|pathetic)\b/);
  });

  test('the hash is stable', () => {
    expect(hashString('a')).toBe(hashString('a'));
    expect(hashString('a')).not.toBe(hashString('b'));
    expect(hashString('')).toBe(0x811c9dc5);
  });
});
