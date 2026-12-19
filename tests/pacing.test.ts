import {describe,it,expect} from 'vitest';
import {adaptiveCooldownMs,heartbeatLine} from '../src/pacing.js';
describe('pacing math',()=>{
 it('computes adaptive cooldown',()=>{
  expect(adaptiveCooldownMs({remainingMs:6*60000,queued:2,avgDurationMs:0})).toBe(180000);
 });
 it('clamps to 20 minutes max',()=>{
  expect(adaptiveCooldownMs({remainingMs:3600000,queued:1,avgDurationMs:0})).toBe(1200000);
 });
 it('clamps to 0 min when average duration exceeds allowance',()=>{
  expect(adaptiveCooldownMs({remainingMs:60000,queued:1,avgDurationMs:600000})).toBe(0);
 });
 it('returns 0 when nothing queued',()=>{
  expect(adaptiveCooldownMs({remainingMs:60000,queued:0,avgDurationMs:0})).toBe(0);
 });
 it('heartbeat line format',()=>{
  expect(heartbeatLine({elapsedMs:65000,remainingMs:115000,queueLeft:2,decisionsSoFar:5})).toBe('heartbeat elapsed=65.0s remaining=115.0s queueLeft=2 decisions=5');
 });
});
