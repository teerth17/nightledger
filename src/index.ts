import {createSonarClient} from './sonar.js';
import {createGitRunner, createPrOpener, createTestRunner, createTirionRunner, runCmd} from './runners.js';
import {runNightShift, type NightShiftConfig, type ExistingIssueInfo} from './pipeline.js';
import {resolveRunDir,loadRunState,saveRunState,createRunState,targetMinutesFromEnv} from './runstate.js';
import {createRunLog} from './runlog.js';
import {branchNameFor} from './agents/fixer.js';
import type {SonarIssue} from './types.js';
async function existingFor(repoPath:string,issue:SonarIssue):Promise<ExistingIssueInfo>{
 const branch=branchNameFor(issue);
 const b=await runCmd('git',['-C',repoPath,'rev-parse','--verify',branch]);
 const branchHasFix=b.ok;
 let prUrl: string|undefined;
 try{
  const p=await runCmd('gh',['pr','list','--head',branch,'--json','url','--limit','1'],{cwd:repoPath});
  if(p.ok){
   const j=JSON.parse(p.stdout) as Array<{url?:string}>;
   if(Array.isArray(j)&&j.length>0)prUrl=j[0]?.url;
  }
 }catch{/*gh unavailable*/}
 return{prUrl,branchHasFix};
}
async function verifyPr(repoPath:string,input:{issue:SonarIssue;branch:string}):Promise<boolean>{
 try{
  const p=await runCmd('gh',['pr','list','--head',input.branch,'--json','url','--limit','1'],{cwd:repoPath});
  if(!p.ok)return false;
  const j=JSON.parse(p.stdout) as Array<{url?:string}>;
  return Array.isArray(j)&&j.length>0;
 }catch{return false;}
}
export async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run') || process.env.NIGHTLEDGER_DRY_RUN === '1';
  const token = process.env.SONAR_TOKEN;
  if (!token) { console.error('SONAR_TOKEN is required'); process.exit(1); }
  const projectKey = process.env.SONAR_PROJECT_KEY;
  if (!projectKey) { console.error('SONAR_PROJECT_KEY is required'); process.exit(1); }
  const repoPath = process.env.TARGET_REPO ?? process.cwd();
  const maxIssues = Number(process.env.MAX_ISSUES ?? '10');
  const targetMinutes = targetMinutesFromEnv();
  const runDir = resolveRunDir();
  let state = loadRunState(runDir);
  if (!state) { state = createRunState(targetMinutes); saveRunState(runDir, state); }
  const runLog = createRunLog(runDir + '/run.log');
  const log = (line: string) => { runLog.log(line); };
  log('maxIssues effective: ' + maxIssues);
  log('run started (dry-run=' + (dryRun ? 1 : 0) + ') in ' + runDir);
  const ledgerPath = runDir + '/ledger.jsonl';
  const reportPath = runDir + '/morning-report.md';
  const deadlineMs = Date.parse(state.deadline);
  const sonar = createSonarClient({baseUrl: 'https://sonarcloud.io', projectKey, token});
  const paced = state.targetMinutes > 0;
  const config: NightShiftConfig = {
    sonar, repoPath, maxIssues, dryRun,
    git: createGitRunner(),
    tirion: createTirionRunner(),
    testRunner: createTestRunner(),
    openPr: createPrOpener(repoPath),
    ledgerPath, reportPath, log,
    deadlineMs: paced ? deadlineMs : undefined,
    sleep: paced ? (async (ms: number) => { await new Promise((r) => setTimeout(r, ms)); }) : undefined,
    baselineTests: createTestRunner(),
    existing: (issue: SonarIssue) => existingFor(repoPath, issue),
    verifyPr: (input: {issue: SonarIssue;branch: string}) => verifyPr(repoPath, input)
  };
  const result = await runNightShift(config);
  log('night shift finished: ' + result.entries + ' entries');
  console.log('NightLedger run in ' + runDir + ' — ' + result.entries + ' ledger entries; decisions: ' + JSON.stringify(result.decisions));
}
if (process.argv[1] && import.meta.url === 'file://' + process.argv[1]) { void main(); }
