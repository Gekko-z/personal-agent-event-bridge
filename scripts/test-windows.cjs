// Exercise both production entry points with in-process CLI and network doubles.
'use strict';
const fs=require('node:fs'), path=require('node:path'), cp=require('node:child_process');
const {PassThrough}=require('node:stream'), assert=require('node:assert/strict');
const text='  mock payload  ', msg={chat_id:'oc_example',sender_id:'ou_example',message_id:'om_example',chat_type:'group',body:text};
if(require.main===module){
 const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'event-test-'));
 try{
  const env={LOCALAPPDATA:dir,APPDATA:dir,SystemRoot:process.env.SystemRoot,FEISHU_BRIDGE_SITE:'https://example.chatgpt.site',FEISHU_BRIDGE_ROUTES:'{"oc_example":"group_all"}'};
  const root=path.join(dir,'PersonalAgentEventBridge','incoming');
  for(const stage of ['Listen','Forward']){
   const r=cp.spawnSync(process.execPath,['--require',__filename,path.join(__dirname,stage+'-Feishu-Incoming.cjs')],{env,input:'{"site":"dummy","bridge":"dummy"}\n',encoding:'utf8',timeout:5000});
   assert.equal(r.status,0,r.stderr);
   if(stage==='Listen')assert.deepEqual(fs.readdirSync(root),['om_example.json']);
  }
  assert.equal(JSON.parse(fs.readFileSync(path.join(root,'om_example.json.delivery'))).status,'callback_accepted');
  for(const file of fs.readdirSync(dir,{recursive:true}))if(fs.statSync(path.join(dir,file)).isFile())assert.ok(!fs.readFileSync(path.join(dir,file),'utf8').includes(text));
  console.log('Windows listener and forwarder simulation passed');
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
}else{
 cp.spawn=(_,args)=>{
  assert.deepEqual(args.slice(-2),['--timeout','0']);
  const p=new (require('node:events').EventEmitter)();
  p.stdout=new PassThrough();p.stderr=new PassThrough();
  p.stderr.end('ready event_key=test\nfeishu-websocket: connected\n');
  p.stdout.end([msg,msg,{...msg,chat_id:'oc_other',message_id:'om_other'}].map(x=>JSON.stringify(x)).join('\n'));
  return p;
 };
 cp.execFile=()=>{};
 cp.execFile[require('node:util').promisify.custom]=async()=>({stdout:JSON.stringify({data:{items:[{...msg,msg_type:'text',body:{content:text}}]}})});
 global.fetch=async(url,options)=>{
  assert.equal(url.href,'https://example.chatgpt.site/bridge/feishu');
  assert.equal(JSON.parse(options.body).body,text);
  return Response.json({status:'callback_accepted'});
 };
 global.setInterval=()=>({unref(){}});
}
