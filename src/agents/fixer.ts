import {limits,safety} from '../guardrails.js';
import type {DiffStats,SonarIssue} from '../types.js';
export interface TirionRunner{run(prompt:string,timeoutMs:number,repoPath?:string):Promise<{ok:boolean;output:string;stderr?:string}>}
export interface GitRunner{createBranch(repoPath:string,branch:string):Promise<{ok:boolean;error?:string}>;diffStats(repoPath:string):Promise<DiffStats|null>;commit(repoPath:string,issueKey:string,rule:string):Promise<{ok:boolean;error?:string}>;checkoutMain(repoPath:string):Promise<{ok:boolean;error?:string}>}
export interface FixerInput{issue:SonarIssue;repoPath:string;maxAttempts?:number;maxFilesPerFix?:number;maxLinesPerFix?:number;timeoutMs?:number;tirion?:TirionRunner;git?:GitRunner}
export interface FixerResult{issueKey:string;branch:string|null;attempts:number;diff:DiffStats|null;decision:'fixed'|'failed';reason?:string}
export function buildFixPrompt(issue:SonarIssue,maxFiles:number,maxLines:number):string{
 const file=issue.component.split(':').pop()??issue.component;
 return 'Fix SonarQube issue '+issue.key+' (rule: '+issue.rule+') in file '+file+'. Guardrails: max '+maxFiles+' file(s) and '+maxLines+' line(s) changed; no auth/payment/dependency changes; fix only this issue.';
}
export function branchNameFor(issue:SonarIssue):string{return 'nightledger/'+issue.key.replace(/[^A-Za-z0-9._-]/g,'-');}
export async function runFixer(input:FixerInput):Promise<FixerResult>{
 return await runFixerInner(input);
}
async function runFixerInner(input:FixerInput):Promise<FixerResult>{
 const maxAttempts=input.maxAttempts??2;
 const maxFiles=input.maxFilesPerFix??1;
 const maxLines=input.maxLinesPerFix??50;
 const timeoutMs=input.timeoutMs??600000;
 const branch=branchNameFor(input.issue);
 if(input.git){
  const c=await input.git.createBranch(input.repoPath,branch);
  if(!c.ok)return{issueKey:input.issue.key,branch:null,attempts:0,diff:null,decision:'failed',reason:c.error??'branch creation failed'};
 }
 const prompt=buildFixPrompt(input.issue,maxFiles,maxLines);
 const tirion=input.tirion??{run:async()=>({ok:false,output:'',stderr:''})};
 let attempts=0;let ok=false;let lastTirion:null|{ok:boolean;output:string;stderr?:string}=null;
 for(let a=1;a<=maxAttempts;a++){
  attempts=a;
  const r=await tirion.run(prompt,timeoutMs,input.repoPath);
  lastTirion=r;
  if(r.ok){ok=true;break;}
 }
 let diff:DiffStats|null=null;
 if(input.git&&ok){
  diff=await input.git.diffStats(input.repoPath);
 }
 if(!ok){
  let reason='tirion attempts failed';
  const parts:string[]=[];
  if(lastTirion&&lastTirion.output)parts.push(lastTirion.output);
  if(lastTirion&&lastTirion.stderr)parts.push(lastTirion.stderr);
  const excerpt=parts.join(' ').slice(0,500);
  if(excerpt)reason=reason+' '+excerpt;
  return{issueKey:input.issue.key,branch:branch,diff:null,attempts,decision:'failed',reason};
 }
 if(diff&&(!limits(diff).ok))return{issueKey:input.issue.key,branch:branch,diff,attempts,decision:'failed',reason:'fix exceeds guardrails limits'};
 const s=safety(input.issue,diff);
 if(!s.allowed)return{issueKey:input.issue.key,branch:branch,diff,attempts,decision:'failed',reason:s.reasons.join(';')};
 if(input.git){
  if(!diff||(!diff.files&&!diff.linesAdded&&!diff.linesRemoved)){return{issueKey:input.issue.key,branch:branch,diff,attempts,decision:'failed',reason:'no changes'}};
  const c=await input.git.commit(input.repoPath,input.issue.key,input.issue.rule);
  if(!c.ok)return{issueKey:input.issue.key,branch:branch,diff,attempts,decision:'failed',reason:c.error??'commit failed'};
  diff=await input.git.diffStats(input.repoPath);
 }
 return{issueKey:input.issue.key,branch:branch,attempts,diff,decision:'fixed'};
}
