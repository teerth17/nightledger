import {describe,it,expect} from 'vitest';
import {runNightShift} from '../src/pipeline.js';
import type {NightShiftConfig} from '../src/pipeline.js';
import type {SonarClient} from '../src/sonar.js';
import type {GitRunner, TirionRunner} from '../src/agents/fixer.js';
import {createLedger, readLedger} from '../src/ledger.js';
import type {NewLedgerEntry, SonarIssue} from '../src/types.js';
const issue1:SonarIssue={key:'A1',rule:'typescript:S1128',title:'t',component:'p:src/a.ts',type:'CODE_SMELL',severity:'MAJOR'};
const issue2:SonarIssue={key:'A2',rule:'typescript:S1481',title:'t',component:'p:src/auth/a.ts',type:'CODE_SMELL'};
const issue3:SonarIssue={key:'A3',rule:'typescript:S2486',title:'t',component:'p:src/b.ts',type:'VULNERABILITY'};
let seq=0;
function nextPath(base:string){return '/tmp/'+base+'-'+Date.now()+'-'+(++seq);}
function fakeSonar(issues:SonarIssue[]):SonarClient{
  return {async searchOpenIssues(){return {ok:true,issues};},async getQualityGate(){return {ok:true,status:'green'};}};
}
function fakeGit(calls:string[]):GitRunner{
  return {async createBranch(_repoPath:string,_branch:string){calls.push('createBranch');return {ok:true};},async diffStats(_repoPath:string){return {files:1,linesAdded:5,linesRemoved:0};}};
}
function fakeTirion(calls:string[],fail?:boolean):TirionRunner{
  return {async run(_prompt:string,_timeoutMs:number){calls.push('tirion');return fail?{ok:false,output:''}:{ok:true,output:'done'};}};
}
function fakeTestRunner(calls:string[]){return async (_repoPath:string)=>{calls.push('test');return {ok:true};};}
function fakeOpenPr(calls:string[]){return async (branch:string)=>{calls.push('pr:'+branch);return {ok:true};};}
function makeConfig(issues:SonarIssue[],overrides?:Partial<NightShiftConfig>){
  return {sonar:fakeSonar(issues),repoPath:'/tmp',ledgerPath:'/tmp/nl-pipeline-test.jsonl',reportPath:'/tmp/nl-pipeline-test.md',...overrides};
}
describe('pipeline',()=>{
  it('processes the queue and records every decision type',async()=>{
    const ledgerPath=nextPath('nl-pipeline-a');
    const reportPath=nextPath('nl-pipeline-a');
    const calls:string[]=[];
    const cfg=makeConfig([issue1,issue2,issue3],{ledgerPath,reportPath,git:fakeGit(calls),tirion:fakeTirion(calls),testRunner:fakeTestRunner(calls),openPr:fakeOpenPr(calls)});

    const r=await runNightShift(cfg);
    expect(r.entries).toBe(3);
    expect(r.decisions).toEqual({fixed:1,'needs-human':2});
    expect(calls).toContain('createBranch');
    expect(calls).toContain('tirion');
    expect(calls).toContain('test');
    expect(calls).toContain('pr:nightledger/A1');
    const entries=readLedger(ledgerPath);
    expect(entries.map(e=>e.decision)).toEqual(['fixed','needs-human','needs-human']);
  });
  it('skips issues already completed (idempotent resume)',async()=>{
    const ledgerPath=nextPath('nl-pipeline-b');
    const reportPath=nextPath('nl-pipeline-b');
    const pre:NewLedgerEntry={issueKey:'A1',rule:'typescript:S1',file:'a.ts',claim:'',branch:null,diff:null,testsBefore:null,testsAfter:null,sonarBefore:{open:0,total:0},sonarAfter:{open:0,total:0},gateBefore:null,gateAfter:null,decision:'fixed',attempts:1,durationMs:5,idempotencyKey:'issue:A1'};
    createLedger(ledgerPath).append(pre);
    const calls:string[]=[];
    const cfg=makeConfig([issue1,issue2,issue3],{ledgerPath,reportPath,git:fakeGit(calls),tirion:fakeTirion(calls),testRunner:fakeTestRunner(calls),openPr:fakeOpenPr(calls)});
    const r=await runNightShift(cfg);
    expect(r.entries).toBe(3);
    expect(r.decisions).toEqual({fixed:1,'needs-human':2});
    expect(calls).toEqual([]);
    expect(readLedger(ledgerPath).length).toBe(3);
  });
  it('isolates per-issue failure',async()=>{
    const ledgerPath=nextPath('nl-pipeline-c');
    const reportPath=nextPath('nl-pipeline-c');
    const calls:string[]=[];
    const cfg=makeConfig([issue1,issue2,issue3],{ledgerPath,reportPath,git:fakeGit(calls),tirion:fakeTirion(calls,true),testRunner:fakeTestRunner(calls),openPr:fakeOpenPr(calls)});
    const r=await runNightShift(cfg);
    expect(r.entries).toBe(3);
    expect(r.decisions).toEqual({failed:1,'needs-human':2});
    expect(calls).toContain('createBranch');
    expect(calls).toContain('tirion');
    expect(calls).not.toContain('test');
    expect(calls).not.toContain('pr:nightledger/A1');
  });
  it('dry-run makes no mutating calls',async()=>{
    const ledgerPath=nextPath('nl-pipeline-d');
    const reportPath=nextPath('nl-pipeline-d');
    const calls:string[]=[];
    const cfg=makeConfig([issue1,issue2,issue3],{dryRun:true,ledgerPath,reportPath,git:fakeGit(calls),tirion:fakeTirion(calls),testRunner:fakeTestRunner(calls),openPr:fakeOpenPr(calls)});
    const r=await runNightShift(cfg);
    expect(calls).toEqual([]);
    expect(r.entries).toBe(3);
    expect(r.decisions).toEqual({skipped:1,'needs-human':2});
  });
});
