export interface LlmMessage{role:'system'|'user';content:string}
export interface LlmRequest{model:string;messages:LlmMessage[];temperature?:number}
export interface LlmResponse{text:string}
export interface LlmCallOptions{baseUrl?:string;apiKey?:string;timeoutMs?:number;fetchImpl?:(input:string,init?:RequestInit)=>Promise<Response>}
export interface LlmSchemaProperty{type:'string'|'number'|'boolean'|'array'|'object';items?:{type:'string'|'number'|'boolean'|'array'|'object'}}
export interface LlmSchema{type:'object';properties:Record<string,LlmSchemaProperty>;required?:string[]}
export function extractJson(text:string):unknown|null{
 const start=text.search(/[{[]/);if(start===-1)return null;
 let depth=0,inString=false,escaped=false;
 for(let i=start;i<text.length;i++){
  const ch=text[i];
  if(inString){if(escaped){escaped=false;continue;}if(ch==='\\'){escaped=true;continue;}if(ch==='"')inString=false;continue;}
  if(ch==='"'){inString=true;continue;}
  if(ch==='{'||ch==='[')depth++;
  else if(ch==='}'||ch===']'){depth--;if(depth===0){try{return JSON.parse(text.slice(start,i+1));}catch{return null;}};}
 }
 return null;
}
function matchesType(value:unknown,type:LlmSchemaProperty['type'],itemType?:LlmSchemaProperty['type']):boolean{
 switch(type){
  case 'string':return typeof value==='string';
  case 'number':return typeof value==='number'&&Number.isFinite(value);
  case 'boolean':return typeof value==='boolean';
  case 'array':return Array.isArray(value)&&(itemType===undefined||value.every(v=>matchesType(v,itemType!)));
  case 'object':return typeof value==='object'&&value!==null&&!Array.isArray(value);
 }
 return false;
}
export function isValidLlmSchema(value:unknown,schema:LlmSchema):boolean{
 if(typeof value!=='object'||value===null||Array.isArray(value))return false;
 const obj=value as Record<string,unknown>;
 for(const key of schema.required??[]){if(!(key in obj))return false;}
 for(const [key,prop]of Object.entries(schema.properties)){
  if(!(key in obj))continue;
  if(!matchesType(obj[key],prop.type,prop.items?.type))return false;
 }
 return true;
}
async function fetchWithTimeout(url:string,init:RequestInit,timeoutMs:number):Promise<Response>{
 const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),timeoutMs);
 try{return await fetch(url,{...init,signal:controller.signal});}finally{clearTimeout(timer);}
}
async function completeWithOpenRouter(request:LlmRequest,options?:LlmCallOptions):Promise<LlmResponse>{
 const baseUrl=options?.baseUrl??'https://openrouter.ai/api/v1';
 const response=await fetchWithTimeout(baseUrl+'/chat/completions',{method:'POST',headers:{'Content-Type':'application/json',...(options?.apiKey?{Authorization:'Bearer '+options.apiKey}:{})},body:JSON.stringify({model:request.model,messages:request.messages,temperature:request.temperature??0.2})},options?.timeoutMs??30000);
 if(!response.ok)throw new Error('LLM HTTP '+response.status);
 const data:any=await response.json();
 return{text:String(data?.choices?.[0]?.message?.content??'')};
}
async function completeWithOllama(request:LlmRequest,options?:LlmCallOptions):Promise<LlmResponse>{
 const baseUrl=options?.baseUrl??'http://localhost:11434';
 const response=await fetchWithTimeout(baseUrl+'/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({model:request.model,messages:request.messages,stream:false,options:{temperature:request.temperature??0.2}})},options?.timeoutMs??30000);
 if(!response.ok)throw new Error('LLM HTTP '+response.status);
 const data:any=await response.json();
 return{text:String(data?.message?.content??'')};
}
export async function callLlm(request:LlmRequest,options?:LlmCallOptions):Promise<LlmResponse>{
 if(options?.apiKey)return completeWithOpenRouter(request,options);
 return completeWithOllama(request,options);
}
export async function callLlmWithSchema<T>(request:LlmRequest,schema:LlmSchema,fallback:()=>T,options?:LlmCallOptions):Promise<T>{
 try{
  const response=await callLlm(request,options);
  const parsed=extractJson(response.text);
  if(parsed!==null&&isValidLlmSchema(parsed,schema))return parsed as T;
 }catch{/*fallback*/}
 return fallback();
}
export interface RankItem{key:string}
export async function rankIssuesWithLlm(complete:(request:LlmRequest)=>Promise<LlmResponse>,issues:RankItem[],deterministicOrder:string[]):Promise<string[]>{
 const schema:LlmSchema={type:'object',properties:{order:{type:'array',items:{type:'string'}}},required:['order']};
 try{
  const request:LlmRequest={model:'qwen2.5:3b',messages:[{role:'system',content:'Rank SonarQube issue keys for an overnight fix queue. Return JSON {"order":["k1","k2"]}'},{role:'user',content:JSON.stringify({issues})} ]};
  const response=await complete(request);
  const parsed=extractJson(response.text);
  if(parsed!==null&&isValidLlmSchema(parsed,schema)){
   const order=(parsed as{order:unknown}).order;
   if(Array.isArray(order)&&order.every((x)=>typeof x==='string')){
    const keys=issues.map(i=>i.key);
    if(order.length===keys.length&&new Set(order).size===order.length&&keys.every(k=>order.includes(k)))return order as string[];
   }
  }
 }catch{/*fallback*/}
 return deterministicOrder;
}
