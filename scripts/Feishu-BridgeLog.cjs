'use strict';
const fs=require('node:fs'),{join}=require('node:path');
const dir=join(process.env.LOCALAPPDATA,'PersonalAgentEventBridge','bridge-status');
const stages=new Set(['starting','ready','socket_connected','cli_exited','cli_error','process_exit','heartbeat','received','local_receipt_error','local_forwarder_error','credential_missing','forward','bounded_exit']);
function log(component,stage,result){
 if(!['listener','forwarder'].includes(component)||!stages.has(stage))return;
 const row={time:new Date().toISOString(),component,stage,pid:process.pid};
 if(typeof result==='number'||typeof result==='string'&&/^(?:[a-zA-Z][a-zA-Z0-9_-]{0,47})$/.test(result))row.result=result;
 try{
  fs.mkdirSync(dir,{recursive:true});
  const p=join(dir,component+'.jsonl');
  if((fs.statSync(p,{throwIfNoEntry:false})?.size??0)>1024*1024)fs.renameSync(p,p+'.previous');
  fs.appendFileSync(p,JSON.stringify(row)+'\n',{encoding:'utf8'});
 }catch{console.error('bridge_status_write_error');}
}
module.exports={log};
