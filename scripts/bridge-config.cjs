'use strict';
const {join}=require('node:path');
function config(){
 const {LOCALAPPDATA,APPDATA,LARK_CLI_BIN,FEISHU_BRIDGE_ROUTES}=process.env;
 const routes=JSON.parse(FEISHU_BRIDGE_ROUTES||'{}');
 if(!Object.keys(routes).length)throw Error('Missing routes');
 for(const [id,route] of Object.entries(routes)){
  if(!/^oc_[a-zA-Z0-9]+$/.test(id)||!['direct','group','group_all'].includes(route))throw Error('Invalid route');
  if(route!=='direct'&&!/^ou_[a-zA-Z0-9]+$/.test(process.env.FEISHU_BOT_ID||''))throw Error('Missing bot ID');
 }
 const env={...process.env,LARKSUITE_CLI_NO_UPDATE_NOTIFIER:'1',LARKSUITE_CLI_NO_SKILLS_NOTIFIER:'1'};
 for(const k of Object.keys(env))if(/^(FEISHU_|PROBE_STORE_KEY)/i.test(k))delete env[k];
 return {routes,env,root:join(LOCALAPPDATA,'PersonalAgentEventBridge','incoming'),
  cli:LARK_CLI_BIN||join(APPDATA,'npm','node_modules','@larksuite','cli','bin','lark-cli.exe')};
}
function selectEvent(v,routes,bot=process.env.FEISHU_BOT_ID){
 if(!v||!/^om_[a-zA-Z0-9]+$/.test(v.message_id)||!/^ou_[a-zA-Z0-9]+$/.test(v.sender_id)||v.sender_type==='bot'||!Object.hasOwn(routes,v.chat_id))return null;
 const rule=routes[v.chat_id];
 if(rule!=='direct'&&!/^ou_[a-zA-Z0-9]+$/.test(bot??''))return null;
 const mentionedBot=rule!=='direct'&&Array.isArray(v.mentions)&&v.mentions.some(m=>m?.id===bot);
 if(rule==='direct'?v.chat_type!=='p2p':v.chat_type!=='group'||!(rule==='group_all'||(rule==='group'&&mentionedBot)))return null;
 return {chat_id:v.chat_id,chat_type:v.chat_type,message_id:v.message_id,sender_id:v.sender_id,
  mentions:mentionedBot?[{id:bot}]:[],reply_to:/^om_[a-zA-Z0-9]+$/.test(v.reply_to)?v.reply_to:null};
}
module.exports={config,selectEvent};
