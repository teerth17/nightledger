import {describe,it,expect} from 'vitest';
import {createSonarClient} from '../src/sonar.js';
import {extractJson,isValidLlmSchema,rankIssuesWithLlm} from '../src/llm.js';
import type {LlmSchema} from '../src/llm.js';
describe('sonar',()=>{
 it('searches open issues',async()=>{
  const f=async()=>({ok:true,status:200,json:async()=>({issues:[{key:'A1',rule:'typescript:S1128',title:'t',component:'p:src/a.ts',type:'CODE_SMELL',severity:'MAJOR'}],total:1})});
  const c=createSonarClient({baseUrl:'http://x',projectKey:'p',token:'t'},f as any);
  const r=await c.searchOpenIssues();
  expect(r.ok).toBe(true);
  if(r.ok)expect(r.issues[0].key).toBe('A1');
 });
 it('returns typed failure on http error',async()=>{
  const f=async()=>({ok:false,status:500,json:async()=>({message:'boom'})});
  const c=createSonarClient({baseUrl:'http://x',projectKey:'p',token:'t'},f as any);
  const r=await c.searchOpenIssues();
  expect(r.ok).toBe(false);
  if(!r.ok)expect(r.message).toBe('boom');
 });
});
describe('llm',()=>{
 it('extracts json',()=>{
  expect(extractJson('prefix {"order":["a","b"]} suffix')).toEqual({order:['a','b']});
 });
 it('validates schema',()=>{
  const schema:LlmSchema={type:'object',properties:{order:{type:'array',items:{type:'string'}}},required:['order']};
  expect(isValidLlmSchema({order:['a']},schema)).toBe(true);
  expect(isValidLlmSchema({order:'x'},schema)).toBe(false);
 });
 it('ranks with llm order',async()=>{
  const complete=async()=>({text:'{"order":["b","a"]}'});
  const order=await rankIssuesWithLlm(complete,[{key:'a'},{key:'b'}],['b','a']);
  expect(order).toEqual(['b','a']);
 });
 it('ranks with deterministic fallback on parse failure',async()=>{
  const complete=async()=>({text:'not json'});
  const order=await rankIssuesWithLlm(complete,[{key:'a'},{key:'b'}],['b','a']);
  expect(order).toEqual(['b','a']);
 });
});
