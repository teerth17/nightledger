import {appendFileSync} from 'node:fs';
export interface RunLog{log(line:string):void;}
export function createRunLog(filePath:string,now?:()=>Date):RunLog{
 const ts=now??(()=>new Date());
 return{log(line){appendFileSync(filePath,ts().toISOString()+' '+line+'\n');}};
}
