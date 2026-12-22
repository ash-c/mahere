import { randomUUID } from 'node:crypto';
import type { Config, Context } from '@netlify/functions';
import { Hono } from 'hono';
import { handle } from 'hono/netlify';

// Temporary probe: compares background work with and without context.waitUntil.
interface Run {
  mode: string;
  startedAt: number;
  ticks: number[];
  fetchStatus?: number;
  finishedAfterMs?: number;
}

const instance = randomUUID();
const runs = new Map<string, Run>();
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const work = async (run: Run, healthUrl: string) => {
  for (let i = 0; i < 5; i += 1) {
    await sleep(1000);
    run.ticks.push(Date.now() - run.startedAt);
  }
  run.fetchStatus = (await fetch(healthUrl)).status;
  run.finishedAfterMs = Date.now() - run.startedAt;
};

const app = new Hono<{ Bindings: { context: Context } }>().basePath('/wait-until-probe');

app.get('/start/:mode', (c) => {
  const mode = c.req.param('mode') === 'wait' ? 'wait' : 'control';
  const id = randomUUID();
  const run: Run = { mode, startedAt: Date.now(), ticks: [] };
  runs.set(id, run);
  const promise = work(run, new URL('/api/health', c.req.url).href).catch(() => undefined);
  const waitUntilType = typeof c.env.context.waitUntil;
  if (mode === 'wait') {
    c.env.context.waitUntil(promise);
  }
  return c.json({ id, instance, mode, waitUntilType });
});

app.get('/read/:id', (c) =>
  c.json({
    instance,
    readAfterMs: Date.now() - (runs.get(c.req.param('id'))?.startedAt ?? Date.now()),
    run: runs.get(c.req.param('id')) ?? null,
  }),
);

export const config: Config = { path: '/wait-until-probe/*' };

export default handle(app);
