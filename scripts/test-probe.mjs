import assert from "node:assert/strict";
import {createHmac} from 'node:crypto';
import worker,{signed,classifyFetch} from '../worker/index.js';
const secret=Buffer.alloc(32,7);
const canonical=await signed({id:'sub_a',secret:'whsec_'+secret.toString('base64')},'abc',{type:'verification',challenge:'x'},200);
assert.equal(canonical.redirect,'manual');
assert.equal(canonical.headers['webhook-signature'],'v1,'+createHmac('sha256',secret).update('abc.200.'+canonical.body).digest('base64'));
assert.equal(classifyFetch(new TypeError('destination not allowed')), 'network_policy');
assert.equal(classifyFetch(new TypeError('generic secret-bearing unknown message')), 'unknown');
const env={DB:{prepare(){return {bind(){return {async all(){return {results:[]}}}}}}}};
for (const [payload,status] of [
 [{synthetic:true,text:'Windows probe only'},200],
 [{synthetic:true,text:'Site-to-Dot 0123456789ab'},200],
 [{synthetic:true,text:'Site-to-Dot 0123456789ab',other:'no'},400],
 [{synthetic:true,text:'unapproved text'},400],
]) {
 const response=await worker.fetch(new Request('https://example.com/feishu/events',{method:'POST',body:JSON.stringify(payload)}),env);
 assert.equal(response.status,status);
 if(status===200) assert.deepEqual(await response.json(),{received:true,text:payload.text,delivery:'no_subscription'});
}
const originalFetch=globalThis.fetch;
try{
 globalThis.fetch=async (url,opts)=>{assert.equal(opts.redirect,'manual'); if(url.includes('developers'))throw new TypeError('network policy blocked'); return new Response(null,{status:204});};
 const response=await worker.fetch(new Request('https://example.com/probe/egress',{method:'POST'}),env);
 assert.deepEqual(await response.json(),{result:[{name:'chatgpt',http:204},{name:'developers',failure:'network_policy'}]});
}finally{globalThis.fetch=originalFetch;}
console.log('9 probe checks passed');
