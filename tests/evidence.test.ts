import {describe,it,expect} from 'vitest';
import {captureSonarCounts,captureGateStatus,parseTestCounts} from '../src/evidence.js';
import type {SonarClient} from '../src/sonar.js';
const fakeSonar:SonarClient={async searchOpenIssues(){return {ok:true,issues:[{key:'A1',rule:'typescript:S1128',title:'t',component:'p:src/a.ts',type:'CODE_SMELL'},{key:'A2',rule:'typescript:S1128',title:'t',component:'p:src/auth/a.ts',type:'CODE_SMELL'}]};},async getQualityGate(){return {ok:true,status:'green'};}};
describe('evidence',()=>{
 it('captureSonarCounts counts only fixable',async()=>{
  const c=await captureSonarCounts(fakeSonar);
  expect(c).toEqual({open:1,total:2});
 });
 it('captureGateStatus maps status',async()=>{
  const g=await captureGateStatus(fakeSonar);
  expect(g).toEqual({status:'green'});
 });
 it('parseTestCounts parses vitest output',()=>{
  expect(parseTestCounts('Tests  132 passed (132)')).toEqual({passed:132,total:132});
 });
 it('parseTestCounts parses jest output',()=>{
  expect(parseTestCounts('Tests: 5 passed, 2 total')).toEqual({passed:5,total:2});
 });
 it('parseTestCounts returns null when unparseable',()=>{
  expect(parseTestCounts('')).toBeNull();
  expect(parseTestCounts('no match here')).toBeNull();
  expect(parseTestCounts(undefined)).toBeNull();
 });
});
