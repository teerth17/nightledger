import {appendFileSync,existsSync,mkdirSync,readFileSync} from 'node:fs';
import {dirname} from 'node:path';
import type {LedgerEntry,NewLedgerEntry} from './types.js';
export interface Ledger{append(entry:NewLedgerEntry):LedgerEntry;readAll():LedgerEntry[];hasCompleted(idempotencyKey:string):boolean;}
export function readLedgerFile(filePath:string):LedgerEntry[]{
 if(!existsSync(filePath))return [];
 const entries:LedgerEntry[]=[];
 for(const line of readFileSync(filePath,'utf8').split('\n')){
  const t=line.trim();if(!t)continue;
  try{entries.push(JSON.parse(t) as LedgerEntry);}catch{/*skip*/}
 }
 return entries;
}
export function createLedger(filePath:string):Ledger{
 const entries=readLedgerFile(filePath);
 const seen=new Set<string>(entries.map(e=>e.idempotencyKey));
 return{
  append(entry){
   if(seen.has(entry.idempotencyKey)){const ex=entries.find(e=>e.idempotencyKey===entry.idempotencyKey);if(ex)return ex;}
   const full:LedgerEntry={...entry,timestamp:new Date().toISOString()};
   entries.push(full);seen.add(full.idempotencyKey);
   try{mkdirSync(dirname(filePath),{recursive:true});appendFileSync(filePath,JSON.stringify(full)+'\n');}catch{/*ignore*/}
   return full;
  },
  readAll(){return[...entries];},
  hasCompleted(idempotencyKey:string){return seen.has(idempotencyKey);}
 };
}
export function appendEntry(filePath:string,entry:NewLedgerEntry):LedgerEntry{return createLedger(filePath).append(entry);}
export function readLedger(filePath:string):LedgerEntry[]{return readLedgerFile(filePath);}
export function hasCompletedLedger(filePath:string,idempotencyKey:string):boolean{return readLedger(filePath).some(e=>e.idempotencyKey===idempotencyKey);}
export function latestEntryPerIssue(entries:LedgerEntry[]):LedgerEntry[]{
 const byKey=new Map<string,LedgerEntry>();
 for(const e of entries){byKey.set(e.issueKey,e);}
 return [...byKey.values()];
}
