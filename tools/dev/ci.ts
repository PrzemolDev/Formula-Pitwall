/**
 * Wyniki GitHub Actions jako dowód w audycie. Liczy się tylko przebieg, który pobrał dokładnie ten commit: `push` na
 * develop albo main i ręczne uruchomienie. Przebieg pull requesta sprawdza próbne scalenie z inną zawartością, więc
 * trafia do raportu jako informacja, ale niczego nie zastępuje.
 */
import { spawnSync } from 'node:child_process';

export const WORKFLOW = '.github/workflows/testy.yml';
export const SHARDS = 6;

export interface Run {
  readonly id: number;
  readonly event: string;
  readonly status: string;
  readonly conclusion: string | null;
  readonly head_sha: string;
  readonly path: string;
  readonly html_url: string;
  readonly run_attempt?: number;
}
export interface Job {
  readonly name: string;
  readonly status: string;
  readonly conclusion: string | null;
  readonly head_sha: string;
  readonly html_url: string;
  readonly started_at?: string | null;
  readonly completed_at?: string | null;
  readonly labels?: readonly string[];
  readonly steps?: ReadonlyArray<{ readonly name: string; readonly conclusion: string | null }>;
}

/** Zadanie audytu, które w Actions robi dokładnie to samo polecenie. */
export interface Twin {
  readonly task: string;
  readonly job: string;
  readonly step: string;
}
export const TWINS: readonly Twin[] = [
  { task: 'typy', job: 'Typy i format', step: 'npm run typecheck' },
  ...Array.from({ length: SHARDS }, (_, i) => ({
    task: `testy-${i + 1}`,
    job: `Testy ${i + 1} z ${SHARDS}`,
    step: `npx vitest run --shard=${i + 1}/${SHARDS}`,
  })),
];

export type Proof =
  | { readonly state: 'dobry'; readonly url: string; readonly seconds: number; readonly why: string }
  | { readonly state: 'trwa'; readonly url: string; readonly why: string }
  | { readonly state: 'brak'; readonly url?: string; readonly why: string };

export interface Place {
  readonly node: string;
  readonly platform: string;
}

/** Czy plik przebiegu w badanym commicie nadal robi to, co zakłada audyt. */
export function sameWork(workflow: string | null, here: Place): string | null {
  if (!workflow) return `w badanym commicie nie ma ${WORKFLOW}`;
  const node = /^\s*NODE:\s*'?(\d+)/m.exec(workflow)?.[1];
  if (node !== here.node.replace(/^v/, '').split('.')[0])
    return `Actions używa Node ${node ?? '?'}, a tu jest ${here.node}`;
  if (here.platform !== 'linux') return `Actions działa na Linuksie, a tu jest ${here.platform}`;
  const parts = Array.from({ length: SHARDS }, (_, i) => i + 1).join(', ');
  for (const text of [
    'npm run typecheck',
    `npx vitest run --shard=\${{ matrix.czesc }}/${SHARDS}`,
    `czesc: [${parts}]`,
  ])
    if (!workflow.includes(text)) return `w ${WORKFLOW} nie ma już „${text}”`;
  if (/continue-on-error:\s*true/.test(workflow)) return `${WORKFLOW} przepuszcza błędy (continue-on-error)`;
  return null;
}

/** Przebiegi, które naprawdę pobrały ten commit, od najnowszego. */
export const exactRuns = (runs: readonly Run[], sha: string): Run[] =>
  runs
    .filter((r) => r.head_sha === sha && r.path.split('@')[0] === WORKFLOW)
    .filter((r) => r.event === 'push' || r.event === 'workflow_dispatch')
    .sort((a, b) => b.id - a.id);

/** Dowód dla jednego zadania. Samo „zielono” nie wystarcza: musi się zgadzać commit, zadanie i krok z poleceniem. */
export function proofFor(twin: Twin, run: Run | undefined, jobs: readonly Job[], sha: string): Proof {
  if (!run) return { state: 'brak', why: 'Actions nie ma przebiegu dla tego commita' };
  const url = run.html_url;
  if (run.head_sha !== sha) return { state: 'brak', url, why: `przebieg dotyczy innego commita: ${run.head_sha}` };
  const job = jobs.find((j) => j.name === twin.job);
  if (!job)
    return run.status === 'completed'
      ? { state: 'brak', url, why: `w przebiegu nie ma zadania „${twin.job}”` }
      : { state: 'trwa', url, why: 'zadanie czeka w kolejce Actions' };
  if (job.head_sha !== sha) return { state: 'brak', url, why: `zadanie dotyczy innego commita: ${job.head_sha}` };
  if (job.status !== 'completed') return { state: 'trwa', url: job.html_url, why: 'zadanie jeszcze trwa w Actions' };
  if (job.conclusion !== 'success')
    return { state: 'brak', url: job.html_url, why: `wynik w Actions: ${job.conclusion ?? 'nieznany'}` };
  const step = job.steps?.find((s) => s.name.includes(twin.step));
  if (step?.conclusion !== 'success')
    return { state: 'brak', url: job.html_url, why: `brak potwierdzenia, że wykonał się krok „${twin.step}”` };
  const seconds = (Date.parse(job.completed_at ?? '') - Date.parse(job.started_at ?? '')) / 1000 || 0;
  return { state: 'dobry', url: job.html_url, seconds, why: `${run.event}, przebieg ${run.id}` };
}

/** Zapytanie do GitHuba: najpierw gh, które ma logowanie, a bez niego zwykłe zapytanie do publicznego repozytorium. */
function ask<T>(path: string): T {
  const tries = [
    ['gh', ['api', path]],
    [
      'curl',
      ['-sSf', '--max-time', '30', '-H', 'Accept: application/vnd.github+json', `https://api.github.com/${path}`],
    ],
  ] as const;
  let why = '';
  for (const [program, args] of tries) {
    const { status, stdout, stderr, error } = spawnSync(program, args, {
      ...{ encoding: 'utf8', timeout: 40_000, windowsHide: true, maxBuffer: 32e6 },
    });
    if (status === 0) return JSON.parse(stdout) as T;
    why = (error?.message ?? stderr ?? '').trim().split('\n')[0]!.slice(0, 200) || why;
  }
  throw new Error(why || 'GitHub nie odpowiada');
}

export interface Actions {
  readonly run: Run | undefined;
  readonly jobs: readonly Job[];
  /** Przebiegi, których nie wolno użyć, i dlaczego. */
  readonly refused: readonly string[];
  readonly trouble: string | null;
}
export function askActions(repo: string, sha: string): Actions {
  try {
    const { workflow_runs: runs } = ask<{ workflow_runs: Run[] }>(
      `repos/${repo}/actions/runs?head_sha=${sha}&per_page=50`,
    );
    const [run] = exactRuns(runs, sha);
    const jobs = run
      ? ask<{ jobs: Job[] }>(`repos/${repo}/actions/runs/${run.id}/jobs?per_page=100&filter=latest`).jobs
      : [];
    const refused = runs
      .filter((r) => r.event === 'pull_request')
      .map((r) => `${r.html_url}: sprawdził próbne scalenie pull requesta, a nie sam commit`);
    return { run, jobs, refused, trouble: null };
  } catch (e) {
    return { run: undefined, jobs: [], refused: [], trouble: e instanceof Error ? e.message : String(e) };
  }
}

export interface Pull {
  readonly number: number;
  readonly title: string;
  readonly merged: boolean;
  readonly head: { readonly sha: string };
  readonly merge_commit_sha: string | null;
}
/** Pull request z linku: jego commit i commit scalenia to zwykle dwa różne stany kodu. */
export function askPull(link: string): Pull | null {
  const m = /github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)/.exec(link);
  if (!m) return null;
  try {
    return ask<Pull>(`repos/${m[1]}/pulls/${m[2]}`);
  } catch {
    return null;
  }
}
