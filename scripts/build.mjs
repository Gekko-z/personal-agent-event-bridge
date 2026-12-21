import {mkdirSync,readFileSync,writeFileSync,copyFileSync} from 'node:fs';
const root=new URL('../',import.meta.url);
const file=p=>new URL(p,root);
const read=p=>readFileSync(file(p),'utf8');
for(const dir of ['server','.openai','drizzle'])mkdirSync(file('dist/'+dir),{recursive:true});
const prompt=read('docs/feishu-handler-prompt.md');
writeFileSync(file('dist/server/index.js'),'const FEISHU_INSTRUCTIONS='+JSON.stringify(prompt)+';\n'+read('worker/index.js'));
for(const p of ['.openai/hosting.json','drizzle/0000_subscriptions.sql','drizzle/0001_feishu.sql','drizzle/0002_context.sql'])copyFileSync(file(p),file('dist/'+p));
