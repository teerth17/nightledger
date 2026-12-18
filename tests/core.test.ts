import {describe,it,expect} from 'vitest';
import {classify,limits,canAttempt,withinBudget,safety} from '../src/guardrails.js';
import {createLedger,readLedger,hasCompletedLedger} from '../src/ledger.js';
import {generateMorningReport} from '../src/report.js';
import type {LedgerEntry} from '../src/types.js';
function entry(over:Partial<LedgerEntry>):LedgerEntry{
 return{timestamp:'2026-01-01T00:00:00.000Z',issueKey:'A1',rule:'typescript:S1',file:'src/a.ts',claim:'c',branch:null,diff:null,testsBefore:null,testsAfter:null,sonarBefore:{open:0,total:0},sonarAfter:{open:0,total:0},gateBefore:null,gateAfter:null,decision:'fixed',attempts:0,durationMs:0,idempotencyKey:'k1',...over};
}
describe('guardrails',()=>{
 function mkIssue(rule:string,component:string,type:string,title?:string){return{component,rule,type,...(title?{title}:{})};}
 const classifyCases=[
  {input:mkIssue('typescript:S1128','proj:src/a.ts','CODE_SMELL'),expected:'fixable'},
  {input:mkIssue('typescript:S3516','proj:src/a.ts','CODE_SMELL'),expected:'fixable'},
  {input:mkIssue('typescript:S3923','proj:src/a.ts','CODE_SMELL'),expected:'fixable'},
  {input:mkIssue('typescript:S3516','proj:src/api/routes.ts','CODE_SMELL','function is always returning the same value'),expected:'fixable'},
  {input:mkIssue('typescript:S3923','proj:src/api/utils.ts','BUG','branches are identical'),expected:'fixable'},
  {input:mkIssue('typescript:S3516','proj:src/auth/login.ts','CODE_SMELL'),expected:'needs-human'},
  {input:mkIssue('typescript:S3923','proj:src/payment/invoice.ts','BUG'),expected:'needs-human'},
  {input:mkIssue('typescript:S1128','proj:src/a.ts','BUG'),expected:'fixable'},
  {input:mkIssue('typescript:S1128','proj:src/auth/login.ts','CODE_SMELL'),expected:'needs-human'},
  {input:mkIssue('typescript:S1128','proj:src/a.ts','VULNERABILITY'),expected:'needs-human'},
  {input:mkIssue('typescript:S1','proj:src/a.ts','CODE_SMELL'),expected:'excluded'}
 ];
 it('classifies cases',()=>{
  for(const c of classifyCases){
   expect(classify(c.input)).toBe(c.expected);
  }
 });
 it('limits allow/deny',()=>{
  expect(limits({files:1,linesAdded:10,linesRemoved:5}).ok).toBe(true);
  expect(limits({files:2,linesAdded:10,linesRemoved:5}).ok).toBe(false);
  expect(limits({files:1,linesAdded:60,linesRemoved:0}).ok).toBe(false);
 });
 it('attempt cap',()=>{
  expect(canAttempt(0)).toBe(true);
  expect(canAttempt(1)).toBe(true);
  expect(canAttempt(2)).toBe(false);
 });
 it('budget cap',()=>{
  expect(withinBudget(5)).toBe(true);
  expect(withinBudget(11)).toBe(false);
 });
 it('safety aggregates reasons',()=>{
  const s=safety({component:'proj:src/auth/a.ts',rule:'typescript:S1',type:'CODE_SMELL'},{files:5,linesAdded:1,linesRemoved:1});
  expect(s.allowed).toBe(false);
  expect(s.reasons.length).toBeGreaterThan(0);
 });
});
describe('ledger',()=>{
 it('appends and is idempotent',()=>{
  const p='/tmp/nl-ledger-test.jsonl';
  const l=createLedger(p);
  const e1=entry({issueKey:'A1',idempotencyKey:'k1'});
  const a=l.append(e1);
  const b=l.append(entry({issueKey:'A1',idempotencyKey:'k1'}));
  expect(b).toBe(a);
  expect(l.readAll().length).toBe(1);
  expect(l.hasCompleted('k1')).toBe(true);
  expect(hasCompletedLedger(p,'k1')).toBe(true);
  expect(readLedger(p).length).toBe(1);
 });
});
describe('report',()=>{
 it('generates summary for all decisions',()=>{
  const entries=[entry({issueKey:'A1',decision:'fixed'}),entry({issueKey:'A2',decision:'failed'}),entry({issueKey:'A3',decision:'skipped'}),entry({issueKey:'A4',decision:'needs-human'})];
  const md=generateMorningReport(entries);
  expect(md).toContain('# NightLedger Morning Report');
  expect(md).toContain('- Fixed: 1');
  expect(md).toContain('- Failed: 1');
  expect(md).toContain('- Skipped: 1');
  expect(md).toContain('- Needs-human: 1');
  expect(md).toContain('### A1');
  expect(md).toContain('### A4');
 });
});
