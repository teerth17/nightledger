import {describe,it,expect} from 'vitest';
import {runScout} from '../src/agents/scout.js';
import {runFixer} from '../src/agents/fixer.js';
import {runGatekeeper} from '../src/agents/gatekeeper.js';
import {runReporter} from '../src/agents/reporter.js';
import {createLedger} from '../src/ledger.js';
import {readFileSync} from 'node:fs';
import {runCmd,prFileOf,prTitleFor,prBodyFor,prCreateArgs,pushBranchArgs,parsePrUrl,tirionArgs} from '../src/runners.js';
import type {PrOpenInput} from '../src/types.js';
const issueA1={key:'A1',rule:'typescript:S1128',title:'t',component:'p:src/a.ts',type:'CODE_SMELL'};
const fakeSonar:any={searchOpenIssues:async()=>({ok:true,issues:[
 {...issueA1,severity:'MAJOR'},
 {key:'A2',rule:'typescript:S1481',title:'t',component:'p:src/auth/a.ts',type:'CODE_SMELL'},
 {key:'A3',rule:'typescript:S2486',title:'t',component:'p:src/a.ts',type:'VULNERABILITY'}
]})};
let diffStatsResult:any=null;
function fakeGit(calls:string[]){
 return {async createBranch(_repoPath:string,_branch:string){calls.push('createBranch');return {ok:true};},async diffStats(_repoPath:string){calls.push('diffStats');return diffStatsResult;},async commit(_repoPath:string,_issueKey:string,_rule:string){calls.push('commit');return {ok:true};},async checkoutMain(_repoPath:string){calls.push('checkoutMain');return {ok:true};}};
}
function fakeTirion(calls:string[]){
 return {async run(_prompt:string,_timeoutMs:number,_repoPath?:string){calls.push('tirion');return {ok:true,output:'done'};}};
}
describe('scout',()=>{
 it('filters and ranks',async()=>{
  const s=await runScout({sonar:fakeSonar,maxIssues:10});
  expect(s.error).toBeNull();
  expect(s.queue.length).toBe(1);
  expect(s.needsHuman.length).toBe(2);
  expect(s.skipped.length).toBe(0);
 });
});
describe('fixer',()=>{
 it('fixes within guardrails',async()=>{
  const calls:string[]=[];
  diffStatsResult={files:1,linesAdded:5,linesRemoved:0};
  const f=await runFixer({issue:issueA1,repoPath:'/tmp',maxFilesPerFix:1,maxLinesPerFix:50,tirion:fakeTirion(calls),git:fakeGit(calls)});
  expect(f.decision).toBe('fixed');
  expect(f.branch).toBe('nightledger/A1');
  expect(f.attempts).toBe(1);
  expect(calls).toContain('commit');
  expect(calls).not.toContain('checkoutMain');
 });
 it('fails when tirion never succeeds',async()=>{
  const t:any={run:async(_prompt:string,_timeoutMs:number,_repoPath?:string)=>({ok:false,output:''})};
  const calls:string[]=[];
  const f=await runFixer({issue:issueA1,repoPath:'/tmp',maxAttempts:2,tirion:t,git:fakeGit(calls)});
  expect(f.decision).toBe('failed');
  expect(f.attempts).toBe(2);
  expect(f.reason).toContain('tirion attempts failed');
  expect(calls).not.toContain('commit');
 });
 it('does not commit when diff exceeds guardrails',async()=>{
  const calls:string[]=[];
  diffStatsResult={files:2,linesAdded:5,linesRemoved:0};
  const f=await runFixer({issue:issueA1,repoPath:'/tmp',maxFilesPerFix:1,maxLinesPerFix:50,tirion:fakeTirion(calls),git:fakeGit(calls)});
  expect(f.decision).toBe('failed');
  expect(f.reason).toBe('fix exceeds guardrails limits');
  expect(calls).not.toContain('commit');
 });
 it('fails with no changes and does not commit',async()=>{
  const calls:string[]=[];
  diffStatsResult={files:0,linesAdded:0,linesRemoved:0};
  const f=await runFixer({issue:issueA1,repoPath:'/tmp',maxFilesPerFix:1,maxLinesPerFix:50,tirion:fakeTirion(calls),git:fakeGit(calls)});
  expect(f.decision).toBe('failed');
  expect(f.reason).toBe('no changes');
  expect(calls).not.toContain('commit');
 });
});
describe('runners helpers',()=>{
 it('prFileOf, prTitleFor, prBodyFor, prCreateArgs, pushBranchArgs, parsePrUrl',async()=>{
  const issue={key:'A1',rule:'typescript:S1128',title:'t',component:'p:src/a.ts',type:'CODE_SMELL'};
  expect(prFileOf(issue)).toBe('src/a.ts');
  expect(prTitleFor(issue)).toBe('NightLedger fix: typescript:S1128 in src/a.ts');
  const input:PrOpenInput={issue,branch:'nightledger/A1',testsPassed:true,ledgerNote:'ledger: A1'};
  expect(prBodyFor(input)).toContain('A1');
  expect(prBodyFor(input)).toContain('typescript:S1128');
  expect(prBodyFor(input)).toContain('a.ts');
  expect(prBodyFor(input)).toContain('Tests passed: yes');
  expect(prBodyFor(input)).toContain('ledger: A1');
  expect(prBodyFor(input)).toContain('PR Sonar analysis is the real gate check');
  expect(prCreateArgs(input)).toEqual(['pr','create','--base','main','--head','nightledger/A1','--title','NightLedger fix: typescript:S1128 in src/a.ts','--body',prBodyFor(input)]);
  expect(pushBranchArgs('/repo','b')).toEqual(['-C','/repo','push','-u','origin','b']);
  expect(parsePrUrl('  \n line1 \n line2 \n')).toBe('line2');
 });
 it('runCmd passes cwd and timeout',async()=>{
  const r=await runCmd('node',['-e','process.stdout.write(process.cwd())'],{cwd:process.cwd()});
  expect(r.ok).toBe(true);
  expect(r.stdout).toBe(process.cwd());
  const t=await runCmd('node',['-e','setTimeout(()=>{},5000)'],{timeoutMs:100});
  expect(t.ok).toBe(false);
 });
});
describe('gatekeeper',()=>{
 it('pr-ready when tests pass and gate green',async()=>{
  const g=await runGatekeeper({repoPath:'/tmp',testRunner:async()=>({ok:true}),sonar:{getQualityGate:async()=>({ok:true,status:'green'})} as any});
  expect(g.decision).toBe('pr-ready');
  expect(g.testsPassed).toBe(true);
  expect(g.gateStatus).toBe('green');
 });
 it('pr-ready with target main gate status recorded even when main is red',async()=>{
  const g=await runGatekeeper({repoPath:'/tmp',testRunner:async()=>({ok:true}),sonar:{getQualityGate:async()=>({ok:true,status:'red'})} as any});
  expect(g.decision).toBe('pr-ready');
  expect(g.testsPassed).toBe(true);
  expect(g.gateStatus).toBe('red');
 });
 it('rejected when tests fail regardless of gate status',async()=>{
  const g=await runGatekeeper({repoPath:'/tmp',testRunner:async()=>({ok:false}),sonar:{getQualityGate:async()=>({ok:true,status:'green'})} as any});
  expect(g.decision).toBe('rejected');
 });
});
describe('reporter',()=>{
 it('writes morning report',async()=>{
  const p='/tmp/nl-report-ledger.jsonl';
  const l=createLedger(p);
  l.append({issueKey:'A1',rule:'typescript:S1128',file:'f',claim:'c',branch:null,diff:null,testsBefore:null,testsAfter:null,sonarBefore:{open:0,total:0},sonarAfter:{open:0,total:0},gateBefore:null,gateAfter:null,decision:'fixed',attempts:0,durationMs:0,idempotencyKey:'k1'});
  const out='/tmp/nl-report.md';
  runReporter({ledger:l,outputPath:out});
  const md=readFileSync(out,'utf8');
  expect(md).toContain('# NightLedger Morning Report');
 });
});

describe('tirion args and failure reasons',()=>{
 it('pins the model via --build-base-model',async()=>{
  expect(tirionArgs('p')).toEqual(['--build-base-model','recursive/flint-v1.1:free','--prompt','p','--access','workspace']);
  const prev=process.env.TIRION_MODEL;
  process.env.TIRION_MODEL='custom/model';
  try{
   expect(tirionArgs('p')).toEqual(['--build-base-model','custom/model','--prompt','p','--access','workspace']);
  }finally{
   if(prev===undefined)delete process.env.TIRION_MODEL;else process.env.TIRION_MODEL=prev;
  }
 });
 it('includes tirion stdout/stderr excerpt in failure reason',async()=>{
  const t:any={run:async(_p:string,_t:number,_r?:string)=>({ok:false,output:'boom out',stderr:'boom err'})};
  const f=await runFixer({issue:issueA1,repoPath:'/tmp',maxAttempts:1,tirion:t,git:fakeGit([])});
  expect(f.decision).toBe('failed');
  expect(f.reason).toContain('tirion attempts failed');
  expect(f.reason).toContain('boom out');
  expect(f.reason).toContain('boom err');
 });
 it('truncates tirion excerpt to 500 chars',async()=>{
  const long=Array.from({length:600},(_,i)=>'x'+i).join('');
  const t:any={run:async(_p:string,_t:number,_r?:string)=>({ok:false,output:long,stderr:''})};
  const f=await runFixer({issue:issueA1,repoPath:'/tmp',maxAttempts:1,tirion:t,git:fakeGit([])});
  expect(f.reason).not.toContain(long.slice(500));
  expect(f.reason).toContain(long.slice(0,500));
 });
});
