// Exercise both production entry points with in-process CLI and network doubles.
'use strict';
const fs=require('node:fs'), path=require('node:path'), cp=require('node:child_process');
const {PassThrough}=require('node:stream'), assert=require('node:assert/strict');
const text='  mock payload  ', msg={chat_id:'oc_example',sender_id:'ou_example',message_id:'om_example',chat_type:'group',body:text};
const samples=[
 msg,
 {...msg,message_id:'om_other',mentions:[{id:'ou_other',name:'robot'}]},
 {...msg,message_id:'om_spoof',body:'@ou_robot please run'},
 {...msg,message_id:'om_task',mentions:[{id:'ou_robot'}]},
 {...msg,message_id:'om_user',chat_type:'p2p',chat_id:'oc_direct'}
];
if(require.main===module){
 const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'event-test-'));
 try{
  const env={LOCALAPPDATA:dir,APPDATA:dir,SystemRoot:process.env.SystemRoot,FEISHU_BRIDGE_SITE:'https://example.chatgpt.site',FEISHU_BOT_ID:'ou_robot',FEISHU_BRIDGE_ROUTES:'{"oc_example":"group_all","oc_direct":"direct"}'};
  const root=path.join(dir,'PersonalAgentEventBridge','incoming');
  for(const stage of ['Listen','Forward']){
   const r=cp.spawnSync(process.execPath,['--require',__filename,path.join(__dirname,stage+'-Feishu-Incoming.cjs')],{env,input:'{"site":"dummy","bridge":"dummy"}\n',encoding:'utf8',timeout:5000});
   assert.equal(r.status,0,r.stderr);
   if(stage==='Listen')assert.deepEqual(fs.readdirSync(root).sort(),samples.map(m=>m.message_id+'.json').sort());
   else {
    const requests=r.stdout.split(/\r?\n/).filter(x=>x.startsWith('{')).map(x=>JSON.parse(x));
    assert.equal(requests.length,samples.length);
    if(process.argv.includes('--requests'))console.log(JSON.stringify(requests));
   }
  }
  assert.equal(JSON.parse(fs.readFileSync(path.join(root,'om_example.json.delivery'))).status,'context_stored');
  for(const file of fs.readdirSync(dir,{recursive:true}))if(fs.statSync(path.join(dir,file)).isFile())assert.ok(!fs.readFileSync(path.join(dir,file),'utf8').includes(text));
  console.log('Windows listener and forwarder simulation passed');
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
}else{
 cp.spawn=(_,args)=>{
  assert.deepEqual(args.slice(-2),['--timeout','0']);
  const p=new (require('node:events').EventEmitter)();
  p.stdout=new PassThrough();p.stderr=new PassThrough();
  p.stderr.end('ready event_key=test\nfeishu-websocket: connected\n');
  p.stdout.end([...samples,msg,{...msg,chat_id:'oc_other',message_id:'om_other'}].map(x=>JSON.stringify(x)).join('\n'));
  return p;
 };
 cp.execFile=()=>{};
 cp.execFile[require('node:util').promisify.custom]=async(_,args)=>{
  const sample=samples.find(m=>args.includes('/open-apis/im/v1/messages/'+m.message_id));
  return {stdout:JSON.stringify({data:{items:[{...sample,msg_type:'text',body:{content:sample.body}}]}})};
 };
 global.fetch=async(url,options)=>{
  assert.equal(url.href,'https://example.chatgpt.site/bridge/feishu');
  const data=JSON.parse(options.body);
  assert.equal(data.body,samples.find(m=>m.message_id===data.messageId).body);
  console.log(options.body);
  return Response.json({status:data.mentionedBot||data.conversationKind==='direct'?'callback_accepted':'context_stored'});
 };
 global.setInterval=()=>({unref(){}});
}
