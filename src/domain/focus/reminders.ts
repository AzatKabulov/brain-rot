/** Reminder and notification copy for focus sessions. Local templates: no network, no AI (PRODUCT_SPEC §5.6). */

/** Shown one at a time, in turn, when a tracked app opens during a work block. */
export const REMINDER_MESSAGES = [
  'One check can become twenty minutes. Back to your focus block?',
  'You chose this time for yourself. Keep going.',
  'Your brain is recovering. Give it a little more space.',
] as const;

export const BLOCK_DONE_TEXT = 'Block complete! Take your break.';
export const BREAK_OVER_TEXT = "Break's over. Ready for the next block?";
export const SESSION_DONE_TEXT = 'Focus session complete! Come see what you earned.';

/** A reminder fires at most once per distraction episode, and not again within this long. */
export const REMINDER_COOLDOWN_MS = 5 * 60 * 1000;
