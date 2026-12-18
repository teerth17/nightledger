import {classify} from '../guardrails.js';
import type {SonarIssue} from '../types.js';
import type {SonarClient} from '../sonar.js';
export interface ScoutInput{sonar:SonarClient;maxIssues?:number;rankWithLlm?:(issues:SonarIssue[])=>Promise<string[]>}
export interface QueuedIssue{issue:SonarIssue;sequence:number}
export interface HumanItem{issue:SonarIssue;reason:string}
export interface ScoutOutput{error:string|null;queue:QueuedIssue[];needsHuman:HumanItem[];skipped:{issue:SonarIssue;reason:string}[]}
export function deterministicRank(issues:SonarIssue[]):string[]{
 const order=['BLOCKER','CRITICAL','MAJOR','MINOR','INFO'];
 return [...issues].sort((a,b)=>(order.indexOf(a.severity??'UNKNOWN')-order.indexOf(b.severity??'UNKNOWN'))||a.key.localeCompare(b.key)).map(i=>i.key);
}
export async function runScout(input:ScoutInput):Promise<ScoutOutput>{
 try{
  const r=await input.sonar.searchOpenIssues();
  if(!r.ok)return{error:r.message,queue:[],needsHuman:[],skipped:[]};
  const fixable:SonarIssue[]=[];const needsHuman:HumanItem[]=[];const skipped:{issue:SonarIssue;reason:string}[]=[];
  for(const i of r.issues){
   const c=classify(i);
   if(c==='fixable')fixable.push(i);
   else if(c==='needs-human')needsHuman.push({issue:i,reason:'forbidden area'});
   else skipped.push({issue:i,reason:'type not allowed'});
  }
  let order:string[];
  if(input.rankWithLlm)order=await input.rankWithLlm(fixable);
  else order=deterministicRank(fixable);
  const byKey=new Map(fixable.map(i=>[i.key,i]));
  const max=input.maxIssues??10;
  const queue:QueuedIssue[]=order.filter(k=>byKey.has(k)).slice(0,max).map((k,idx)=>{const i=byKey.get(k)!;return{issue:i,sequence:idx+1};});
  return{error:null,queue,needsHuman,skipped};
 }catch(e){return{error:e instanceof Error?e.message:'error',queue:[],needsHuman:[],skipped:[]};}
}
