/**
 * Fetches every link in the activity catalog and fails if any does not answer. Run before changing LINKS_VERIFIED_ON.
 *
 *   npm run check:links
 *
 * A site that refuses automated requests (403) is reported separately, because a person can usually still open it.
 */
import { CATALOG_LINKS, LINKS_VERIFIED_ON } from '../src/domain/alternatives/catalog';

const TIMEOUT_MS = 15_000;

async function probe(url: string): Promise<{ status: number | null; note: string }> {
  for (const method of ['HEAD', 'GET'] as const) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const response = await fetch(url, {
        method,
        redirect: 'follow',
        signal: controller.signal,
        headers: { 'User-Agent': 'Mozilla/5.0 (link check for a personal app)' },
      });
      // Some servers answer HEAD badly: try GET before giving up.
      if (method === 'HEAD' && response.status >= 400) continue;
      return { status: response.status, note: response.url !== url ? `→ ${response.url}` : '' };
    } catch (error) {
      if (method === 'GET') return { status: null, note: error instanceof Error ? error.message : String(error) };
    } finally {
      clearTimeout(timer);
    }
  }
  return { status: null, note: 'no answer' };
}

async function main() {
  const urls = [...new Map(CATALOG_LINKS.map((l) => [l.url, l])).values()];
  console.log(`Checking ${urls.length} links (last recorded as verified on ${LINKS_VERIFIED_ON}).\n`);
  let failed = 0;
  let blocked = 0;
  for (const link of urls) {
    const { status, note } = await probe(link.url);
    const good = status !== null && status < 400;
    const refused = status === 403 || status === 429;
    if (!good && !refused) failed += 1;
    if (refused) blocked += 1;
    console.log(`${good ? 'ok     ' : refused ? 'refused' : 'FAILED '} ${status ?? '---'} ${link.url} (${link.activityId}) ${note}`);
  }
  console.log(`\n${urls.length - failed - blocked} ok, ${blocked} refused automated requests, ${failed} failed.`);
  process.exit(failed > 0 ? 1 : 0);
}

void main();
