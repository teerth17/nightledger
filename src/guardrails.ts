export const MAX_FILES=1,MAX_LINES=50,MAX_ATTEMPTS=2,MAX_ISSUES=10;
export const FORBIDDEN=['auth','payment','dependency'];
export const SAFE_RULES:Set<string>=new Set(['unused-imports','unused-variables','empty-catch','duplicated-branches','needless-complexity','var-instead-of-const']);
export function classify(i:{component:string;rule:string;title?:string;type?:string;tags?:string[]}):string{
 const t=[i.component,i.rule,i.title,...(i.tags??[])].join(' ').toLowerCase();
 if(FORBIDDEN.some(f=>t.includes(f)))return 'needs-human';
 if(i.type==='VULNERABILITY')return 'needs-human';
 if((i.type==='CODE_SMELL'||i.type==='BUG')&&SAFE_RULES.has(i.rule))return 'fixable';
 return 'excluded';
}
export function limits(d:{files:number;linesAdded:number;linesRemoved:number},mf=MAX_FILES,ml=MAX_LINES):{ok:boolean;violations:string[]}{
 const v:string[]=[];
 if(d.files>mf)v.push('files');
 if(d.linesAdded+d.linesRemoved>ml)v.push('lines');
 return {ok:v.length===0,violations:v};
}
export function canAttempt(n:number,m=MAX_ATTEMPTS):boolean{return n<m;}
export function withinBudget(n:number,m=MAX_ISSUES):boolean{return n<=m;}
export function safety(i:any,d?:{files:number;linesAdded:number;linesRemoved:number}|null):{allowed:boolean;reasons:string[]}{
 const r:string[]=[];
 const c=classify(i);
 if(c!=='fixable')r.push(c);
 if(d&&(!limits(d).ok))r.push(...limits(d).violations);
 return {allowed:r.length===0,reasons:r};
}
