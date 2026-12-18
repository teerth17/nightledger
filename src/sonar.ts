import type {SonarIssue} from './types.js';
export interface SonarClientConfig{baseUrl:string;projectKey:string;token?:string;}
export type SonarSearchResult={ok:true;issues:SonarIssue[]}|{ok:false;code:number|null;message:string};
export type SonarGateResult={ok:true;status:'green'|'red'|'unknown'}|{ok:false;code:number|null;message:string};
export interface SonarClient{searchOpenIssues(opts?:{maxResults?:number}):Promise<SonarSearchResult>;getQualityGate():Promise<SonarGateResult>;}
type FetchLike=(input:string,init?:RequestInit)=>Promise<Response>;
function mapIssue(raw:any):SonarIssue{
 return{key:String(raw.key??''),rule:String(raw.rule??raw.ruleKey??''),title:String(raw.title??raw.name??''),component:String(raw.component??''),type:raw.type?String(raw.type):undefined,severity:raw.severity?String(raw.severity):undefined,tags:Array.isArray(raw.tags)?raw.tags.map(String):undefined};
}
function gateStatus(data:any):'green'|'red'|'unknown'{const s=data?.status??data?.projectStatus?.status;if(s==='OK')return 'green';if(s==='ERROR'||s==='RED')return 'red';return 'unknown';}
export function createSonarClient(config:SonarClientConfig,fetchImpl:FetchLike=fetch):SonarClient{
	 const token=config.token??process.env.SONAR_TOKEN;
 async function request(path:string):Promise<{ok:true;data:any}|{ok:false;code:number|null;message:string}>{
  try{
   const response=await fetchImpl(`${config.baseUrl}${path}`,{headers:{Accept:'application/json',...(token?{Authorization:'Bearer '+token}:{})}});
   if(!response.ok){
    let message='HTTP '+response.status;
    try{const body:any=await response.json();if(body&&typeof body==='object'&&typeof body.message==='string')message=body.message;}catch{/*ignore*/}
    return {ok:false,code:response.status,message};
   }
   return {ok:true,data:await response.json()};
  }catch(error){return {ok:false,code:null,message:error instanceof Error?error.message:String(error)};}
 }
 return{
  async searchOpenIssues(opts){
   if(!token)return {ok:false,code:null,message:'SONAR_TOKEN is not set'};
   const p=new URLSearchParams();p.set('componentKeys',config.projectKey);p.set('resolved','false');p.set('ps',String(opts?.maxResults??500));
   const r=await request('/api/issues/search?'+p.toString());
   if(!r.ok)return {ok:false,code:r.code,message:r.message};
   return {ok:true,issues:Array.isArray(r.data?.issues)?r.data.issues.map(mapIssue):[]};
  },
  async getQualityGate(){
   if(!token)return {ok:false,code:null,message:'SONAR_TOKEN is not set'};
   const r=await request('/api/qualitygates/projectStatus?projectKey='+encodeURIComponent(config.projectKey));
   if(!r.ok)return {ok:false,code:r.code,message:r.message};
   return {ok:true,status:gateStatus(r.data)};
  }
 };
}
