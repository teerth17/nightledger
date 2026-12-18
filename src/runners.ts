import {spawn} from 'node:child_process';
import type {GitRunner, TirionRunner} from './agents/fixer.js';

export interface CmdResult{ok:boolean;code:number|null;stdout:string;stderr:string}

function runCmd(cmd:string,args:string[],opts:{cwd?:string;timeoutMs?:number}={}):Promise<CmdResult>{
  return new Promise((resolve)=>{
    const child=spawn(cmd,args,opts.cwd?{cwd:opts.cwd}:{...(opts.timeoutMs?{timeout:opts.timeoutMs}:{})});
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
      const r=await runCmd('git',['-C',repoPath,'checkout','-b',branch]);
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
    }
  };
}

export function createTestRunner():(repoPath:string)=>Promise<{ok:boolean;output?:string}>{
  return async (repoPath)=>{
    const r=await runCmd('npm',['test'],{cwd:repoPath});
    return{ok:r.ok,output:r.stdout};
  };
}

export function createPrOpener():(branch:string)=>Promise<{ok:boolean;error?:string}>{
  return async (branch)=>{
    const r=await runCmd('gh',['pr','create','--base','main','--head',branch]);
    if(r.ok)return{ok:true};
    return{ok:false,error:r.stderr.trim()||('gh exited with code '+(r.code??null))};
  };
}

export function createTirionRunner():TirionRunner{
  return{
    async run(prompt,timeoutMs){
      const r=await runCmd('tirion',['--prompt',prompt],{timeoutMs});
      return{ok:r.ok,output:r.stdout};
    }
  };
}
