import type { VercelRequest, VercelResponse } from './_lib/types';

const phases = [
  'html', 'main', 'session-resolved', 'session-timeout', 'profile-request', 'profile-settled',
  'trainer-module-request', 'trainer-module', 'trainer-roster-request', 'trainer-roster-settled', 'trainer-ready',
  'athlete-module-request', 'athlete-module', 'athlete-plan-request', 'athlete-plan-settled', 'athlete-ready',
  'waiting-for-screen', 'monitoring', 'pwa-registration',
];
const assetNames = ['document', 'main', 'react', 'supabase', 'panel', 'monitoring', 'worker'];
const timingKeys = ['startMs', 'requestMs', 'firstByteMs', 'endMs', 'workerMs'];
const connections = ['slow-2g', '2g', '3g', '4g'];
const maxDuration = 30 * 60_000;
const maxBodySize = 4096;

function object(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function integer(value: unknown, maximum: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= maximum;
}

function numbers(value: unknown, keys: string[], maximum = maxDuration): Record<string, number> {
  const source = object(value);
  const result: Record<string, number> = {};
  for (const key of keys) {
    const candidate = source?.[key];
    if (integer(candidate, maximum)) result[key] = candidate;
  }
  return result;
}

function parseReport(value: unknown) {
  const report = object(value);
  if (!report) return;

  const { attempt, deployment, panel, outcome, elapsedMs, mobile, standalone, connection, online } = report;
  if (typeof attempt !== 'string' || !/^[a-f0-9-]{36}$/.test(attempt) ||
      typeof deployment !== 'string' || !/^dpl_[a-zA-Z0-9]{10,48}$/.test(deployment) ||
      (panel !== 'trainer' && panel !== 'athlete') ||
      (outcome !== 'pending' && outcome !== 'ready') ||
      !integer(elapsedMs, maxDuration) || elapsedMs <= 8000 ||
      typeof mobile !== 'boolean' || typeof standalone !== 'boolean' || typeof online !== 'boolean') return;

  const assets: Record<string, Record<string, number>> = {};
  const reportedAssets = object(report.assets);
  for (const name of assetNames) {
    const asset = object(reportedAssets?.[name]);
    if (!asset) continue;
    const sizes = numbers(asset, ['encodedBytes'], 10 * 1024 * 1024);
    assets[name] = { ...numbers(asset, timingKeys), ...sizes };
  }

  return {
    event: 'slow_dashboard_startup',
    attempt,
    deployment,
    panel,
    outcome,
    elapsedMs,
    mobile,
    standalone,
    connection: typeof connection === 'string' && connections.includes(connection) ? connection : null,
    online,
    phases: numbers(report.phases, phases),
    assets,
    longTasks: object(report.longTasks) ? numbers(report.longTasks, ['count', 'totalMs', 'maxMs']) : null,
  };
}

export default function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).end();
  }
  if (!req.headers.host || req.headers.origin !== `https://${req.headers.host}` ||
      (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')) {
    return res.status(403).end();
  }
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) return res.status(415).end();
  if (Number(req.headers['content-length']) > maxBodySize ||
      Buffer.byteLength(JSON.stringify(req.body) ?? '') > maxBodySize) return res.status(413).end();
  const report = parseReport(req.body);
  if (!report) return res.status(400).end();

  console.info(JSON.stringify(report));
  return res.status(204).end();
}
