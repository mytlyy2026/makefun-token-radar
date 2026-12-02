// Token Launch Radar — entry point (Node 22, standard library only).
//
// Reads the sealed snapshot (/input/snapshot.json, or --input <file|dir>),
// scores every pre-token protocol with the fitted model in lib/model.ts,
// and writes the deliverables into the output directory:
//   board.json    the ranked board, with the model and validation stated
//   data.js       the dashboard's dataset, generated from the same board
//   dashboard/    this repository's static page, copied through
//   screenshots/  this repository's three screenshots, copied through
//   dossier.json  buildDossier from vendor/makefun-board.ts, written last
//
// The program is deterministic: the same snapshot bytes produce the same
// output bytes on every run. Outside the grader's container,
// MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

/** The gate's caps, mirrored so a bad hand-in fails here first, not at grading. */
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const DASHBOARD_CAPS = { max_files: 400, max_bytes: 4_194_304 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** Read `--name value` or `--name=value` from the arguments, else the fallback. */
function argValue(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const inline = process.argv.find((a) => a.startsWith(`--${name}=`));
  return inline === undefined ? fallback : inline.slice(name.length + 3);
}

const inputArg = argValue('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input\n`);
  process.exit(2);
}
const outDir = argValue('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: refusing to write a board the gate rejects: ${issue}\n`);
  process.exit(1);
}

mkdirSync(outDir, { recursive: true });

// board.json carries the rows plus the model's own account of itself: the
// fit, the validation figures and the lane reconciliation, so a reader of
// the file alone can check every claim the dashboard makes.
const boardDocument = {
  model_version: radar.model_version,
  as_of: radar.as_of,
  source: radar.source,
  method:
    'implied = round(exp(a + b*ln TVL) * launch odds * growth tilt); the power law is OLS-fitted on traded anchors with a positive recorded market cap; launch odds are the category token-record base rate shrunk toward the global rate, times an age factor; the growth tilt is 1 + clamp(change_7d,-50,100)/100*0.25',
  fit: radar.fit,
  validation: radar.validation,
  reconciliation: radar.reconciliation,
  rows: board,
};
writeFileSync(join(outDir, 'board.json'), `${JSON.stringify(boardDocument)}\n`);
writeFileSync(join(outDir, 'data.js'), dataScript(radar));

/** Copy a directory's regular files into the output, skipping dot names. */
function copyPlainFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from).sort()) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

const pageFiles = copyPlainFiles(join(here, 'dashboard'), join(outDir, 'dashboard'));
const pageShapeOk =
  pageFiles.includes('index.html') && pageFiles.some((f) => f.endsWith('.css')) && pageFiles.some((f) => f.endsWith('.js'));
if (!pageShapeOk) {
  process.stderr.write('token radar: dashboard/ must hold index.html plus at least one .css and one .js file\n');
  process.exit(1);
}
const shots = copyPlainFiles(join(here, 'screenshots'), join(outDir, 'screenshots'));
if (shots.length < 3 || shots.length > 4) {
  process.stderr.write(`token radar: screenshots/ holds ${shots.length} images: hand in 3 or 4 (board, detail, filtered)\n`);
  process.exit(1);
}
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) {
    process.stderr.write(`token radar: screenshots/${name}: names are letters, digits and . _ -, 1 to 128 characters\n`);
    process.exit(1);
  }
}

// The dossier is written last: the scorer rebuilds it from this same output
// directory and compares it byte for byte.
writeFileSync(
  join(outDir, 'dossier.json'),
  buildDossier(outDir, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SCREENSHOT_CAPS, dashboard: DASHBOARD_CAPS }),
);

const rec = radar.reconciliation;
process.stdout.write(
  `token radar: ${rec.total} protocols reconciled (traded ${rec.traded}, ranked ${rec.ranked}, wrapped/staked set aside ${rec.wrapped}, other set aside ${rec.other}); watchlist ${rec.watchlist_ranked}/${snapshot.watchlist.length} ranked\n` +
    `token radar: power law fitted on ${radar.fit.anchors} anchors (a=${radar.fit.a}, b=${radar.fit.b}); leave-one-out median fold ${radar.validation.loo_median_fold}\n` +
    `token radar: wrote board.json (${board.length} rows), data.js, dashboard/ (${pageFiles.length} files), screenshots/ (${shots.length} images), dossier.json\n`,
);
