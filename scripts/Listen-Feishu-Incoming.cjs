const {spawn}=require('node:child_process');const {join}=require('node:path');const {mkdirSync,writeFileSync}=require('node:fs');const {createInterface}=require('node:readline');
const {config,selectEvent}=require('./bridge-config.cjs');
const {cli,env,root,routes}=config();
const p=spawn(cli,['event','consume','im.message.receive_v1','--as','bot','--timeout','0'],{env,windowsHide:true,stdio:['pipe','pipe','pipe']});
const diag=(s,r)=>require('./Feishu-BridgeLog.cjs').log('listener',s,r);diag('starting');setInterval(()=>diag('heartbeat'),60000).unref();process.on('exit',c=>diag('process_exit',c));
p.on('error',e=>{diag('cli_error',e.code??e.name);console.log('CLI ERROR '+(e.code??e.name));});
p.on('exit',c=>{diag('cli_exited',c);console.log('LISTENER EXIT '+c);});
const e=createInterface({input:p.stderr});
e.on('line',l=>{if(l.includes('ready event_key='))diag('ready');if(l.includes('feishu-websocket: connected'))diag('socket_connected');});
mkdirSync(root,{recursive:true});
for(const id of ['SIGTERM','SIGINT'])process.once(id,()=>p.kill());
createInterface({input:p.stdout}).on('line',l=>{let v;try{v=JSON.parse(l);}catch{return;}
 v=selectEvent(v,routes);if(!v)return;
 try{writeFileSync(join(root,v.message_id+'.json'),JSON.stringify(v),{flag:'wx'});diag('received');}catch(err){if(err.code!=='EEXIST'){diag('local_receipt_error');console.log('local_receipt_error');}}
});
