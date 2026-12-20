import type {Decision} from './types.js';
export interface CooldownInput{remainingMs:number;queued:number;avgDurationMs:number;}
export interface PacedDecisionInput{decision:Decision|null;durationMs:number;}
export function averagePacedDurationMs(input:PacedDecisionInput[]):number{
 let sum=0;
 let count=0;
 for(const d of input){
  if(d.decision==='fixed'||d.decision==='failed'){sum+=d.durationMs;count++;}
 }
 return count>0?sum/count:0;
}
export function adaptiveCooldownMs(input:CooldownInput):number{
 if(input.queued<=0)return 0;
 const perMinute=input.remainingMs/60000/input.queued;
 let c=perMinute-input.avgDurationMs/60000;
 if(!Number.isFinite(c))c=0;
 c=Math.min(20,Math.max(0,c));
 return c*60000;
}
export interface HeartbeatInput{elapsedMs:number;remainingMs:number;queueLeft:number;decisionsSoFar:number;}
export function heartbeatLine(input:HeartbeatInput):string{
 const sec=(ms:number)=>(ms/1000).toFixed(1);
 return 'heartbeat elapsed='+sec(input.elapsedMs)+'s remaining='+sec(input.remainingMs)+'s queueLeft='+input.queueLeft+' decisions='+input.decisionsSoFar;
}
