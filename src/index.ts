export function nightLedgerStatus(): string {
  return "NightLedger crew ready";
}
import {appendFileSync, mkdirSync} from 'node:fs';
import {createSonarClient} from './sonar.js';
import {createGitRunner, createPrOpener, createTestRunner, createTirionRunner} from './runners.js';
import {runNightShift} from './pipeline.js';
export async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run') || process.env.NIGHTLEDGER_DRY_RUN === '1';
  const token = process.env.SONAR_TOKEN;
  if (!token) { console.error('SONAR_TOKEN is required'); process.exit(1); }
  const projectKey = process.env.SONAR_PROJECT_KEY;
  if (!projectKey) { console.error('SONAR_PROJECT_KEY is required'); process.exit(1); }
  const repoPath = process.env.TARGET_REPO ?? process.cwd();
  const maxIssues = Number(process.env.MAX_ISSUES ?? 10);
  const ts = new Date().toISOString().replace(/[:.]/g, '-');
  const runDir = 'runs/' + ts;
  mkdirSync(runDir, {recursive: true});
  const ledgerPath = runDir + '/ledger.jsonl';
  const reportPath = runDir + '/morning-report.md';
  const runLogPath = runDir + '/run.log';
  const log = (line: string) => { appendFileSync(runLogPath, line + '\n'); };
  log('night shift started (dry-run=' + dryRun + ')');
  const sonar = createSonarClient({baseUrl: 'https://sonarcloud.io', projectKey, token});
  const result = await runNightShift({
    sonar, repoPath, maxIssues, dryRun,
    git: createGitRunner(),
    tirion: createTirionRunner(),
    testRunner: createTestRunner(),
    openPr: createPrOpener(repoPath),
    ledgerPath, reportPath, log
  });
  log('night shift finished: ' + result.entries + ' entries');
  console.log('NightLedger run in ' + runDir + ' — ' + result.entries + ' ledger entries; decisions: ' + JSON.stringify(result.decisions));
}
if (process.argv[1] && import.meta.url === 'file://' + process.argv[1]) { void main(); }
