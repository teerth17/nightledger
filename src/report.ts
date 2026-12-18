import type {LedgerEntry} from './types.js';
export function generateMorningReport(entries:LedgerEntry[]):string{
 const lines:string[]=['# NightLedger Morning Report',''];
 const counts:Record<string,number>={fixed:0,failed:0,skipped:0,'needs-human':0};
 for(const e of entries)counts[e.decision]=(counts as Record<string, number>)[e.decision]+1;
 lines.push('## Summary');
 lines.push('- Fixed: '+counts.fixed);
 lines.push('- Failed: '+counts.failed);
 lines.push('- Skipped: '+counts.skipped);
 lines.push('- Needs-human: '+counts['needs-human']);
 lines.push('');
 for(const decision of ['fixed','failed','skipped','needs-human'] as const){
  const items=entries.filter(e=>e.decision===decision);
  if(items.length===0)continue;
  lines.push('## '+decision);
  for(const e of items){
   lines.push('### '+e.issueKey+' ('+e.rule+')');
   lines.push('- file: '+e.file);
   if(e.branch)lines.push('- branch: '+e.branch);
   if(e.claim)lines.push('- claim: '+e.claim);
   if(e.diff)lines.push('- diff: '+e.diff.files+' file(s), +'+e.diff.linesAdded+'/-'+e.diff.linesRemoved);
   if(e.attempts>0)lines.push('- attempts: '+e.attempts);
   if(e.durationMs>0)lines.push('- duration: '+e.durationMs+'ms');
  }
  lines.push('');
 }
 return lines.join('\n');
}
