/** A unique, sortable-by-time id. Not cryptographic: ids only need to be unique across this person's devices. */
export function newId(prefix: string): string {
  const time = Date.now().toString(36);
  const random = Array.from({ length: 4 }, () =>
    Math.floor(Math.random() * 36 ** 4)
      .toString(36)
      .padStart(4, '0'),
  ).join('');
  return `${prefix}_${time}${random}`;
}
