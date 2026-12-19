import type {SonarClient} from '../sonar.js';
export interface GatekeeperInput{repoPath:string;testRunner?:(repoPath:string)=>Promise<{ok:boolean;output?:string}>;sonar?:SonarClient}
export interface GatekeeperResult{decision:'pr-ready'|'rejected'|'error';testsPassed:boolean;gateStatus:'green'|'red'|'unknown';reason?:string}
export async function runGatekeeper(input:GatekeeperInput):Promise<GatekeeperResult>{
 try{
  if(!input.testRunner)return{decision:'error',testsPassed:false,gateStatus:'unknown',reason:'no test runner configured'};
  const t=await input.testRunner(input.repoPath);
  if(!t.ok)return{decision:'rejected',testsPassed:false,gateStatus:'unknown',reason:'tests failed'};
  let gateStatus:'green'|'red'|'unknown'='unknown';
  if(input.sonar){const g=await input.sonar.getQualityGate();if(g.ok)gateStatus=g.status;}
  return{decision:'pr-ready',testsPassed:true,gateStatus};
 }catch(e){return{decision:'error',testsPassed:false,gateStatus:'unknown',reason:e instanceof Error?e.message:'error'};}
}
