// GENERATED from src/domain/alternatives/catalog.ts by tools/sync-shared.ts. Do not edit: change the source, then run `npm run sync:shared`.
/**
 * The curated activities behind the "what else could fit in this time?" cards and the AI plan (PRODUCT_SPEC §5.8).
 *
 * Nothing here assumes an interest or any equipment. Only named lessons and sites carry a link, and every link was
 * fetched on `LINKS_VERIFIED_ON` (`npm run check:links` repeats the check). Generic activities (a walk, a stretch) have
 * no link. The AI plan may only pick activities from this list, by id.
 *
 * This file is also copied into the Edge Function (`tools/sync-shared.mjs`), so it imports nothing.
 */

export const ACTIVITY_KINDS = ['reading', 'learning', 'music', 'coding', 'walk', 'rest'] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

export type Resource = { label: string; url: string };

export type Activity = {
  id: string;
  kind: ActivityKind;
  /** What to do, short enough for a card or a plan day. */
  title: string;
  /** How long it can sensibly take. */
  minutes: { min: number; max: number; default: number };
  /** One "unit" of the activity takes this many minutes, and is called this. Used for "about N lessons". */
  unit: { minutes: number; singular: string; plural: string };
  /** Present only for named lessons and sites that were verified. */
  resource?: Resource;
};

export const LINKS_VERIFIED_ON = '2026-10-12';

const activity = (
  id: string,
  kind: ActivityKind,
  title: string,
  minutes: [number, number, number],
  unit: [number, string, string],
  resource?: Resource,
): Activity => ({
  id,
  kind,
  title,
  minutes: { min: minutes[0], max: minutes[1], default: minutes[2] },
  unit: { minutes: unit[0], singular: unit[1], plural: unit[2] },
  ...(resource ? { resource } : {}),
});

export const ACTIVITIES: readonly Activity[] = [
  // reading
  activity('read-classic', 'reading', 'Read a free classic ebook', [10, 60, 20], [1.1, 'page', 'pages'], {
    label: 'Standard Ebooks',
    url: 'https://standardebooks.org/ebooks',
  }),
  activity('read-wiki', 'reading', 'Wander through random Wikipedia articles on purpose', [10, 30, 15], [5, 'article', 'articles'], {
    label: 'A random Wikipedia article',
    url: 'https://en.wikipedia.org/wiki/Special:Random',
  }),
  activity('read-textbook', 'reading', 'Read one short section of a free textbook', [15, 45, 20], [15, 'section', 'sections'], {
    label: 'OpenStax free textbooks',
    url: 'https://openstax.org/',
  }),
  activity('read-saved', 'reading', 'Read the long article you saved for later', [10, 40, 15], [10, 'article', 'articles']),

  // short course lessons
  activity('learn-khan', 'learning', 'Do a short Khan Academy lesson', [10, 45, 15], [10, 'short lesson', 'short lessons'], {
    label: 'Khan Academy',
    url: 'https://www.khanacademy.org/',
  }),
  activity('learn-ted', 'learning', 'Watch a TED-Ed lesson and think about it', [5, 20, 10], [6, 'short video', 'short videos'], {
    label: 'TED-Ed',
    url: 'https://ed.ted.com/',
  }),
  activity('learn-language', 'learning', 'Do a language practice round', [5, 30, 10], [7, 'practice round', 'practice rounds'], {
    label: 'Duolingo',
    url: 'https://www.duolingo.com/',
  }),
  activity('learn-notes', 'learning', 'Explain something from your notes out loud', [10, 30, 10], [10, 'review', 'reviews']),

  // music practice
  activity('music-lab', 'music', 'Make a little tune in Chrome Music Lab', [10, 40, 15], [10, 'tune', 'tunes'], {
    label: 'Chrome Music Lab',
    url: 'https://musiclab.chromeexperiments.com/',
  }),
  activity('music-theory', 'music', 'Do a music theory lesson', [10, 30, 15], [10, 'lesson', 'lessons'], {
    label: 'musictheory.net lessons',
    url: 'https://www.musictheory.net/lessons',
  }),
  activity('music-piano', 'music', 'Try a beginner piano lesson', [10, 40, 15], [15, 'beginner lesson', 'beginner lessons'], {
    label: 'Hoffman Academy',
    url: 'https://www.hoffmanacademy.com/',
  }),
  activity('music-sing', 'music', 'Sing three songs, out loud', [10, 20, 12], [4, 'song', 'songs']),

  // coding exercises
  activity('code-fcc', 'coding', 'Work through freeCodeCamp exercises', [10, 60, 20], [10, 'small exercise', 'small exercises'], {
    label: 'freeCodeCamp',
    url: 'https://www.freecodecamp.org/learn',
  }),
  activity('code-exercism', 'coding', 'Solve one Exercism exercise', [15, 60, 25], [15, 'exercise', 'exercises'], {
    label: 'Exercism',
    url: 'https://exercism.org/tracks',
  }),
  activity('code-sololearn', 'coding', 'Do a bite-size Sololearn lesson', [5, 30, 10], [7, 'bite-size lesson', 'bite-size lessons'], {
    label: 'Sololearn',
    url: 'https://www.sololearn.com/en/',
  }),
  activity('code-read', 'coding', 'Read some code and explain it back to yourself', [10, 30, 15], [10, 'code reading', 'code readings']),

  // walks
  activity('walk-block', 'walk', 'Walk around the block', [5, 30, 15], [5, 'lap of the block', 'laps of the block']),
  activity('walk-call', 'walk', 'Take a phone call on foot', [10, 45, 20], [10, 'call', 'calls']),
  activity('walk-new', 'walk', 'Walk down a street you have never tried', [15, 60, 25], [15, 'new street', 'new streets']),

  // rest
  activity('rest-stretch', 'rest', 'Stretch slowly, properly', [5, 20, 10], [5, 'stretch break', 'stretch breaks']),
  activity('rest-breathe', 'rest', 'Sit and breathe slowly for a few minutes', [5, 15, 5], [5, 'breathing break', 'breathing breaks']),
  activity('rest-nap', 'rest', 'Take a short nap', [10, 25, 20], [20, 'power nap', 'power naps']),
  activity('rest-drink', 'rest', 'Make a warm drink and drink it with no screen', [5, 15, 10], [10, 'warm drink', 'warm drinks']),
];

export const ACTIVITY_IDS = ACTIVITIES.map((a) => a.id) as readonly string[];

export function activityById(id: string): Activity | undefined {
  return ACTIVITIES.find((a) => a.id === id);
}

/** Every link in the catalog, for the link checker. */
export const CATALOG_LINKS: readonly (Resource & { activityId: string })[] = ACTIVITIES.flatMap((a) =>
  a.resource ? [{ ...a.resource, activityId: a.id }] : [],
);
