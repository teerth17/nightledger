import type {SonarClient} from './sonar.js';
import type {SonarCounts, GateStatus} from './types.js';
import {classify} from './guardrails.js';
export async function captureSonarCounts(sonar:SonarClient):Promise<SonarCounts>{
 try{
  const r=await sonar.searchOpenIssues();
  if(r.ok){
   let open=0;
   for(const i of r.issues){if(classify(i)==='fixable')open++;}
   return {open,total:r.issues.length};
  }
 }catch{}return {open:0,total:0};
}
export async function captureGateStatus(sonar:SonarClient):Promise<GateStatus|null>{
 try{
  const g=await sonar.getQualityGate();
  if(g.ok)return {status:g.status};
 }catch{}return null;
}
export function parseTestCounts(output?:string):{passed:number;total:number}|null{
 if(typeof output!=='string'||output.length===0)return null;
 const passed=parseCountForWord(output,'passed');
 if(passed===null)return null;
 const total=parseCountForWord(output,'total')??passed;
 return {passed,total};
}
function parseCountForWord(output:string,word:string):number|null{
 const idx=output.indexOf(word);
 if(idx<=0)return null;
 let i=idx-1;
 while(i>=0&&isSpaceChar(output.charCodeAt(i)))i--;
 if(i<0||!isDigitChar(output.charCodeAt(i)))return null;
 const end=i;
 while(i>=0&&isDigitChar(output.charCodeAt(i)))i--;
 return Number(output.slice(i+1,end+1));
}
function isSpaceChar(c:number):boolean{return c===32||c===9||c===10||c===13||c===12||c===11;}
function isDigitChar(c:number):boolean{return c>=48&&c<=57;}
