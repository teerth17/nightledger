import {runScout, type ScoutOutput} from './agents/scout.js';
import {runFixer, type FixerResult, type GitRunner, type TirionRunner} from './agents/fixer.js';
import {runGatekeeper, type GatekeeperResult} from './agents/gatekeeper.js';
import {runReporter} from './agents/reporter.js';
import {createLedger, type Ledger} from './ledger.js';
import {classify, MAX_ATTEMPTS, MAX_FILES, MAX_LINES} from './guardrails.js';
import type {Decision, GateStatus, NewLedgerEntry, PrOpenInput, PrOpenResult, SonarCounts, SonarIssue} from './types.js';
import type {SonarClient} from './sonar.js';
export interface NightShiftConfig{sonar:SonarClient;repoPath:string;maxIssues?:number;dryRun?:boolean;git?:GitRunner;tirion?:TirionRunner;testRunner?:(repoPath:string)=>Promise<{ok:boolean;output?:string}>;openPr?:(input:PrOpenInput)=>Promise<PrOpenResult>;ledgerPath:string;reportPath:string;idempotencyKeyFor?:(issueKey:string)=>string;log?:(line:string)=>void}
export interface NightShiftResult{entries:number;decisions:Partial<Record<Decision,number>>;dryRun:boolean}
interface EntryExtra{fix?:FixerResult;gate?:GatekeeperResult|null;durationMs?:number;claim?:string}
function idempotencyKeyForIssue(config:NightShiftConfig,issueKey:string):string{return config.idempotencyKeyFor?.(issueKey)??('issue:'+issueKey)}
function fileOf(issue:SonarIssue):string{return issue.component.split(':').pop()??issue.component}
async function captureSonarCounts(sonar:SonarClient):Promise<SonarCounts>{try{const r=await sonar.searchOpenIssues();if(r.ok){let open=0;for(const i of r.issues){if(classify(i)==='fixable')open++;}return {open,total:r.issues.length};}}catch{}return {open:0,total:0}}
async function captureGateStatus(sonar:SonarClient):Promise<GateStatus|null>{try{const g=await sonar.getQualityGate();if(g.ok)return {status:g.status};}catch{}return null}
async function appendEntry(ledger:Ledger,config:NightShiftConfig,issue:SonarIssue,decision:Decision,extra?:EntryExtra):Promise<void>{
 const sonarBefore=await captureSonarCounts(config.sonar);
 const sonarAfter=await captureSonarCounts(config.sonar);
 const gateBefore=await captureGateStatus(config.sonar);
 const gateAfter=extra?.gate?{status:extra.gate.gateStatus}:await captureGateStatus(config.sonar);
 const entry:NewLedgerEntry={issueKey:issue.key,rule:issue.rule,file:fileOf(issue),claim:extra?.claim??'',branch:extra?.fix?.branch??null,diff:extra?.fix?.diff??null,testsBefore:null,testsAfter:null,sonarBefore,sonarAfter,gateBefore,gateAfter,decision,attempts:extra?.fix?.attempts??0,durationMs:extra?.durationMs??0,idempotencyKey:idempotencyKeyForIssue(config,issue.key)};
 await ledger.append(entry);
}
async function ensureEntry(ledger:Ledger,config:NightShiftConfig,issue:SonarIssue,decision:Decision,extra?:EntryExtra):Promise<void>{
 if(ledger.hasCompleted(idempotencyKeyForIssue(config,issue.key)))return;
 await appendEntry(ledger,config,issue,decision,extra);
}
async function processIssue(ledger:Ledger,config:NightShiftConfig,issue:SonarIssue):Promise<void>{
 if(ledger.hasCompleted(idempotencyKeyForIssue(config,issue.key)))return;
 if(config.dryRun){await ensureEntry(ledger,config,issue,'skipped');return}
 const start=Date.now();
 try{
  const fix=await runFixer({issue,repoPath:config.repoPath,maxAttempts:MAX_ATTEMPTS,maxFilesPerFix:MAX_FILES,maxLinesPerFix:MAX_LINES,tirion:config.tirion,git:config.git});
  let gate:GatekeeperResult|null=null;
  if(fix.decision==='fixed'){gate=await runGatekeeper({repoPath:config.repoPath,testRunner:config.testRunner,sonar:config.sonar});}
  let decision:Decision=fix.decision==='fixed'&&gate&&gate.decision==='pr-ready'?'fixed':'failed';
  let claim:string|undefined;
  if(decision==='fixed'&&config.openPr&&fix.branch){
   const pr=await config.openPr({issue,branch:fix.branch,testsPassed:gate?gate.testsPassed:false,ledgerNote:'ledger: '+issue.key});
   if(pr.ok){claim=pr.prUrl;config.log?.('pr opened for '+fix.branch);}
   else{decision='failed';claim=pr.error??'pr open failed';config.log?.('pr open failed: '+(claim));}
  }
  if(decision==='fixed'&&!claim){decision='failed';claim='no pr url';}
  if(decision==='failed'&&claim===undefined){claim=fix?.reason??gate?.reason??'decision failed';}
  await ensureEntry(ledger,config,issue,decision,{fix,gate,durationMs:Date.now()-start,claim});
 }catch{
  try{await ensureEntry(ledger,config,issue,'failed',{claim:'error'});}catch{}
 }finally{
  if(config.git){
   try{await config.git.checkoutMain(config.repoPath);}catch{}
  }
 }
}
export async function runNightShift(config:NightShiftConfig):Promise<NightShiftResult>{
 const ledger=createLedger(config.ledgerPath);
 const log=(line:string)=>{config.log?.(line);};
 let scout:ScoutOutput;
 try{scout=await runScout({sonar:config.sonar,maxIssues:config.maxIssues});}
 catch(e){scout={error:e instanceof Error?e.message:'error',queue:[],needsHuman:[],skipped:[]};}
 if(scout.error){log('scout error: '+scout.error);}
 else{log('scout: '+scout.queue.length+' queued, '+scout.needsHuman.length+' needs-human, '+scout.skipped.length+' skipped');}
 for(const q of scout.queue){
  try{await processIssue(ledger,config,q.issue);}
  catch(e){log('issue '+q.issue.key+' failed: '+(e instanceof Error?e.message:'error'));}
 }
 for(const h of scout.needsHuman){
  try{await ensureEntry(ledger,config,h.issue,'needs-human');}catch{}
 }
 for(const s of scout.skipped){
  try{await ensureEntry(ledger,config,s.issue,'skipped');}catch{}
 }
 runReporter({ledger,outputPath:config.reportPath});
 const entries=ledger.readAll();
 const decisions:Partial<Record<Decision,number>>={};
 for(const e of entries){decisions[e.decision]=(decisions[e.decision]??0)+1;}
 return{entries:entries.length,decisions,dryRun:!!config.dryRun};
}
