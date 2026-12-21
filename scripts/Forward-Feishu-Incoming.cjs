const fs=require('node:fs'); const {join}=require('node:path');const {execFile}=require('node:child_process');const {promisify}=require('node:util');
const run=promisify(execFile);
const {config,selectEvent}=require('./bridge-config.cjs');
const {root,env,cli,routes}=config();
fs.mkdirSync(root,{recursive:true});
const site=new URL(process.env.FEISHU_BRIDGE_SITE);
if(site.protocol!=='https:'||!site.hostname.endsWith('.chatgpt.site')||site.username||site.password||site.port||site.href!==site.origin+'/')throw Error('Expected a private Site origin');
const diag=(s,r)=>require('./Feishu-BridgeLog.cjs').log('forwarder',s,r);diag('starting');setInterval(()=>diag('heartbeat'),60000).unref();process.on('exit',c=>diag('process_exit',c));
if(process.stdin.isTTY)throw Error('Use the secure PowerShell launcher');
require('node:readline').createInterface({input:process.stdin}).once('line',line=>{let keys;try{keys=JSON.parse(line)}catch{throw Error('Invalid credential input')}start(keys)});
function start(keys){
 if(!keys.site||!keys.bridge){diag('credential_missing');process.exitCode=2;return;}
 setInterval(()=>{void scan();},3000);
 let busy=false;diag('ready');console.log('FORWARDER READY'); void scan();
 async function scan(){
 if(busy)return;busy=true;
 try{
 const pending=fs.readdirSync(root).filter(x=>/^om_[a-zA-Z0-9]+\.json$/.test(x)&&!fs.existsSync(join(root,x+'.delivery')))
  .map(file=>({file,time:fs.statSync(join(root,file)).mtimeMs})).sort((a,b)=>a.time-b.time);
 for(const {file} of pending){
  const p=join(root,file),mark=p+'.delivery';if(fs.existsSync(mark))continue;
  const e=JSON.parse(fs.readFileSync(p,'utf8'));const id=e.message_id;
  if(file!==id+'.json'||!/^ou_[a-zA-Z0-9]+$/.test(e.sender_id??''))continue;
  const selected=selectEvent(e,routes);if(!selected)continue;
  const route=e.chat_type==='group'?'group':'direct',mention=selected.mentions.length>0;
  let original;try{
    const {stdout}=await run(cli,['api','GET','/open-apis/im/v1/messages/'+id,'--as','bot'],{env,timeout:8000,windowsHide:true});
    original=JSON.parse(stdout).data?.items?.find(x=>x.message_id===id&&x.chat_id===e.chat_id);
  }catch{}
  if(!original||typeof original.body?.content!=='string'){
    fs.writeFileSync(mark,JSON.stringify({status:'original_unavailable'}));diag('forward','original_unavailable');continue;
  }
  const data={conversationId:e.chat_id,conversationKind:route,messageId:id,senderId:e.sender_id,messageType:original.msg_type,body:original.body.content,parentMessageId:original.parent_id??e.reply_to??null,mentionedBot:mention,mentionedBotId:selected.mentions[0]?.id??null};
  let status;try{const r=await fetch(new URL('/bridge/feishu',site),{method:'POST',redirect:'manual',signal:AbortSignal.timeout(10000),headers:{'content-type':'application/json','OAI-Sites-Authorization':'Bearer '+keys.site,'X-Feishu-Bridge-Key':keys.bridge},body:JSON.stringify(data)});const code=(await r.json().catch(()=>null))?.status;
  status=['context_stored','callback_accepted','already_attempted','no_subscription','disabled','delivery_uncertain','callback_rejected','ambiguous_subscription','invalid_or_unconfigured_route'].includes(code)?code:'http_'+r.status;}
  catch{status='network_uncertain';}
  if(status!=='no_subscription'&&status!=='disabled')fs.writeFileSync(mark,JSON.stringify({status,at:new Date().toISOString()}));
  diag('forward',status);
 }}catch{diag('local_forwarder_error');console.log('local_forwarder_error');}finally{busy=false;}
 }
}
