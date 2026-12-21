import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createHmac} from 'node:crypto';
import worker from '../worker/index.js';
import {selectEvent} from './bridge-config.cjs';

const db=new DatabaseSync(':memory:');
for(const migration of ['0000_subscriptions','0001_feishu'])db.exec(readFileSync(new URL('../drizzle/'+migration+'.sql',import.meta.url),'utf8'));
const env={
 PROBE_STORE_KEY:Buffer.alloc(32,11).toString('base64'),FEISHU_BRIDGE_KEY:'unit-test-key',
 FEISHU_BRIDGE_ROUTES:JSON.stringify({oc_direct:'direct',oc_group:'group'}),
 DB:{prepare(q){return {bind(...args){return {
  async run(){return {meta:db.prepare(q).run(...args)}},
  async all(){return {results:db.prepare(q).all(...args)}},
  async first(){return db.prepare(q).get(...args)??null},
 }}}}},
};
const key=Buffer.alloc(32,7), callback='https://chatgpt.com/fixture';
const messages=[];
const realFetch=globalThis.fetch;
globalThis.fetch=async (url,opts)=>{
 assert.equal(url,callback);assert.equal(opts.redirect,'manual');
 const b=JSON.parse(opts.body);
 const {['webhook-id']:id,['webhook-timestamp']:time,['webhook-signature']:sig}=opts.headers;
 assert.equal(sig,'v1,'+createHmac('sha256',key).update(id+'.'+time+'.'+opts.body).digest('base64'));
 if(b.type==='verification')return Response.json({challenge:b.challenge});
 messages.push(b);return new Response(null,{status:204});
};
const call=(method,params={})=>worker.fetch(new Request('https://fixture.invalid/mcp',{method:'POST',headers:{'oai-authenticated-user-id':'test-owner'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})}),env);
const subscribe=id=>call('events/subscribe',{name:'feishu.message.received',arguments:{conversationId:id},delivery:{mode:'webhook',url:callback,secret:'whsec_'+key.toString('base64')}});
const ingress=(payload,auth='unit-test-key',bindings=env)=>worker.fetch(new Request('https://fixture.invalid/bridge/feishu',{method:'POST',headers:{'x-feishu-bridge-key':auth},body:JSON.stringify(payload)}),bindings);
try{
 const listed=(await (await call('events/list')).json()).result.events;
 assert.deepEqual(listed.map(x=>x.name),['probe.received','feishu.message.received']);
 assert.ok((await (await subscribe('oc_direct')).json()).result.id);
 assert.ok((await (await subscribe('oc_group')).json()).result.id);
 const base={conversationId:'oc_direct',conversationKind:'direct',messageId:'om_direct001',senderId:'ou_friend',messageType:'text',body:'{"text":"  帮我算 17×23\\n"}'};
 assert.equal((await ingress(base,'bad')).status,401);
 assert.equal((await ingress(base,'unit-test-key',{...env,FEISHU_BRIDGE_KEY:''})).status,503);
 assert.equal((await ingress({...base,conversationKind:'group'})).status,400);
 assert.equal((await ingress({...base,conversationId:'oc_unselected'})).status,400);
 assert.deepEqual(await (await ingress(base)).json(),{status:'callback_accepted'});
 assert.deepEqual(await (await ingress(base)).json(),{status:'already_attempted'});
 assert.equal(messages[0].data.body,base.body);
 assert.equal(messages[0].data.conversationKind,'direct');
 const group={...base,conversationId:'oc_group',conversationKind:'group',messageId:'om_group002',body:'{"text":"@_user_1 不用暗号"}'};
 assert.equal((await ingress(group)).status,400);
 assert.equal((await ingress({...group,mentionedBot:true,parentMessageId:'om_fileref'})).status,200);
 assert.equal(messages[1].data.body,group.body);
 assert.equal(messages[1].data.parentMessageId,'om_fileref');
 assert.equal(messages.length,2);
 await call('events/unsubscribe',{name:'feishu.message.received',arguments:{conversationId:'oc_direct'},delivery:{mode:'webhook',url:callback}});
 assert.equal((await ingress({...base,messageId:'om_direct003'})).status,409);


 const routes={oc_direct:'direct',oc_group:'group_all'};
 const msg={chat_id:'oc_group',chat_type:'group',sender_id:'ou_friend',message_id:'om_group003',body:'private'};
 const selected=selectEvent(msg,routes);
 assert.equal(selected.message_id,msg.message_id);
 assert.equal(selected.body,undefined);
 assert.equal(selectEvent({...msg,sender_type:'bot'},routes),null);
 assert.equal(selectEvent({...msg,chat_id:'oc_other'},routes),null);
 assert.equal(selectEvent({...msg,chat_type:'p2p'},routes),null);
 assert.equal(selectEvent(msg,{oc_group:'group'},'ou_robot'),null);
 assert.ok(selectEvent({...msg,mentions:[{id:'ou_robot'}]},{oc_group:'group'},'ou_robot'));
 assert.ok(selectEvent({...msg,chat_id:'oc_direct',chat_type:'p2p'},routes));
 env.FEISHU_BRIDGE_ROUTES=JSON.stringify(routes);
 const plain={...group,messageId:msg.message_id,mentionedBot:false,body:'  exact text  '};
 assert.equal((await ingress({...plain,conversationKind:'direct'})).status,400);
 assert.equal((await ingress(plain)).status,200);
 assert.equal(messages[2].data.body,plain.body);
 assert.equal((await ingress(plain)).status,200);
 assert.equal(messages.length,3);
 console.log('Feishu tests passed: allowlist, direct, mentions, all group, metadata only, exact body, signed callback, deduplication and unsubscribe.');
}finally{globalThis.fetch=realFetch;db.close();}
