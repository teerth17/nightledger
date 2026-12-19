import {describe,it,expect} from 'vitest';
import {targetMinutesFromEnv,resolveRunDir,createRunState,loadRunState,saveRunState} from '../src/runstate.js';
describe('runstate',()=>{
 it('targetMinutesFromEnv defaults to 0',()=>{
  expect(targetMinutesFromEnv({})).toBe(0);
 });
 it('parses valid value',()=>{
  expect(targetMinutesFromEnv({NIGHTLEDGER_RUN_MINUTES:'90'})).toBe(90);
 });
 it('rejects invalid',()=>{
  expect(targetMinutesFromEnv({NIGHTLEDGER_RUN_MINUTES:'abc'})).toBe(0);
  expect(targetMinutesFromEnv({NIGHTLEDGER_RUN_MINUTES:'-5'})).toBe(0);
 });
 it('createRunState with injected now',()=>{
  const t=new Date('2026-01-01T00:00:00Z');
  const s=createRunState(90,()=>t);
  expect(s.targetMinutes).toBe(90);
  expect(s.startedAt).toBe('2026-01-01T00:00:00.000Z');
  expect(s.deadline).toBe('2026-01-01T01:30:00.000Z');
 });
 it('saveRunState and loadRunState roundtrip',()=>{
  const dir='/tmp/nl-runstate-test';
  saveRunState(dir,{startedAt:'2026-01-01T00:00:00.000Z',deadline:'2026-01-01T01:00:00.000Z',targetMinutes:60});
  const s=loadRunState(dir);
  expect(s).toEqual({startedAt:'2026-01-01T00:00:00.000Z',deadline:'2026-01-01T01:00:00.000Z',targetMinutes:60});
 });
 it('loadRunState returns null when missing',()=>{
  expect(loadRunState('/tmp/nl-runstate-definitely-missing')).toBeNull();
 });
 it('resolveRunDir uses RUN_DIR when set',()=>{
  expect(resolveRunDir({RUN_DIR:'/tmp/x'})).toBe('/tmp/x');
 });
 it('resolveRunDir defaults under runs/',()=>{
  const d=resolveRunDir({});
  expect(d.startsWith('runs/')).toBe(true);
 });
 it('targetMinutesFromEnv reads process.env by default',()=>{
  const prev=process.env.NIGHTLEDGER_RUN_MINUTES;
  process.env.NIGHTLEDGER_RUN_MINUTES='45';
  try{expect(targetMinutesFromEnv()).toBe(45);}finally{if(prev===undefined)delete process.env.NIGHTLEDGER_RUN_MINUTES;else process.env.NIGHTLEDGER_RUN_MINUTES=prev;}
 });
 it('resolveRunDir reads process.env by default',()=>{
  const prev=process.env.RUN_DIR;
  process.env.RUN_DIR='/tmp/nl-env-default-run';
  try{expect(resolveRunDir()).toBe('/tmp/nl-env-default-run');}finally{if(prev===undefined)delete process.env.RUN_DIR;else process.env.RUN_DIR=prev;}
 });
});
