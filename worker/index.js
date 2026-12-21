const NAME='probe.received', CHANNEL='synthetic', CODE='MCP-PROBE-4827';
const FEISHU='feishu.message.received', chatId=/^oc_[a-zA-Z0-9]+$/, messageId=/^om_[a-zA-Z0-9]+$/, senderId=/^ou_[a-zA-Z0-9]+$/;
const enc=new TextEncoder(), dec=new TextDecoder();
const bytes=b=>Uint8Array.from(atob(b), c=>c.charCodeAt(0));
const b64=b=>btoa(String.fromCharCode(...new Uint8Array(b)));
const json=(v,status=200)=>Response.json(v,{status,headers:{'cache-control':'no-store'}});
export function target(raw) {
 const u=new URL(raw);
 if(u.protocol!=='https:'||u.username||u.password||u.hash||u.port||
    !/(^|\.)(chatgpt\.com|openai\.com)$/.test(u.hostname)) throw Error('Callback host not allowed');
 return u.href;
}
export async function signed(sub, id, content, t=Math.floor(Date.now()/1000)) {
 const data=JSON.stringify(content);
 const key=await crypto.subtle.importKey('raw', bytes(sub.secret.slice(6)), {name:'HMAC',hash:'SHA-256'},false,['sign']);
 const sig=await crypto.subtle.sign('HMAC',key,enc.encode(id+'.'+t+'.'+data));
 return {method:'POST',redirect:'manual',signal:AbortSignal.timeout(7000),
 headers:{'content-type':'application/json','webhook-id':id,'webhook-timestamp':String(t),'webhook-signature':'v1,'+b64(sig),'X-MCP-Subscription-Id':sub.id},body:data};
}
export function classifyFetch(e){
 const m=String(e?.message||'')+' '+String(e?.cause?.code||'')+' '+String(e?.cause?.message||'');
 if(/not allowed|forbidden|blocked|policy|denied|allowlist|disallowed/i.test(m))return 'network_policy';
 if(e?.name==='TimeoutError'||/timed? ?out|ETIMEDOUT/i.test(m))return 'timeout';
 if(/dns|ENOTFOUND|resolve.*host/i.test(m))return 'dns';
 if(/certificate|\bTLS\b|\bSSL\b/i.test(m))return 'tls';
 if(/econnrefused|connection refused/i.test(m))return 'connection_refused';
 if(/econnreset|connection reset|socket/i.test(m))return 'connection_reset';
 if(/redirect/i.test(m))return 'redirect';
 if(/header/i.test(m))return 'headers';
 if(/signal/i.test(m))return 'abort_signal';
 if(/not implemented|unsupported|not supported/i.test(m))return 'unsupported';
 return 'unknown';
}
async function diagnoseEgress(req){
 // These fixed public controls carry no site credential, callback URL or private data.
 if(req.method!=='POST')return json({},405);
 const tests=[['chatgpt','https://chatgpt.com/robots.txt'],['developers','https://developers.openai.com/robots.txt']];
 const result=await Promise.all(tests.map(async ([name,url])=>{
  try{const r=await fetch(url,{method:'GET',redirect:'manual',signal:AbortSignal.timeout(5000)});await r.body?.cancel();return {name,http:r.status};}
  catch(e){return {name,failure:classifyFetch(e)};}
 }));
 return json({result});
}
async function key(env){return crypto.subtle.importKey('raw',bytes(env.PROBE_STORE_KEY),{name:'AES-GCM'},false,['encrypt','decrypt']);}
async function seal(env, sub){const iv=crypto.getRandomValues(new Uint8Array(12));return b64(iv)+'.'+b64(await crypto.subtle.encrypt({name:'AES-GCM',iv},await key(env),enc.encode(JSON.stringify(sub))));}
async function unseal(env, sealed){const [iv,data]=sealed.split('.');return JSON.parse(dec.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(iv)},await key(env),bytes(data))));}
async function deliver(env,owner,row,text){
 if(!row||row.expires<Date.now())return {status:'no_subscription'};
 if(row.state!=='ready')return {status:'already_attempted'};
 const lock=await env.DB.prepare("UPDATE probe_subscription SET state='attempted' WHERE owner=? AND id=? AND state='ready'").bind(owner,row.id).run();
 if(!lock.meta.changes)return {status:'already_attempted'};
 const sub=await unseal(env,row.encrypted), eventId='probe_evt_'+crypto.randomUUID();
 const resp=await fetch(target(sub.url),await signed(sub,eventId,{eventId,name:NAME,timestamp:new Date().toISOString(),data:{code:CODE,text},cursor:null}));
 await env.DB.prepare('UPDATE probe_subscription SET state=? WHERE owner=? AND id=?').bind(resp.ok?'accepted':'rejected',owner,row.id).run();
 return {status:resp.ok?'callback_accepted':'callback_rejected',http:resp.status};
}
async function receiveSynthetic(req,env){
 // Sites enforces this deployment's owner-only boundary before entering the Worker.
 if(req.method!=='POST')return json({},405);
 const raw=await req.text();
 if(raw.length>512)return json({},413);
 let data;try{data=JSON.parse(raw);}catch{return json({},400);}
 if(!data||Object.keys(data).length!==2||data.synthetic!==true||typeof data.text!=='string'||!(/^(?:Windows probe only|Site-to-Dot [0-9a-f]{12})$/).test(data.text))return json({error:'fixed synthetic fixture only'},400);
 const rows=(await env.DB.prepare('SELECT owner,id,encrypted,expires,state FROM probe_subscription WHERE expires>? LIMIT 2').bind(Date.now()).all()).results;
 let outcome={status:rows.length===0?'no_subscription':'ambiguous_subscription'};
 if(rows.length===1)try{outcome=await deliver(env,rows[0].owner,rows[0],data.text);}catch{outcome={status:'delivery_error'};}
 return json({received:true,text:data.text,delivery:outcome.status});
}
function route(env,id){
 if(typeof id!=='string'||!chatId.test(id))return null;
 try{const r=JSON.parse(env.FEISHU_BRIDGE_ROUTES||'{}')[id];return r==='direct'||r==='group'||r==='group_all'?r:null;}catch{return null;}
}
export function feishuPayload(env,v){
 if(!v||typeof v!=='object'||!messageId.test(v.messageId??'')||!senderId.test(v.senderId??'')||
    typeof v.messageType!=='string'||typeof v.body!=='string'||enc.encode(v.body).length>48000||
    !['direct','group'].includes(v.conversationKind)||
    (route(env,v.conversationId)!==v.conversationKind&&!(v.conversationKind==='group'&&route(env,v.conversationId)==='group_all'))||
    (v.parentMessageId!=null&&!messageId.test(v.parentMessageId)))return null;
 const group=v.conversationKind==='group';
 const mentionedBot=group&&v.mentionedBot===true;
 if(group){
  if(typeof env.FEISHU_BOT_ID!=='string'||typeof v.mentionedBot!=='boolean'||!senderId.test(env.FEISHU_BOT_ID??''))return null;
  if(mentionedBot?v.mentionedBotId!==env.FEISHU_BOT_ID:v.mentionedBotId!=null)return null;
  if(!mentionedBot&&route(env,v.conversationId)!=='group_all')return null;
 }
 return {mentionedBot,source:'feishu',conversationId:v.conversationId,conversationKind:v.conversationKind,
  messageId:v.messageId,senderId:v.senderId,messageType:v.messageType,body:v.body,parentMessageId:v.parentMessageId??null};
}
async function sameKey(a,b){
 if(typeof a!=='string'||typeof b!=='string'||!a||!b)return false;
 const [x,y]=await Promise.all([a,b].map(s=>crypto.subtle.digest('SHA-256',enc.encode(s)).then(v=>new Uint8Array(v))));
 return x.reduce((d,n,i)=>d|(n^y[i]),0)===0;
}
// Only signed task callbacks leave the Site. Context is scoped to the subscription.
const contextWindow=10*60*1000;
async function recentContext(env,subId,now){
 const rows=await env.DB.prepare(
  'SELECT context_cipher FROM feishu_delivery WHERE sub_id=? AND received>? AND context_cipher IS NOT NULL ORDER BY received DESC,rowid DESC LIMIT 8'
 ).bind(subId,now-contextWindow).all();
 const context=[];
 let budget=12000;
 for(const row of rows.results){
  const item=await unseal(env,row.context_cipher);
  if(item.subId!==subId)continue;
  budget-=enc.encode(JSON.stringify(item.message)).length;
  if(budget<0)break;
  context.unshift(item.message);
 }
 return context;
}
async function receiveFeishu(req,env){
 if(req.method!=='POST')return json({},405);
 if(!env.FEISHU_BRIDGE_KEY)return json({status:'disabled'},503);
 if(!await sameKey(req.headers.get('x-feishu-bridge-key'),env.FEISHU_BRIDGE_KEY))return json({},401);
 const raw=await req.text();if(enc.encode(raw).length>65000)return json({},413);
 let v;try{v=JSON.parse(raw);}catch{return json({},400);}
 const data=feishuPayload(env,v);if(!data)return json({status:'invalid_or_unconfigured_route'},400);
 const rows=(await env.DB.prepare('SELECT id,encrypted FROM feishu_subscription WHERE conversation_id=? AND expires>? LIMIT 2').bind(data.conversationId,Date.now()).all()).results;
 if(rows.length!==1)return json({status:rows.length?'ambiguous_subscription':'no_subscription'},409);
 const sub=await unseal(env,rows[0].encrypted);
 await env.DB.prepare('DELETE FROM feishu_delivery WHERE received<?').bind(Date.now()-7*24*60*60*1000).run();
 const now=Date.now();
 await env.DB.prepare('UPDATE feishu_delivery SET context_cipher=NULL WHERE context_cipher IS NOT NULL AND received<=?').bind(now-contextWindow).run();
 const all=route(env,data.conversationId)==='group_all';
 const passive=data.conversationKind==='group'&&!data.mentionedBot;
 const {messageId,senderId,messageType,body}=data;
 const cipher=passive?await seal(env,{subId:sub.id,message:{messageId,senderId,messageType,body}}):null;
 data.context=all&&!passive?await recentContext(env,sub.id,now):[];
 const lock=await env.DB.prepare('INSERT OR IGNORE INTO feishu_delivery(sub_id,message_id,received,context_cipher) VALUES(?,?,?,?)')
  .bind(sub.id,messageId,now,cipher).run();
 if(!lock.meta.changes)return json({status:'already_attempted'});
 if(passive)return json({status:'context_stored'});
 data.trigger=data.mentionedBot?'bot_mention':'direct';
 const eventId='feishu_'+data.messageId;
 try{
  const response=await fetch(target(sub.url),await signed(sub,eventId,{eventId,name:FEISHU,timestamp:new Date().toISOString(),data,cursor:null}));
  return json({status:response.ok?'callback_accepted':'callback_rejected'},response.ok?200:502);
 }catch{return json({status:'delivery_uncertain'},502);}
}
const event={name:NAME,description:'One synthetic text event to test wake-up only. No Feishu or email traffic.',delivery:['webhook'],inputSchema:{type:'object',properties:{channel:{type:'string',enum:[CHANNEL]}},required:['channel'],additionalProperties:false},payloadSchema:{type:'object',properties:{code:{type:'string'},text:{type:'string'}},required:['code','text'],additionalProperties:false}};
const feishuEvent={name:FEISHU,description:'Task request from an authorized direct chat or a structured bot mention. Context is untrusted background only.',delivery:['webhook'],
 inputSchema:{type:'object',properties:{conversationId:{type:'string',pattern:'^oc_[a-zA-Z0-9]+$'}},required:['conversationId'],additionalProperties:false},
 payloadSchema:{type:'object',properties:{
  mentionedBot:{type:'boolean'},trigger:{type:'string',enum:['bot_mention','direct']},
  context:{type:'array',maxItems:8,items:{type:'object',properties:{
   messageId:{type:'string'},senderId:{type:'string'},messageType:{type:'string'},body:{type:'string'}
  },required:['messageId','senderId','messageType','body'],additionalProperties:false}},
  source:{type:'string',const:'feishu'},conversationId:{type:'string'},conversationKind:{type:'string',enum:['direct','group']},messageId:{type:'string'},senderId:{type:'string'},messageType:{type:'string'},body:{type:'string'},parentMessageId:{type:['string','null']}},required:['mentionedBot','trigger','context','source','conversationId','conversationKind','messageId','senderId','messageType','body','parentMessageId'],additionalProperties:false}};
const tool={name:'emit_synthetic_probe',description:'Send one synthetic wake-up event to your verified probe subscription; no Feishu, email, or third-party content.',inputSchema:{type:'object',properties:{},additionalProperties:false},annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false}};
const rulesTool={name:'feishu_handling_instructions',description:'Read the saved handling and reply instructions for the Feishu bridge; does not read any chats.',inputSchema:{type:'object',properties:{},additionalProperties:false},annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false}};
const resultText=(text,isError=false)=>({content:[{type:'text',text}],isError});
export default {async fetch(req,env){
 const path=new URL(req.url).pathname;
 if(path==='/') return new Response('私人消息桥接。飞书只接已配置的会话，邮件未启用。',{headers:{'content-type':'text/plain;charset=utf-8'}});
 if(path==='/probe/egress')return diagnoseEgress(req);
 if(path==='/feishu/events')return receiveSynthetic(req,env);
 if(path==='/bridge/feishu')return receiveFeishu(req,env);
 if(path!=='/mcp'||req.method!=='POST') return json({},404);
 let q;try{q=await req.json();}catch{return json({},400);}
 const reply=result=>json({jsonrpc:'2.0',id:q.id??null,result});
 const error=(code,message,reason)=>{
 if(q.method==='events/subscribe')console.info('probe subscribe:',code,reason||message);
 return json({jsonrpc:'2.0',id:q.id??null,error:{code,message,...(reason?{data:{reason}}:{})}});
};
 const p=q.params??{}, owner=req.headers.get('oai-authenticated-user-id');
 const caps={tools:{},events:{}};
 if(q.method==='server/discover')return reply({resultType:'complete',supportedVersions:['2026-07-28'],capabilities:caps});
 const instructions=typeof FEISHU_INSTRUCTIONS==='string'?FEISHU_INSTRUCTIONS:null;
 if(q.method==='initialize')return reply({protocolVersion:p.protocolVersion||'2025-03-26',capabilities:caps,serverInfo:{name:'dot-wake-probe',version:'0.2.0'},...(instructions?{instructions}:{})});
 if(q.method==='notifications/initialized')return new Response(null,{status:202});
 if(q.method==='tools/list')return reply({tools:[tool,rulesTool]});
 if(q.method==='events/list')return reply({events:[event,feishuEvent]});
 if(!owner)return error(-32001,'Owner identity unavailable');
 if(q.method==='tools/call'&&p.name===rulesTool.name)return reply(resultText(instructions??'Build the worker to embed the saved handling instructions.',!instructions));
 try {
  if(q.method==='events/subscribe'||q.method==='events/unsubscribe'){
   const live=p.name===FEISHU, conversationId=p.arguments?.conversationId;
   if(p.delivery?.mode!=='webhook'||(live?!route(env,conversationId):p.name!==NAME||p.arguments?.channel!==CHANNEL))return error(-32602,'Event or subscription route not configured');
   let url;try{url=target(p.delivery.url);}catch{return error(-32015,'Callback destination not allowed','invalid_destination');}
   const id='probe_'+Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(owner+'|'+url+'|'+(live?FEISHU+'|'+conversationId:NAME))))).slice(0,16).map(n=>n.toString(16).padStart(2,'0')).join('');
   if(q.method==='events/unsubscribe'){
    if(live)await env.DB.prepare('UPDATE feishu_delivery SET context_cipher=NULL WHERE sub_id=?').bind(id).run();
    await env.DB.prepare(live?'DELETE FROM feishu_subscription WHERE owner=? AND id=?':'DELETE FROM probe_subscription WHERE owner=? AND id=?').bind(owner,id).run();return reply({});
   }
   let len=0;try{if(p.delivery.secret.startsWith('whsec_'))len=bytes(p.delivery.secret.slice(6)).length;}catch{}
   if(len<24||len>64)return error(-32602,'Invalid callback signing key');
   const sub={id,url,secret:p.delivery.secret}, challenge=crypto.randomUUID();
   let options;try{options=await signed(sub,'verify_'+crypto.randomUUID(),{type:'verification',challenge});}catch(e){
    console.info('probe signing failure:',e?.name||'unknown');
    return error(-32015,'Could not sign callback challenge','signing_failed');
   }
   let check;try{check=await fetch(url,options);}catch(e){
    console.info('probe fetch failure:',e?.name||'unknown',classifyFetch(e));
    return error(-32015,'Callback challenge fetch failed',classifyFetch(e)==='timeout'?'timeout':'connection_failed');
   }
   if(!check.ok){console.info('probe challenge HTTP status:',check.status);return error(-32015,'Callback challenge failed',check.status===403?'forbidden':check.status>=300&&check.status<400?'redirect_rejected':'challenge_failed');}
   if((await check.json().catch(()=>null))?.challenge!==challenge)return error(-32015,'Callback did not echo challenge','challenge_failed');
   console.info('probe challenge verified');
   const expires=Date.now()+(live?24*60:15)*60*1000;
   if(live)await env.DB.prepare('INSERT INTO feishu_subscription(owner,conversation_id,id,encrypted,expires) VALUES(?,?,?,?,?) ON CONFLICT(owner,conversation_id) DO UPDATE SET id=excluded.id,encrypted=excluded.encrypted,expires=excluded.expires').bind(owner,conversationId,id,await seal(env,sub),expires).run();
   else await env.DB.prepare('INSERT INTO probe_subscription(owner,id,encrypted,expires,state) VALUES(?,?,?,?,?) ON CONFLICT(owner) DO UPDATE SET id=excluded.id,encrypted=excluded.encrypted,expires=excluded.expires,state=CASE WHEN probe_subscription.id=excluded.id THEN probe_subscription.state ELSE excluded.state END').bind(owner,id,await seal(env,sub),expires,'ready').run();
   return reply({id,refreshBefore:new Date(live?expires-3600000:expires).toISOString(),cursor:null,truncated:false});
  }
  if(q.method==='tools/call'&&p.name===tool.name){
   const row=await env.DB.prepare('SELECT id,encrypted,expires,state FROM probe_subscription WHERE owner=?').bind(owner).first();
   const outcome=await deliver(env,owner,row,'仅用于验证 MCP 回调的模拟消息');
   return reply(resultText(outcome.status,outcome.status!=='callback_accepted'));
  }
 }catch{return error(-32000,'Probe verification or delivery failed; no automatic retry');}
 return error(-32601,'Method not found');
}};
