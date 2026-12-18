import {describe,it,expect} from 'vitest';
import {runScout} from '../src/agents/scout.js';
import {runFixer} from '../src/agents/fixer.js';
import {runGatekeeper} from '../src/agents/gatekeeper.js';
import {runReporter} from '../src/agents/reporter.js';
import {createLedger} from '../src/ledger.js';
import {readFileSync} from 'node:fs';
const fakeSonar:any={searchOpenIssues:async()=>({ok:true,issues:[
 {key:'A1',rule:'typescript:S1128',title:'t',component:'p:src/a.ts',type:'CODE_SMELL',severity:'MAJOR'},
 {key:'A2',rule:'typescript:S1481',title:'t',component:'p:src/auth/a.ts',type:'CODE_SMELL'},
 {key:'A3',rule:'typescript:S2486',title:'t',component:'p:src/a.ts',type:'VULNERABILITY'}
]})};
const fakeGit:any={createBranch:async()=>({ok:true}),diffStats:async()=>({files:1,linesAdded:5,linesRemoved:0})};
const fakeTirion:any={run:async()=>({ok:true,output:'done'})};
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
  const f=await runFixer({issue:{key:'A1',rule:'typescript:S1128',title:'t',component:'p:src/a.ts',type:'CODE_SMELL'},repoPath:'/tmp',maxFilesPerFix:1,maxLinesPerFix:50,tirion:fakeTirion,git:fakeGit});
  expect(f.decision).toBe('fixed');
  expect(f.branch).toBe('nightledger/A1');
  expect(f.attempts).toBe(1);
 });
 it('fails when tirion never succeeds',async()=>{
  const t:any={run:async()=>({ok:false,output:''})};
  const f=await runFixer({issue:{key:'A1',rule:'typescript:S1128',title:'t',component:'p:src/a.ts',type:'CODE_SMELL'},repoPath:'/tmp',maxAttempts:2,tirion:t,git:fakeGit});
  expect(f.decision).toBe('failed');
  expect(f.attempts).toBe(2);
 });
});
describe('gatekeeper',()=>{
 it('pr-ready when tests pass and gate green',async()=>{
  const g=await runGatekeeper({repoPath:'/tmp',testRunner:async()=>({ok:true}),sonar:{getQualityGate:async()=>({ok:true,status:'green'})} as any});
  expect(g.decision).toBe('pr-ready');
 });
 it('rejected when tests fail',async()=>{
  const g=await runGatekeeper({repoPath:'/tmp',testRunner:async()=>({ok:false})});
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
