import {createInterface} from 'node:readline';
import {randomBytes} from 'node:crypto';

const origin = new URL(process.argv[2]);
if (origin.protocol !== 'https:' || !origin.hostname.endsWith('.chatgpt.site') ||
    origin.port || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash) {
  throw new Error('Supply the exact HTTPS ChatGPT Site origin you own.');
}
const input = createInterface({input:process.stdin, terminal:false});
const iterator = input[Symbol.asyncIterator]();
const token = (await iterator.next()).value?.trim();
input.close();
if (!token || /\s/.test(token)) throw new Error('Supply the Site service token on stdin.');
const text = 'Site-to-Dot ' + randomBytes(6).toString('hex');
const response = await fetch(new URL('/feishu/events',origin), {
  method:'POST', redirect:'manual', signal:AbortSignal.timeout(12000),
  headers:{'content-type':'application/json','OAI-Sites-Authorization':'Bearer '+token},
  body:JSON.stringify({synthetic:true,text}),
});
const result = await response.json().catch(()=>null);
const exactText = result?.received === true && result?.text === text;
console.log(JSON.stringify({http:response.status,text,exactText,delivery:result?.delivery}));
if (!response.ok || !exactText || result?.delivery !== 'callback_accepted') process.exitCode=1;
