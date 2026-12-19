import {describe,it,expect} from 'vitest';
import {runNightShift} from '../src/pipeline.js';
import type {NightShiftConfig} from '../src/pipeline.js';
import type {SonarClient} from '../src/sonar.js';
import type {TirionRunner} from '../src/agents/fixer.js';
import {createLedger, readLedger} from '../src/ledger.js';
import type {NewLedgerEntry, PrOpenInput, SonarIssue} from '../src/types.js';
const issue1:SonarIssue={key:'A1',rule:'typescript:S1128',title:'t',component:'p:src/a.ts',type:'CODE_SMELL',severity:'MAJOR'};
const issue2:SonarIssue={key:'A2',rule:'typescript:S1481',title:'t',component:'p:src/auth/a.ts',type:'CODE_SMELL'};
const issue3:SonarIssue={key:'A3',rule:'typescript:S2486',title:'t',component:'p:src/b.ts',type:'VULNERABILITY'};
let seq=0;
function nextPath(base:string){return '/tmp/'+base+'-'+Date.now()+'-'+(++seq);}
function fakeSonar(issues:SonarIssue[]):SonarClient{
 return {async searchOpenIssues(){return {ok:true,issues};},async getQualityGate(){return {ok:true,status:'green'};}};
}
function fakeGit(calls:string[]){
 return {async createBranch(_repoPath:string,_branch:string){calls.push('createBranch');return {ok:true};},async diffStats(_repoPath:string){calls.push('diffStats');return {files:1,linesAdded:5,linesRemoved:0};},async commit(_repoPath:string,_issueKey:string,_rule:string){calls.push('commit');return {ok:true};},async checkoutMain(_repoPath:string){calls.push('checkoutMain');return {ok:true};}};
}
function fakeTirion(calls:string[],fail?:boolean):TirionRunner{
 return {async run(_prompt:string,_timeoutMs:number,_repoPath?:string){calls.push('tirion');return fail?{ok:false,output:''}:{ok:true,output:'done'};}};
}
function fakeTestRunner(calls:string[]){return async (_repoPath:string)=>{calls.push('test');return {ok:true};};}
function fakeOpenPr(calls:string[],fail?:boolean):(input:PrOpenInput)=>Promise<{ok:boolean;error?:string;prUrl?:string}>{
 return async (input:PrOpenInput)=>{calls.push('pr:'+input.branch);return fail?{ok:false,error:'gh error'}:{ok:true,prUrl:'https://github.com/org/repo/pull/1'};};
}
function makeConfig(issues:SonarIssue[],overrides?:Partial<NightShiftConfig>){
 return {sonar:fakeSonar(issues),repoPath:'/tmp',ledgerPath:'/tmp/nl-pipeline-test.jsonl',reportPath:'/tmp/nl-pipeline-test.md',...overrides};
}
function makeTestConfig(id:string,overrides?:Partial<NightShiftConfig>,tirionFail?:boolean){
 const calls:string[]=[];
 const ledgerPath=nextPath(id);
 const reportPath=nextPath(id);
 const cfg=makeConfig([issue1,issue2,issue3],{ledgerPath,reportPath,git:fakeGit(calls),tirion:fakeTirion(calls,tirionFail),testRunner:fakeTestRunner(calls),openPr:fakeOpenPr(calls),...overrides});
 return {cfg,calls,ledgerPath,reportPath};
}
describe('pipeline',()=>{
 it('processes the queue and records every decision type',async()=>{
  const {cfg,calls,ledgerPath}=makeTestConfig('nl-pipeline-a');

  const r=await runNightShift(cfg);
  expect(r.entries).toBe(3);
  expect(r.decisions).toEqual({fixed:1,'needs-human':2});
  expect(calls).toContain('createBranch');
  expect(calls).toContain('tirion');
  expect(calls).toContain('test');
  expect(calls).toContain('pr:nightledger/A1');
  const entries=readLedger(ledgerPath);
  expect(entries.map(e=>e.decision)).toEqual(['fixed','needs-human','needs-human']);
  expect(entries[0].claim).toBe('https://github.com/org/repo/pull/1');
 });
 it('skips issues already completed (idempotent resume)',async()=>{
  const {cfg,calls,ledgerPath}=makeTestConfig('nl-pipeline-b');
  const pre:NewLedgerEntry={issueKey:'A1',rule:'typescript:S1',file:'a.ts',claim:'',branch:null,diff:null,testsBefore:null,testsAfter:null,sonarBefore:{open:0,total:0},sonarAfter:{open:0,total:0},gateBefore:null,gateAfter:null,decision:'fixed',attempts:1,durationMs:5,idempotencyKey:'issue:A1'};
  createLedger(ledgerPath).append(pre);

  const r=await runNightShift(cfg);
  expect(r.entries).toBe(3);
  expect(r.decisions).toEqual({fixed:1,'needs-human':2});
  expect(calls).toEqual([]);
  expect(readLedger(ledgerPath).length).toBe(3);
 });
 it('isolates per-issue failure',async()=>{
  const {cfg,calls,ledgerPath}=makeTestConfig('nl-pipeline-c',undefined,true);
  const r=await runNightShift(cfg);
  expect(r.entries).toBe(3);
  expect(r.decisions).toEqual({failed:1,'needs-human':2});
  expect(calls).toContain('createBranch');
  expect(calls).toContain('tirion');
  expect(calls).not.toContain('test');
  expect(calls).not.toContain('pr:nightledger/A1');
  const entries=readLedger(ledgerPath);
  expect(entries[0].claim).toContain('tirion attempts failed');
 });
 it('dry-run makes no mutating calls',async()=>{
  const {cfg,calls}=makeTestConfig('nl-pipeline-d',{dryRun:true});
  const r=await runNightShift(cfg);
  expect(calls).toEqual([]);
  expect(r.entries).toBe(3);
  expect(r.decisions).toEqual({skipped:1,'needs-human':2});
 });
 it('records pr open failure as failed with reason',async()=>{
  const calls2:string[]=[];
  const failOpenPr=fakeOpenPr(calls2,true);
  const {cfg,ledgerPath}=makeTestConfig('nl-pipeline-e',{openPr:failOpenPr});
  const calls=calls2;
  const r=await runNightShift(cfg);
  expect(r.decisions).toEqual({failed:1,'needs-human':2});
  expect(calls).toContain('pr:nightledger/A1');
  const entries=readLedger(ledgerPath);
  expect(entries.map(e=>e.decision)).toEqual(['failed','needs-human','needs-human']);
  expect(entries[0].claim).toBe('gh error');
 });
 it('records tirion failure reason in ledger claim',async()=>{
  const t:any={run:async(_p:string,_t:number,_r?:string)=>({ok:false,output:'boom out',stderr:'boom err'})};
  const {cfg,ledgerPath}=makeTestConfig('nl-pipeline-g',{tirion:t});
  const r=await runNightShift(cfg);
  expect(r.decisions).toEqual({failed:1,'needs-human':2});
  const entries=readLedger(ledgerPath);
  expect(entries[0].claim).toContain('tirion attempts failed');
  expect(entries[0].claim).toContain('boom out');
  expect(entries[0].claim).toContain('boom err');
 });
 it('tests run on fix branch; checkoutMain in finally',async()=>{
  const calls:string[]=[];
  let sawMain=false;
  const cfg=makeConfig([issue1],{ledgerPath:nextPath('o'),reportPath:nextPath('o'),git:fakeGit(calls),tirion:fakeTirion(calls),testRunner:async()=>{sawMain=calls.includes('checkoutMain');calls.push('test');return {ok:true};},openPr:fakeOpenPr(calls)});
  await runNightShift(cfg);
  expect(sawMain).toBe(false);
  expect(calls.indexOf('test')).toBeLessThan(calls.indexOf('checkoutMain'));
  expect(calls[calls.length-1]).toBe('checkoutMain');
 });
});
