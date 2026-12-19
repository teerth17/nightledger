import {spawn} from 'node:child_process';
import type {GitRunner, TirionRunner} from './agents/fixer.js';
import type {PrOpenInput, PrOpenResult, SonarIssue} from './types.js';

export interface CmdResult{ok:boolean;code:number|null;stdout:string;stderr:string}

export function runCmd(cmd:string,args:string[],opts:{cwd?:string;timeoutMs?:number}={}):Promise<CmdResult>{
  const spawnOpts: {cwd?:string;timeout?:number}={};
  if(opts.cwd!==undefined)spawnOpts.cwd=opts.cwd;
  if(opts.timeoutMs!==undefined)spawnOpts.timeout=opts.timeoutMs;
  return new Promise((resolve)=>{
    const child=spawn(cmd,args,spawnOpts);
    let stdout='';let stderr='';
    child.stdout.on('data',(d)=>{stdout+=String(d);});
    child.stderr.on('data',(d)=>{stderr+=String(d);});
    child.on('error',(err)=>resolve({ok:false,code:null,stdout,stderr:String(err)}));
    child.on('close',(code)=>resolve({ok:code===0,code,stdout,stderr}));
  });
}

export function createGitRunner():GitRunner{
  return{
    async createBranch(repoPath,branch){
      const r=await runCmd('git',['-C',repoPath,'checkout','-B',branch,'main']);
      return r.ok?{ok:true}:{ok:false,error:r.stderr.trim()};
    },
    async diffStats(repoPath){
      const r=await runCmd('git',['-C',repoPath,'diff','--numstat','main']);
      if(!r.ok)return null;
      let files=0,linesAdded=0,linesRemoved=0;
      for(const line of r.stdout.split('\n')){
        const m=line.match(/^(\d+)\s+(\d+)\s+/);
        if(m){files++;linesAdded+=Number(m[1]);linesRemoved+=Number(m[2]);}
      }
      return{files,linesAdded,linesRemoved};
    },
    async commit(repoPath,issueKey,rule){
      const a=await runCmd('git',['-C',repoPath,'add','-A']);
      if(!a.ok)return{ok:false,error:a.stderr.trim()};
      const c=await runCmd('git',['-C',repoPath,'commit','-m','NightLedger fix: '+issueKey+' ('+rule+')']);
      if(!c.ok)return{ok:false,error:c.stderr.trim()};
      return{ok:true};
    },
    async checkoutMain(repoPath){
      const r=await runCmd('git',['-C',repoPath,'checkout','main']);
      return r.ok?{ok:true}:{ok:false,error:r.stderr.trim()};
    }
  };
}

export function createTestRunner():(repoPath:string)=>Promise<{ok:boolean;output?:string}>{
  return async (repoPath)=>{
    const r=await runCmd('npm',['test'],{cwd:repoPath});
    return{ok:r.ok,output:r.stdout};
  };
}

export function prFileOf(issue:SonarIssue):string{return issue.component.split(':').pop()??issue.component}
export function prTitleFor(issue:SonarIssue):string{return 'NightLedger fix: '+issue.rule+' in '+prFileOf(issue)}
export function prBodyFor(input:PrOpenInput):string{
 return 'Issue: '+input.issue.key+'\nRule: '+input.issue.rule+'\nFile: '+prFileOf(input.issue)+'\nTests passed: '+(input.testsPassed?'yes':'no')+'\n'+input.ledgerNote+'\nPR Sonar analysis is the real gate check.';
}
export function prCreateArgs(input:PrOpenInput):string[]{
 return ['pr','create','--base','main','--head',input.branch,'--title',prTitleFor(input.issue),'--body',prBodyFor(input)];
}
export function pushBranchArgs(repoPath:string,branch:string):string[]{return ['-C',repoPath,'push','-u','origin',branch];}
export function parsePrUrl(stdout:string):string{
 const lines=stdout.split('\n').map((l)=>l.trim()).filter((l)=>l.length>0);
 return lines.length>0?lines[lines.length-1]:'';
}
export function createPrOpener(repoPath:string):(input:PrOpenInput)=>Promise<PrOpenResult>{
 return async (input)=>{
  const p=await runCmd('git',pushBranchArgs(repoPath,input.branch));
  if(!p.ok)return{ok:false,error:p.stderr.trim()||('git exited with code '+(p.code??null))};
  const r=await runCmd('gh',prCreateArgs(input),{cwd:repoPath});
  if(!r.ok)return{ok:false,error:r.stderr.trim()||('gh exited with code '+(r.code??null))};
  return{ok:true,prUrl:parsePrUrl(r.stdout)};
 };
}

export function tirionModel():string{return process.env.TIRION_MODEL??'recursive/flint-v1.1:free';}
export function tirionArgs(prompt:string):string[]{return ['--build-base-model',tirionModel(),'--prompt',prompt,'--access','workspace'];}
export function createTirionRunner():TirionRunner{
  return{
    async run(prompt,timeoutMs,repoPath?){
      const r=await runCmd('tirion',tirionArgs(prompt),{cwd:repoPath,timeoutMs});
      return{ok:r.ok,output:r.stdout,stderr:r.stderr};
    }
  };
}
