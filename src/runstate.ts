import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
export interface RunState{startedAt:string;deadline:string;targetMinutes:number;}
export function targetMinutesFromEnv(env?:NodeJS.ProcessEnv):number{
 const e=env??process.env;
 const raw=e.NIGHTLEDGER_RUN_MINUTES??'0';
 const n=Number(raw);
 if(!Number.isFinite(n)||n<0)return 0;
 return n;
}
export function resolveRunDir(env?:NodeJS.ProcessEnv):string{
 const e=env??process.env;
 if(e.RUN_DIR)return e.RUN_DIR;
 return 'runs/'+new Date().toISOString().replace(/[:.]/g,'-');
}
export function createRunState(targetMinutes:number,now?:()=>Date):RunState{
 const t=now?now():new Date();
 const startedAt=t.toISOString();
 const deadline=new Date(t.getTime()+targetMinutes*60000).toISOString();
 return{startedAt,deadline,targetMinutes};
}
export function loadRunState(runDir:string):RunState|null{
 try{
  const p=runDir+'/state.json';
  if(!existsSync(p))return null;
  const state=JSON.parse(readFileSync(p,'utf8'));
  if(!state||typeof state!=='object')return null;
  return state as RunState;
 }catch{/*missing or invalid*/return null;}
}
export function saveRunState(runDir:string,state:RunState):void{
 mkdirSync(runDir,{recursive:true});
 writeFileSync(runDir+'/state.json',JSON.stringify(state,null,2)+'\n');
}
