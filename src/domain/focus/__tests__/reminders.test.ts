import {
  BLOCK_DONE_TEXT,
  BREAK_OVER_TEXT,
  REMINDER_COOLDOWN_MS,
  REMINDER_MESSAGES,
  SESSION_DONE_TEXT,
} from '../reminders';

describe('focus reminder copy and cooldown', () => {
  test('enforces the 5-minute cooldown and provides non-empty gentle copy', () => {
    expect(REMINDER_COOLDOWN_MS).toBe(5 * 60 * 1000);
    expect(REMINDER_MESSAGES.length).toBeGreaterThanOrEqual(3);
    for (const msg of [...REMINDER_MESSAGES, BLOCK_DONE_TEXT, BREAK_OVER_TEXT, SESSION_DONE_TEXT]) {
      expect(msg.trim().length).toBeGreaterThan(10);
      expect(msg).not.toMatch(/block(?:ed|ing)|limit|quota|dopamine|addict/i);
    }
  });
});
