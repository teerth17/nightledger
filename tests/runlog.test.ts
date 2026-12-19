import {describe,it,expect} from 'vitest';
import {createRunLog} from '../src/runlog.js';
import {readFileSync,writeFileSync} from 'node:fs';
const p1='/tmp/nl-runlog-t1-'+Date.now()+'.log';
const p2='/tmp/nl-runlog-t2-'+Date.now()+'.log';
const p3='/tmp/nl-runlog-t3-'+Date.now()+'.log';
describe('runlog',()=>{
 it('prefixes each line with ISO timestamp',()=>{
  const log=createRunLog(p1,()=>new Date('2026-01-01T00:00:00Z'));
  log.log('hello');
  expect(readFileSync(p1,'utf8')).toBe('2026-01-01T00:00:00.000Z hello\n');
 });
 it('appends multiple timestamped lines',()=>{
  const log=createRunLog(p2,()=>new Date('2026-01-01T00:00:00Z'));
  log.log('a');
  log.log('b');
  const lines=readFileSync(p2,'utf8').trim().split('\n');
  expect(lines.length).toBe(2);
  expect(lines[0]).toBe('2026-01-01T00:00:00.000Z a');
  expect(lines[1]).toBe('2026-01-01T00:00:00.000Z b');
 });
 it('never truncates existing content',()=>{
  writeFileSync(p3,'existing\n');
  const log=createRunLog(p3,()=>new Date('2026-01-01T00:00:00Z'));
  log.log('x');
  const content=readFileSync(p3,'utf8');
  expect(content.startsWith('existing\n')).toBe(true);
  expect(content).toContain('2026-01-01T00:00:00.000Z x\n');
 });
});
