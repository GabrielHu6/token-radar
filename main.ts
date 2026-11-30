// Token Radar, model radar-2 (Node 22, standard library only).
//
// The program reads the sealed snapshot from /input/snapshot.json (or --input <file|dir>), scores every
// pre-token protocol with the comps-calibrated model in lib/model.ts, writes the ranked board to
// /output/board.json, and copies this repository's dashboard/ and screenshots/ to /output. Last, it writes
// /output/dossier.json, the summary the judge reads, with the vendored make.fun library.
//
// The dashboard is a static page, no framework and no network: dashboard/index.html, dashboard/app.css
// and dashboard/app.js read /output/data.js, which this program writes from the same board. The board
// covers the whole 40-protocol watchlist plus every rankable pre-token protocol below the floor.
//
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

/** The scorer's own caps (reference/gate.json): the text cap shapes the bytes, the rest refuse. */
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** --name <value> out of the arguments, or the fallback. */
function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  return withEquals === undefined ? fallback : withEquals.slice(name.length + 3);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));

/**
 * The sealed snapshot is the model's only input, so refuse a malformed one
 * before it can poison the board: every protocol needs a slug, a name, a
 * category, at least one chain and a positive TVL, and the watchlist must
 * name protocols that are actually in the snapshot. A bad row is reported
 * by slug so the failure points at the input, not at the model.
 */
function validateSnapshot(snap: ReturnType<typeof parseSnapshot>): string | null {
  const seen = new Set<string>();
  for (const p of snap.protocols) {
    if (!p.slug || seen.has(p.slug)) return `protocol with a missing or repeated slug: ${p.slug || '(none)'}`;
    seen.add(p.slug);
    if (!p.name) return `protocol ${p.slug} has no name`;
    if (!p.category) return `protocol ${p.slug} has no category`;
    if (!Array.isArray(p.chains) || p.chains.length === 0) return `protocol ${p.slug} names no chain`;
    if (!(p.tvl_usd > 0)) return `protocol ${p.slug} has a TVL that is not positive: ${p.tvl_usd}`;
    if (p.change_7d !== undefined && p.change_7d !== null && !Number.isFinite(p.change_7d)) return `protocol ${p.slug} has a non-finite 7-day change`;
    if (p.listed_at !== undefined && p.listed_at !== null && p.listed_at.length === 0) return `protocol ${p.slug} has an empty listed_at`;
  }
  for (const w of snap.watchlist) {
    if (!seen.has(w)) return `watchlist names ${w}, which is not in the snapshot`;
  }
  if (snap.watchlist.length === 0) return 'the snapshot names no watchlist protocol';
  return null;
}
const snapshotIssue = validateSnapshot(snapshot);
if (snapshotIssue !== null) {
  process.stderr.write(`token radar: the snapshot fails validation: ${snapshotIssue}\n`);
  process.exit(2);
}
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: the model wrote a board the gate refuses: ${issue}\n`);
  process.exit(1);
}

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board })}\n`);

/**
 * Read the board back from disk and re-check its shape before anything
 * else ships: ranks must run 1..N in order and the implied values must
 * never rise as the rank grows. The model already guarantees both, but
 * a corrupt write or a bad merge would otherwise slip through silently.
 */
const written = JSON.parse(readFileSync(join(out, 'board.json'), 'utf8')) as { rows: { rank: number; implied_value_usd: number }[] };
for (let i = 0; i < written.rows.length; i += 1) {
  const row = written.rows[i];
  if (row.rank !== i + 1) {
    process.stderr.write(`token radar: board.json row ${i} has rank ${row.rank}, expected ${i + 1}\n`);
    process.exit(2);
  }
  if (i > 0 && row.implied_value_usd > written.rows[i - 1].implied_value_usd) {
    process.stderr.write(`token radar: board.json values rise at rank ${row.rank}\n`);
    process.exit(2);
  }
}
writeFileSync(join(out, 'data.js'), dataScript(radar));

/** Copy one directory's regular files into `to`, skipping names that start with a dot. */
function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

/**
 * The dashboard is part of the hand-in, so make sure its three files are
 * actually there before the run copies them: a missing index.html, app.css
 * or app.js would ship a broken dashboard and only fail at the gate.
 * Each file must exist, be a regular file and hold at least one byte.
 */
function dashboardIssue(): string | null {
  for (const name of ['index.html', 'app.css', 'app.js']) {
    const path = join(here, 'dashboard', name);
    if (!existsSync(path)) return `dashboard/${name} is missing`;
    if (!statSync(path).isFile()) return `dashboard/${name} is not a file`;
    if (statSync(path).size === 0) return `dashboard/${name} is empty`;
  }
  return null;
}
const dashboardProblem = dashboardIssue();
if (dashboardProblem !== null) {
  process.stderr.write(`token radar: ${dashboardProblem}\n`);
  process.exit(2);
}

copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) {
  process.stderr.write(`token radar: screenshots/ holds ${shots.length} image${shots.length === 1 ? '' : 's'}: hand in 3, the board, a detail view and a filtered view\n`);
  process.exit(1);
}
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) {
    process.stderr.write(`token radar: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters\n`);
    process.exit(1);
  }
}

/**
 * A screenshot the gate refuses wastes the whole run, so check each one
 * here instead of finding out at submission: a PNG under 512 KiB whose
 * long edge is at most 1440 px and whose short edge is at least 800 px.
 * The width and height sit at bytes 16-23 of the PNG header, big-endian,
 * after the 8-byte signature and the 8-byte IHDR length-and-type.
 */
const SHOT_MAX_BYTES = 524_288;
const SHOT_LONG_EDGE = 1440;
const SHOT_SHORT_EDGE = 800;
function shotIssue(name: string): string | null {
  const path = join(here, 'screenshots', name);
  const bytes = readFileSync(path);
  if (bytes.length > SHOT_MAX_BYTES) return `screenshots/${name} is ${bytes.length} bytes, over the 512 KiB cap`;
  if (bytes.length < 33 || bytes[0] !== 0x89 || bytes[1] !== 0x50 || bytes[2] !== 0x4e || bytes[3] !== 0x47) {
    return `screenshots/${name} is not a PNG file`;
  }
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  const longEdge = Math.max(width, height);
  const shortEdge = Math.min(width, height);
  if (longEdge > SHOT_LONG_EDGE) return `screenshots/${name} is ${width}x${height}: the long edge is over 1440 px`;
  if (shortEdge < SHOT_SHORT_EDGE) return `screenshots/${name} is ${width}x${height}: the short edge is under 800 px`;
  return null;
}
for (const name of shots) {
  const issue = shotIssue(name);
  if (issue !== null) {
    process.stderr.write(`token radar: ${issue}\n`);
    process.exit(1);
  }
}

// The dossier is written last: the scorer rebuilds it from this /output and compares bytes.
writeFileSync(join(out, 'dossier.json'), buildDossier(out, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SCREENSHOT_CAPS, dashboard: { max_files: 400, max_bytes: 4_194_304 } }));

/**
 * The run's own summary, printed after the dossier so a human can see at a
 * glance what the board says without opening board.json: the top 5 rows by
 * implied launch value, each with its rank, slug, value and whether it is
 * on the watchlist, plus the watchlist coverage the gate checks.
 */
function topSummary(): string {
  const lines: string[] = [];
  for (const row of board.slice(0, 5)) {
    const value = `$${row.implied_value_usd.toLocaleString('en-US')}`;
    const mark = row.on_watchlist ? 'watchlist' : 'below the floor';
    lines.push(`  #${row.rank} ${row.slug} ${value} (${mark})`);
  }
  const covered = board.filter((r) => r.on_watchlist).length;
  lines.push(`  watchlist covered: ${covered}/${snapshot.watchlist.length}`);
  return lines.join('\n');
}

process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ${board.length} rows scored (${radar.early_size} early, ${radar.live_size} live set aside)\n` +
    `token radar: top 5 by implied launch value:\n${topSummary()}\n` +
    `token radar: wrote ${join(out, 'board.json')}, ${join(out, 'data.js')}, ${join(out, 'dashboard')} (3 files), ${join(out, 'screenshots')} (${shots.length} images) and ${join(out, 'dossier.json')}\n`,
);
