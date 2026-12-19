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
 const m=output.match(/(\d+)\s+passed/);
 if(!m)return null;
 const passed=Number(m[1]);
 const t=output.match(/(\d+)\s+total/);
 const total=t?Number(t[1]):passed;
 return {passed,total};
}
