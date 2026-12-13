# Phase 6 evidence: the visual review

Status: **built and checked on the PC and an Android emulator; your sign-off and the real-phone checks are pending.** This is the written checklist from PLAN.md Phase 6 task 10. The automated checks (contrast, targets, names, shape-versus-color, screen contents) are in the test suite; this sheet is for what only your eyes, your phones, and a screen reader can answer.

Fill the tables in place, mark each row, and write what you would change at the end. Anything you want changed goes to the design page named in the row, so it can be looked at without a real week of data.

## Before you start

1. Android: `npm run android` (the build now includes the vibration module), then `npm start`.
2. iPhone: `npm run start:go` and scan the code. (Vibration works there with no rebuild.)
3. Design pages with sample data, open from **Settings → Developer tools** on either phone, or in a browser with `npm run web:setup && npm run web`: **Home design** (every state of Home and its sheets), **Plan design**, **Brain design** (every hat, color, and room, free to try).

| Item | Value |
|---|---|
| Android phone and version | |
| iPhone and iOS version | |
| Date reviewed | |

## 1. The brain and its states

| Check | Expected | Android | iPhone |
|---|---|---|---|
| Home design: Thriving, Calm, Tired, Frazzled, Exhausted | Five clearly different looks. Cover the color with your thumb (or use grayscale in your phone's accessibility settings): you can still tell all five apart by the face, the cloud, and the posture | | |
| Each state also has its name in words under the brain | "Thriving", "Calm", "Tired", "Frazzled", "Exhausted", with the number | | |
| Paused, Stale, iPhone with no Android | A badge on the brain (bars, clock, or question mark), a neutral backdrop for paused, and the reason in words | | |
| Idle motion | Breathing and blinking, nothing jerky; the brain never jumps between looks | | |
| Phone setting "Remove animations" / "Reduce motion" on | A still brain; the recovery moment does not play | | |
| Settings → "Keep the brain still" | Same as above, without changing the phone setting | | |

## 2. Moments from real events

| Check | Expected | Android | iPhone |
|---|---|---|---|
| Start a focus session | "Focus counting" banner (on the iPhone: "Focus counting on the timer") | | |
| Let a block finish | "Block 1 done", the brain hops with sparkles, one small vibration, once | | |
| Stay away from tracked apps for 10 minutes (Android) | "Break counted" appears at the 10-minute mark, not before | | |
| Same break, reopen the app | The hop does not play a second time for the same break | | |
| Settings → "Gentle vibrations" off | No vibration anywhere; banners still appear | | |
| Paused or stale brain | No moment at all | | |

## 3. Cosmetics

| Check | Expected | Android | iPhone |
|---|---|---|---|
| Shop: tap each item | The brain at the top tries it on; nothing is bought | | |
| Hats: party, beanie, crown, sprout | Each sits on the head, sinks and leans with the body, and sways a little | | |
| Colors: mint, lavender, sunny | The body changes; eyes, brows, and mouth keep their color | | |
| Rooms: cozy corner, garden, starry night | The room stays still while the brain breathes; a worn-out brain still looks worn-out in every room (a light wash of the state color) | | |
| Buy something with enough coins | It is bought and put on straight away; the balance drops | | |
| Not enough coins | The button is disabled and says how many more coins you need | | |
| Home and the session result | The brain wears what you chose | | |

## 4. Reading it

| Check | Expected | Android | iPhone |
|---|---|---|---|
| Phone font size at the largest setting (Android: Display size and text; iPhone: Larger Text, accessibility sizes) | Home, the shop, Settings, the plan page, and setup are all readable; nothing is cut off; buttons grow instead of clipping text | | |
| Secondary (grey) text in daylight | Readable without squinting | | |
| Every button is easy to hit with a thumb | Nothing smaller than a fingertip | | |
| Two taps or fewer from Home to: focus, shop, settings, insights, plan, the brain explanation | All reachable | | |

## 5. A screen reader (TalkBack on Android, VoiceOver on iPhone)

| Check | Expected | Android | iPhone |
|---|---|---|---|
| Swipe through Home | Name, coins ("85 coins. Open the shop"), settings, then the brain described in words including what it wears, its state, today's numbers as sentences ("5 openings") | | |
| Every button says what it does | No "button" or "unlabeled" announcements | | |
| Open a sheet | Focus stays inside it; "Close" is announced | | |
| A moment appears | It is announced once ("Break counted. 10 minutes away…") | | |
| Plan page | Headings to jump between; the ratings say whether they are selected; errors are announced | | |

## 6. Speed

| Check | Expected | Android | iPhone |
|---|---|---|---|
| Scroll Home with the brain animating | Smooth; no stutter you can feel | | |
| Open and close the shop, Insights, and Settings | Sheets open without delay | | |
| Switch hats and rooms quickly in the shop | The brain keeps up | | |
| The oldest phone you own (if you have one) | Still smooth, or tell me the model | | |

The emulator numbers I measured are in PLAN.md (Phase 6 status). An emulator draws with software, so a real phone should be faster; this row is where that gets confirmed.

## What you would change

Write it here, with the screen and the state. Anything about the brain's drawing is in `src/ui/brain/{palette,expression,posture,cosmetics}.ts`; anything about colors, type, and spacing is in `src/ui/theme.ts`.

- Brain (colors, proportions, expressions, effects):
- Hats, colors, rooms (and any you would like added):
- Home layout:
- Wording or tone:
- Anything that felt slow or hard to use:

## Sign-off

- [ ] I have looked at it on both phones and I am happy with how it looks and feels (or the changes above are done).
