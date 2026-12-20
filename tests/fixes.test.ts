import {describe,it,expect} from 'vitest';
import {runNightShift} from '../src/pipeline.js';
import type {NightShiftConfig} from '../src/pipeline.js';
import type {SonarClient} from '../src/sonar.js';
import type {TirionRunner} from '../src/agents/fixer.js';
import type {PrOpenInput} from '../src/types.js';
import {readLedger} from '../src/ledger.js';
import {readFileSync} from 'node:fs';
import type {SonarIssue} from '../src/types.js';
const issueA:SonarIssue={key:'A1',rule:'typescript:S1128',title:'t',component:'p:src/a.ts',type:'CODE_SMELL'};
const issueB:SonarIssue={key:'A2',rule:'typescript:S1481',title:'t',component:'p:src/b.ts',type:'CODE_SMELL'};
const issueNeedsHuman:SonarIssue={key:'H1',rule:'typescript:S1128',title:'t',component:'p:src/h.ts',type:'VULNERABILITY'};
const issueSkipped:SonarIssue={key:'S1',rule:'typescript:S9999',title:'t',component:'p:src/s.ts',type:'CODE_SMELL'};
let seq=0;
function nextPath(base:string){return '/tmp/'+base+'-'+Date.now()+'-'+(++seq);}
function fakeSonar(issues:SonarIssue[]):SonarClient{
 return {async searchOpenIssues(){return {ok:true,issues};},async getQualityGate(){return {ok:true,status:'green'};}};
}
function fakeGit(calls:string[]){
 return {async createBranch(_repoPath:string,_branch:string){calls.push('createBranch');return {ok:true};},async diffStats(_repoPath:string){calls.push('diffStats');return {files:1,linesAdded:5,linesRemoved:0};},async commit(_repoPath:string,_issueKey:string,_rule:string){calls.push('commit');return {ok:true};},async checkoutMain(_repoPath:string){calls.push('checkoutMain');return {ok:true};}};
}
function fakeTirion(calls:string[],failFirst?:boolean):TirionRunner{
 let n=0;
 return {async run(_prompt:string,_timeoutMs:number,_repoPath?:string){calls.push('tirion');n++;return failFirst&&n===1?{ok:false,output:'boom'}:{ok:true,output:'done'};}};
}
function fakeTestRunner(calls:string[]){return async (_repoPath:string)=>{calls.push('test');return {ok:true};};}
function fakeOpenPr(calls:string[]):(input:PrOpenInput)=>Promise<{ok:boolean;error?:string;prUrl?:string}>{
 return async (input:PrOpenInput)=>{calls.push('pr:'+input.branch);return {ok:true,prUrl:'https://github.com/org/repo/pull/1'};};
}
function makeConfig(issues:SonarIssue[],overrides?:Partial<NightShiftConfig>){
 return {sonar:fakeSonar(issues),repoPath:'/tmp',ledgerPath:nextPath('fixes'),reportPath:nextPath('fixes'),...overrides};
}
describe('pipeline fixes',()=>{
 it('skipped and needs-human get 0 cooldown and are excluded from the pacing average',async()=>{
  const calls:string[]=[];
  const logs:string[]=[];
  const clock:any={t:1000000,now:()=>clock.t,sleep:async(ms:number)=>{clock.t+=ms;}};
  const cfg=makeConfig([issueA,issueNeedsHuman,issueSkipped],{
   deadlineMs:clock.t+10*60000,
   sleep:clock.sleep,
   now:clock.now,
   heartbeatIntervalMs:60000,
   git:fakeGit(calls),
   tirion:fakeTirion(calls),
   testRunner:fakeTestRunner(calls),
   openPr:fakeOpenPr(calls),
   log:(l:string)=>logs.push(l),
  });
  const r=await runNightShift(cfg);
  expect(r.decisions).toEqual({fixed:1,'needs-human':1,skipped:1});
  const cdLines=logs.filter(l=>l.includes('cooldown'));
  expect(cdLines.length).toBe(3);
  expect(cdLines[0]).toMatch(/cooldown 5m/);
  expect(cdLines[1]).toBe('cooldown 0m (reason: no model call (decision: needs-human))');
  expect(cdLines[2]).toBe('cooldown 0m (reason: no model call (decision: skipped))');
 });
 it('failed issue retried in verification reports fixed once with retry idempotency key, and resume skips it',async()=>{
  const calls:string[]=[];
  let tirionCalls=0;
  const tirion: TirionRunner={async run(){tirionCalls++;return tirionCalls<=2?{ok:false,output:'boom'}:{ok:true,output:'done'};}};
  const clock:any={t:1000000,now:()=>clock.t,sleep:async(ms:number)=>{clock.t+=ms;}};
  const cfg=makeConfig([issueA,issueB],{
   deadlineMs:clock.t+10*60000,
   sleep:clock.sleep,
   now:clock.now,
   heartbeatIntervalMs:60000,
   git:fakeGit(calls),
   tirion,
   testRunner:fakeTestRunner(calls),
   openPr:fakeOpenPr(calls),
  });
  const r=await runNightShift(cfg);
  expect(r.entries).toBe(2);
  expect(r.decisions).toEqual({fixed:2});
  const all=readLedger(cfg.ledgerPath as string);
  expect(all.length).toBe(3);
  const a1=all.filter(e=>e.issueKey==='A1');
  expect(a1.length).toBe(2);
  expect(a1[0].decision).toBe('failed');
  expect(a1[1].decision).toBe('fixed');
  expect(a1[1].idempotencyKey).toBe('issue:A1#retry');
  expect(a1[1].claim).toBe('https://github.com/org/repo/pull/1');
  const report=readFileSync(cfg.reportPath as string,'utf8');
  expect(report).toContain('https://github.com/org/repo/pull/1');
  expect(report).not.toContain('## failed');
  const tirionAfterFirst=tirionCalls;
  const cfg2=makeConfig([issueA,issueB],{
   ledgerPath:cfg.ledgerPath as string,
   reportPath:cfg.reportPath as string,
   deadlineMs:clock.t+10*60000,
   sleep:clock.sleep,
   now:clock.now,
   heartbeatIntervalMs:60000,
   git:fakeGit(calls),
   tirion,
   testRunner:fakeTestRunner(calls),
   openPr:fakeOpenPr(calls),
  });
  const r2=await runNightShift(cfg2);
  expect(r2.entries).toBe(2);
  expect(r2.decisions).toEqual({fixed:2});
  expect(tirionCalls).toBe(tirionAfterFirst);
 });
});
