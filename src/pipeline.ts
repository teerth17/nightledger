import {runScout, type ScoutOutput} from './agents/scout.js';
import {runFixer, type FixerResult, type GitRunner, type TirionRunner, branchNameFor} from './agents/fixer.js';
import {runGatekeeper, type GatekeeperResult} from './agents/gatekeeper.js';
import {runReporter} from './agents/reporter.js';
import {createLedger, type Ledger} from './ledger.js';
import {MAX_ATTEMPTS, MAX_FILES, MAX_LINES} from './guardrails.js';
import {adaptiveCooldownMs, heartbeatLine} from './pacing.js';
import {captureSonarCounts, captureGateStatus, parseTestCounts} from './evidence.js';
import type {Decision, GateStatus, NewLedgerEntry, PrOpenInput, PrOpenResult, SonarCounts, SonarIssue, TestResult} from './types.js';
import type {SonarClient} from './sonar.js';
export interface ExistingIssueInfo{prUrl?:string;branchHasFix?:boolean;}
export interface NightShiftConfig{sonar:SonarClient;repoPath:string;maxIssues?:number;dryRun?:boolean;git?:GitRunner;tirion?:TirionRunner;testRunner?:(repoPath:string)=>Promise<{ok:boolean;output?:string}>;openPr?:(input:PrOpenInput)=>Promise<PrOpenResult>;ledgerPath:string;reportPath:string;idempotencyKeyFor?:(issueKey:string)=>string;log?:(line:string)=>void;deadlineMs?:number;sleep?:(ms:number)=>Promise<void>;now?:()=>number;existing?:(issue:SonarIssue)=>Promise<ExistingIssueInfo>;verifyPr?:(input:{issue:SonarIssue;branch:string})=>Promise<boolean>;baselineTests?:(repoPath:string)=>Promise<{ok:boolean;output?:string}>;heartbeatIntervalMs?:number;}
export interface NightShiftResult{entries:number;decisions:Partial<Record<Decision,number>>;dryRun:boolean}
interface EntryExtra{fix?:FixerResult;gate?:GatekeeperResult|null;durationMs?:number;claim?:string;sonarBefore?:SonarCounts;sonarAfter?:SonarCounts;gateBefore?:GateStatus|null;gateAfter?:GateStatus|null;testsBefore?:TestResult[]|null;testsAfter?:TestResult[]|null;}
interface ProcessOutcome{sonarChanged:boolean;rateLimited:boolean;prOpened:boolean;durationMs:number;}
interface PacedSleepOptions{ms:number;intervalMs:number;onTick:()=>void;sleep?:(ms:number)=>Promise<void>;now:()=>number;}
async function pacedSleep(opts:PacedSleepOptions):Promise<void>{
 let slept=0;
 while(slept<opts.ms){
  const step=Math.min(opts.intervalMs,opts.ms-slept);
  if(opts.sleep)await opts.sleep(step);else await new Promise(r=>setTimeout(r,step));
  slept+=step;
  opts.onTick();
 }
}
async function waitUntilDeadline(opts:{deadlineMs:number;intervalMs:number;onTick:()=>void;sleep?:(ms:number)=>Promise<void>;now:()=>number}):Promise<void>{
 let t=opts.now();
 while(t<opts.deadlineMs){
  const step=Math.min(opts.intervalMs,opts.deadlineMs-t);
  if(opts.sleep)await opts.sleep(step);else await new Promise(r=>setTimeout(r,step));
  opts.onTick();
  t=opts.now();
 }
}
function idempotencyKeyForIssue(config:NightShiftConfig,issueKey:string):string{return config.idempotencyKeyFor?.(issueKey)??('issue:'+issueKey)}
function fileOf(issue:SonarIssue):string{return issue.component.split(':').pop()??issue.component}
function looksLikeRateLimit(s:string):boolean{return /rate[ ._-]?limit|429/i.test(s);}
function formatCooldown(ms:number):string{const m=ms/60000;return Number.isInteger(m)?m+'m':m.toFixed(1)+'m';}
function testResultFromCounts(parsed:{passed:number;total:number}|null,command:string):TestResult|null{
 if(!parsed)return null;
 return{command,passed:parsed.passed===parsed.total,durationMs:0};
}
async function appendEntry(ledger:Ledger,config:NightShiftConfig,issue:SonarIssue,decision:Decision,extra?:EntryExtra):Promise<void>{
 let sonarBefore=extra?.sonarBefore??await captureSonarCounts(config.sonar);
 let gateBefore=extra?.gateBefore??await captureGateStatus(config.sonar);
 let sonarAfter=extra?.sonarAfter??await captureSonarCounts(config.sonar);
 let gateAfter=extra?.gateAfter??(extra?.gate?{status:extra.gate.gateStatus}:await captureGateStatus(config.sonar));
 const entry:NewLedgerEntry={issueKey:issue.key,rule:issue.rule,file:fileOf(issue),claim:extra?.claim??'',branch:extra?.fix?.branch??null,diff:extra?.fix?.diff??null,testsBefore:extra?.testsBefore??null,testsAfter:extra?.testsAfter??null,sonarBefore,sonarAfter,gateBefore,gateAfter,decision,attempts:extra?.fix?.attempts??0,durationMs:extra?.durationMs??0,idempotencyKey:idempotencyKeyForIssue(config,issue.key)};
 await ledger.append(entry);
}
async function ensureEntry(ledger:Ledger,config:NightShiftConfig,issue:SonarIssue,decision:Decision,extra?:EntryExtra):Promise<void>{
 if(ledger.hasCompleted(idempotencyKeyForIssue(config,issue.key)))return;
 await appendEntry(ledger,config,issue,decision,extra);
}
interface ProcessIssueOpts{baseline?:TestResult[]|null;baselineTried?:boolean;force?:boolean;}
async function processIssue(ledger:Ledger,config:NightShiftConfig,issue:SonarIssue,opts:ProcessIssueOpts):Promise<ProcessOutcome|null>{
 if(!opts?.force&&ledger.hasCompleted(idempotencyKeyForIssue(config,issue.key)))return null;
 if(config.existing){
  const ex=await config.existing(issue);
  if(ex&&(ex.prUrl!==undefined||ex.branchHasFix===true)){
   const claim=ex.prUrl??('existing branch '+branchNameFor(issue));
   await ensureEntry(ledger,config,issue,'skipped',{claim});
   return{sonarChanged:false,rateLimited:false,prOpened:false,durationMs:0};
  }
 }
 if(config.dryRun){
  await ensureEntry(ledger,config,issue,'skipped');
  return null;
 }
 const sonarBefore=await captureSonarCounts(config.sonar);
 const gateBefore=await captureGateStatus(config.sonar);
 const nowf=config.now??(()=>Date.now());
 const start=nowf();
 try{
  const fix=await runFixer({issue,repoPath:config.repoPath,maxAttempts:MAX_ATTEMPTS,maxFilesPerFix:MAX_FILES,maxLinesPerFix:MAX_LINES,tirion:config.tirion,git:config.git});
  let gate:null|GatekeeperResult=null;
  if(fix.decision==='fixed')gate=await runGatekeeper({repoPath:config.repoPath,testRunner:config.testRunner,sonar:config.sonar});
  let claim:string|undefined;
  let prOpened=false;
  let decision:Decision=fix.decision==='fixed'&&gate&&gate.decision==='pr-ready'?'fixed':'failed';
  if(decision==='fixed'&&config.openPr&&fix.branch){
   const pr=await config.openPr({issue,branch:fix.branch,testsPassed:gate?gate.testsPassed:false,ledgerNote:'ledger: '+issue.key});
   if(pr.ok){claim=pr.prUrl;prOpened=true;config.log?.('pr opened for '+fix.branch);}
   else{decision='failed';claim=pr.error??'pr open failed';config.log?.('pr open failed: '+(claim));}
  }
  if(decision==='fixed'&&claim===undefined){decision='failed';claim='no pr url';}
  if(decision==='failed'&&claim===undefined){claim=fix?.reason??gate?.reason??'decision failed';}
  const sonarAfter=await captureSonarCounts(config.sonar);
  const gateAfter=gate?{status:gate.gateStatus}:await captureGateStatus(config.sonar);
  let testsAfter:TestResult[]|null=null;
  if(gate){
   const parsedAfter=parseTestCounts(gate.testOutput);
   const trAfter=testResultFromCounts(parsedAfter,'target tests (gate)');
   if(trAfter)testsAfter=[trAfter];
  }
  let testsBefore=opts?.baseline??null;
  if(opts?.baselineTried&&!testsBefore){
   claim=claim?claim+' (testsBefore unparseable)':'(testsBefore unparseable)';
  }
  if(gate&&gate.testOutput!==undefined&&!testsAfter){
   claim=claim?claim+' (testsAfter unparseable)':'(testsAfter unparseable)';
  }
  const durationMs=nowf()-start;
  await ensureEntry(ledger,config,issue,decision,{fix,gate,durationMs,claim,sonarBefore,sonarAfter,gateBefore,gateAfter,testsBefore,testsAfter});
  const sonarChanged=sonarAfter.open!==sonarBefore.open||sonarAfter.total!==sonarBefore.total;
  const rateLimited=looksLikeRateLimit(fix?.reason??'')||looksLikeRateLimit(gate?.reason??'')||looksLikeRateLimit(claim??'');
  return{sonarChanged,rateLimited,prOpened,durationMs};
 }catch{
  try{await ensureEntry(ledger,config,issue,'failed',{claim:'error'});}catch{}
  return{sonarChanged:false,rateLimited:false,prOpened:false,durationMs:0};
 }finally{
  if(config.git){
   try{await config.git.checkoutMain(config.repoPath);}catch{}
  }
 }
}
export async function runNightShift(config:NightShiftConfig):Promise<NightShiftResult>{
 const ledger=createLedger(config.ledgerPath);
 const log=(line:string)=>{config.log?.(line);};
 log('maxIssues effective: '+(config.maxIssues??10));
 let baseline:TestResult[]|null=null;
 let baselineTried=false;
 if(!config.dryRun&&config.baselineTests){
  const t=await config.baselineTests(config.repoPath);
  const parsed=parseTestCounts(t&&t.output);
  const trMain=testResultFromCounts(parsed,'target tests (main)');
  baseline=trMain?[trMain]:null;
  if(parsed===null&&t&&t.output!==undefined)baselineTried=true;
 }
 let scout:ScoutOutput;
 try{
  scout=await runScout({sonar:config.sonar,maxIssues:config.maxIssues});
 }catch(e){
  scout={error:e instanceof Error?e.message:'error',queue:[],needsHuman:[],skipped:[]};
 }
 if(scout.error){log('scout error: '+scout.error);}
 else{log('scout: '+scout.queue.length+' queued, '+scout.needsHuman.length+' needs-human, '+scout.skipped.length+' skipped');}
 const nowf=config.now??(()=>Date.now());
 const startTime=nowf();
 const paced=config.deadlineMs!=null&&config.deadlineMs>startTime;
 let queueLeft=scout.queue.length;
 let processed=0;
 let durationSum=0;
 let heartbeatTick:()=>void=()=>{};
 if(paced){
  const makeTick=():()=>void=>{
   return ()=>{
    const t=nowf();
    const elapsed=t-startTime;
    const remaining=config.deadlineMs!-t;
    const decisions=ledger.readAll().length;
    log(heartbeatLine({elapsedMs:elapsed,remainingMs:remaining,queueLeft,decisionsSoFar:decisions}));
   };
  };
  heartbeatTick=makeTick();
 }
 for(let i=0;i<scout.queue.length;i++){
  const out=await processIssue(ledger,config,scout.queue[i].issue,{baseline,baselineTried});
  processed++;
  durationSum+=(out?.durationMs??0);
  queueLeft--;
  if(paced){
   const t=nowf();
   const remaining=config.deadlineMs!-t;
   const queued=scout.queue.length-(i+1);
   const avg=processed>0?durationSum/processed:0;
   const cd=adaptiveCooldownMs({remainingMs:remaining,queued,avgDurationMs:avg});
   const reason=(out&&out.sonarChanged)?'sonar re-analysis wait':'free-model rate-limit cooldown';
   log('cooldown '+formatCooldown(cd)+' (reason: '+reason+')');
   if(cd>0){
    await pacedSleep({ms:cd,intervalMs:config.heartbeatIntervalMs??60000,onTick:heartbeatTick,sleep:config.sleep,now:nowf});
   }
  }
 }
 for(const h of scout.needsHuman){
  try{await ensureEntry(ledger,config,h.issue,'needs-human');}catch{}
 }
 for(const s of scout.skipped){
  try{await ensureEntry(ledger,config,s.issue,'skipped');}catch{}
 }
 if(paced){
  // final verification phase: re-scan Sonar, verify opened PRs, retry failed issues once, heartbeat until deadline
  let scout2:ScoutOutput;
  try{
   scout2=await runScout({sonar:config.sonar,maxIssues:config.maxIssues});
  }catch(e){
   scout2={error:e instanceof Error?e.message:'error',queue:[],needsHuman:[],skipped:[]};
  }
  if(!scout2.error){log('verification: re-scan: '+scout2.queue.length+' queued, '+scout2.needsHuman.length+' needs-human, '+scout2.skipped.length+' skipped');}
  const issueByKey=new Map<string,SonarIssue>();
  for(const q of scout.queue)issueByKey.set(q.issue.key,q.issue);
  for(const h of scout.needsHuman)issueByKey.set(h.issue.key,h.issue);
  for(const s of scout.skipped)issueByKey.set(s.issue.key,s.issue);
  for(const e of ledger.readAll()){
   if(e.decision==='fixed'&&e.branch&&config.verifyPr){
    const issue=issueByKey.get(e.issueKey);
    if(!issue)continue;
    const ok=await config.verifyPr({issue,branch:e.branch});
    if(!ok)log('pr verify failed: '+e.branch);
   }
  }
  const retried=new Set<string>();
  for(const e of ledger.readAll()){
   if(e.decision==='failed'&&!retried.has(e.issueKey)){
    retried.add(e.issueKey);
    const issue=issueByKey.get(e.issueKey);
    if(issue){
     log('retry issue '+e.issueKey+' once');
     await processIssue(ledger,config,issue,{baseline,baselineTried,force:true});
    }
   }
  }
  if(config.deadlineMs){
   await waitUntilDeadline({deadlineMs:config.deadlineMs,intervalMs:config.heartbeatIntervalMs??60000,onTick:heartbeatTick,sleep:config.sleep,now:nowf});
  }
 }
 runReporter({ledger,outputPath:config.reportPath});
 const entries=ledger.readAll();
 const decisions:Partial<Record<Decision,number>>={};
 for(const e of entries){decisions[e.decision]=(decisions[e.decision]??0)+1;}
 return{entries:entries.length,decisions,dryRun:!!config.dryRun};
}
export function nightLedgerStatus(): string {
  return "NightLedger crew ready";
}
