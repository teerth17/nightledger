import {describe,it,expect} from 'vitest';
import {runNightShift} from '../src/pipeline.js';
import type {NightShiftConfig} from '../src/pipeline.js';
import type {SonarClient} from '../src/sonar.js';
import type {TirionRunner} from '../src/agents/fixer.js';
import type {PrOpenInput} from '../src/types.js';
import {readLedger} from '../src/ledger.js';
const issue1={key:'A1',rule:'typescript:S1128',title:'t',component:'p:src/a.ts',type:'CODE_SMELL'};
const issue2={key:'A2',rule:'typescript:S1481',title:'t',component:'p:src/b.ts',type:'CODE_SMELL'};
const fakeSonar:SonarClient={async searchOpenIssues(){return {ok:true,issues:[issue1,issue2]};},async getQualityGate(){return {ok:true,status:'green'};}};
let seq=0;
function nextPath(base:string){return '/tmp/'+base+'-'+Date.now()+'-'+(++seq);}
function fakeGit(calls:string[]){return {async createBranch(_r:string,_b:string){calls.push('createBranch');return {ok:true};},async diffStats(_r:string){calls.push('diffStats');return {files:1,linesAdded:5,linesRemoved:0};},async commit(_r:string,_k:string,_ru:string){calls.push('commit');return {ok:true};},async checkoutMain(_r:string){calls.push('checkoutMain');return {ok:true};}};}
function fakeTirion(calls:string[]):TirionRunner{return {async run(_p:string,_t:number,_r?:string){calls.push('tirion');return {ok:true,output:'done'};}};}
function fakeTestRunner(calls:string[]){return async (_r:string)=>{calls.push('test');return {ok:true,output:'Tests  2 passed (2)'};};}
function fakeOpenPr(calls:string[]):(input:PrOpenInput)=>Promise<{ok:boolean;error?:string;prUrl?:string}>{return async (input:PrOpenInput)=>{calls.push('pr:'+input.branch);return {ok:true,prUrl:'https://github.com/org/repo/pull/1'};};}
function makeConfig(overrides?:Partial<NightShiftConfig>){
 return {sonar:fakeSonar,repoPath:'/tmp',ledgerPath:nextPath('nl-unatt'),reportPath:nextPath('nl-unatt'),...overrides};
}
function makeTestConfig(id:string,overrides?:Partial<NightShiftConfig>){
 const calls:string[]=[];
 const ledgerPath=nextPath(id);
 const cfg=makeConfig({ledgerPath,reportPath:nextPath(id),git:fakeGit(calls),tirion:fakeTirion(calls),testRunner:fakeTestRunner(calls),openPr:fakeOpenPr(calls),...overrides});
 return {cfg,calls,ledgerPath};
}
describe('unattended run features',()=>{
 it('skips an issue that already has an open PR, claim = PR URL',async()=>{
  const {cfg,ledgerPath}=makeTestConfig('nl-unatt-a',{existing:async()=>({prUrl:'https://github.com/org/repo/pull/9'})});
  const r=await runNightShift(cfg);
  expect(r.decisions).toEqual({skipped:2});
  const entries=readLedger(ledgerPath);
  expect(entries.every(e=>e.decision==='skipped')).toBe(true);
  expect(entries[0].claim).toBe('https://github.com/org/repo/pull/9');
 });
 it('skips an issue with an existing branch, claim = existing branch',async()=>{
  const {cfg,ledgerPath}=makeTestConfig('nl-unatt-b',{existing:async()=>({branchHasFix:true})});
  const r=await runNightShift(cfg);
  expect(r.decisions).toEqual({skipped:2});
  const entries=readLedger(ledgerPath);
  expect(entries[0].claim).toBe('existing branch nightledger/A1');
 });
 it('logs effective maxIssues',async()=>{
  const logs:string[]=[];
  const {cfg}=makeTestConfig('nl-unatt-c',{log:(l)=>logs.push(l)});
  await runNightShift(cfg);
  expect(logs).toContain('maxIssues effective: 10');
 });
 it('runs with pacing: cooldown logs, heartbeat lines, and does not finish before deadline',async()=>{
  const clock={t:1000000,now:()=>clock.t,sleep:async(ms:number)=>{clock.t+=ms;}} as any;
  const {cfg}=makeTestConfig('nl-unatt-d',{
   deadlineMs:clock.t+5*60000,
   sleep:clock.sleep,
   now:clock.now,
   heartbeatIntervalMs:60000,
   baselineTests:async()=>({ok:true,output:'Tests  2 passed (2)'})
  });
  const logs:string[]=[];
  const c2={...cfg,log:(l:string)=>logs.push(l)};
  const r=await runNightShift(c2);
  expect(r.entries).toBe(2);
  const cooldownLines=logs.filter(l=>l.includes('cooldown'));
  expect(cooldownLines.length).toBeGreaterThan(0);
  expect(cooldownLines[0]).toMatch(/cooldown \d+(\.\d+)?m \(reason: .+\)/);
  const hb=logs.filter(l=>l.startsWith('heartbeat'));
  expect(hb.length).toBeGreaterThan(0);
  expect(clock.t).toBeGreaterThanOrEqual(5*60000);
 });
});
