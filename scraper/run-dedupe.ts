// The semantic merge runner. It reads the offer pool, finds the clusters the
// identity rules call possible duplicates, asks the model on this machine's
// gateway whether the members are one product, and stores the decisions so
// every later sweep and discovery keeps the merge.
//
// Run it with: node --experimental-strip-types scraper/run-dedupe.ts
//
// It runs on the host, not on GitHub Actions, because the gateway that answers
// the question listens on the loopback interface and holds the unified key.

import { readUnifiedKey } from './host/unified-key.mjs';
import {
  buildComparisonPrompt,
  clustersOf,
  memberOf,
  parseVerdict,
  planMerges,
} from './dedupe.ts';
import type { DedupeCluster, DedupeMember, DedupeVerdict, MergePlan } from './dedupe.ts';
import { loadWatchlist } from './watchlist.ts';
import { WorkerClient } from './worker-client.ts';

const GATEWAY_URL = (process.env.GATEWAY_URL ?? 'http://127.0.0.1:3001').replace(/\/$/, '');
const MODEL = process.env.DEDUPE_MODEL ?? 'auto:SolarSizer';
// The confidence below which the model's "same" is an abstention.
const CONFIDENCE_FLOOR = Number(process.env.DEDUPE_CONFIDENCE_FLOOR ?? 0.7);
// The members one call may hold, so a run cannot spend the day on one cluster.
const ROUNDS = Number(process.env.DEDUPE_MEMBERS ?? 40);

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function main(): Promise<void> {
  const workerUrl = process.env.WORKER_URL;
  const adminKey = process.env.ADMIN_PASSWORD;
  if (!workerUrl || !adminKey) {
    throw new Error('WORKER_URL and ADMIN_PASSWORD must be set.');
  }

  // The unified key is read from the gateway database, the same way the
  // enrichment drainer reads it, so it never leaves this machine.
  // An operator can hand the key over, and the fallback reads it from the
  // gateway database the same way the enrichment drainer does.
  const unifiedKey = process.env.UNIFIED_KEY?.trim() || readUnifiedKey();
  if (!unifiedKey) {
    throw new Error('the gateway has no unified key yet');
  }

  const client = new WorkerClient(workerUrl, adminKey);
  const watchlist = await loadWatchlist();

  const offers = await client.listOffers();
  const members: DedupeMember[] = [];
  for (const offer of offers) {
    const member = memberOf(offer as never, watchlist.aliases);
    if (member) members.push(member);
  }

  const clusters = clustersOf(members);
  console.log(`offers ${offers.length}, ids ${members.length}, clusters ${clusters.length}`);

  const stored = await client.mergeDecisions();
  let asked = 0;
  const decisions: Array<{ loser_key: string; survivor_key: string; confidence: number; reason: string }> = [];

  for (const cluster of clusters) {
    if (asked >= ROUNDS) break;
    // The reference is the member with the most offers, because the row with
    // the most evidence is the one a human wants to keep.
    const ordered = [...cluster.members].sort((a, b) => b.canonical_id.length - a.canonical_id.length);
    const reference = ordered[0];
    const verdicts: DedupeVerdict[] = [];

    for (const member of ordered.slice(1)) {
      if (asked >= ROUNDS) break;
      asked += 1;
      const verdict = await ask(unifiedKey, reference, member);
      verdicts.push(verdict);
      // One request per second, the same pacing the crawler keeps.
      await sleep(1000);
    }

    const plan: MergePlan = planMerges(cluster, verdicts, CONFIDENCE_FLOOR);
    for (const [loser, survivor] of plan) {
      if (stored.get(loser) === survivor) continue;
      const verdict = verdicts.find((entry) => entry.member_key === loser);
      decisions.push({
        loser_key: loser,
        survivor_key: survivor,
        confidence: verdict?.confidence ?? 0,
        reason: verdict?.reason ?? '',
      });
    }
  }

  const saved = await client.saveMergeDecisions(decisions);
  console.log(
    `asked ${asked}, decided ${decisions.length}, stored ${saved}, already stored ${stored.size}`,
  );
}


async function ask(
  unifiedKey: string,
  reference: DedupeMember,
  member: DedupeMember,
): Promise<DedupeVerdict> {
  const fallback: DedupeVerdict = {
    member_key: member.key,
    reference_key: reference.key,
    same: false,
    confidence: 0,
    reason: 'the gateway could not be reached',
  };
  try {
    const response = await fetch(`${GATEWAY_URL}/v1/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${unifiedKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        model: MODEL,
        temperature: 0,
        max_tokens: 200,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: buildComparisonPrompt(reference, member) },
            ],
          },
        ],
      }),
      signal: AbortSignal.timeout(60_000),
    });
    if (!response.ok) {
      return { ...fallback, reason: `the gateway answered status ${response.status}` };
    }
    const body = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = body.choices?.[0]?.message?.content ?? '';
    return parseVerdict(content, member, reference);
  } catch (error) {
    return {
      ...fallback,
      reason: error instanceof Error ? error.message.slice(0, 200) : String(error).slice(0, 200),
    };
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
