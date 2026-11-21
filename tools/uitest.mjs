// UI smoke test (headless google-chrome, CDP): play advances time, pause holds, seek (slider + API), ported effect renders (all 17 effects load as real ports), 4:3 box, seek determinism, no page exceptions. usage: node tools/uitest.mjs
import {spawn} from 'child_process';import fs from 'fs';import http from 'http';import path from 'path';import {fileURLToPath} from 'url';
const root=path.join(path.dirname(fileURLToPath(import.meta.url)),'../web');
const srv=http.createServer((q,r)=>{let p=path.join(root,q.url.split('?')[0]);if(p.endsWith('/'))p+='index.html';fs.readFile(p,(e,d)=>{if(e){r.writeHead(404);r.end();return;}const m={'.html':'text/html','.js':'text/javascript','.json':'application/json','.bin':'application/octet-stream','.s3m':'application/octet-stream'};r.writeHead(200,{'content-type':m[path.extname(p)]||'application/octet-stream'});r.end(d);});}).listen(0);
await new Promise(r=>srv.on('listening',r));
const ch=spawn('google-chrome',['--headless=new','--no-sandbox','--disable-gpu','--autoplay-policy=no-user-gesture-required','--window-size=1100,900','--remote-debugging-port=9338','about:blank'],{stdio:'ignore'});
await new Promise(r=>setTimeout(r,2000));
const tabs=await (await fetch('http://localhost:9338/json')).json();const ws=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl);await new Promise(r=>ws.onopen=r);
let id=0;const pend={};let exc=0;ws.onmessage=m=>{const d=JSON.parse(m.data);if(d.id&&pend[d.id])pend[d.id](d);if(d.method==='Runtime.exceptionThrown'){exc++;console.log('EXC',JSON.stringify(d.params.exceptionDetails).slice(0,300));}};
const send=(method,params={})=>new Promise(r=>{pend[++id]=r;ws.send(JSON.stringify({id,method,params}))});
const ev=async e=>(await send('Runtime.evaluate',{expression:e,returnByValue:true,awaitPromise:true})).result.result.value;
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const ok=(n,c,x='')=>{console.log(c?'PASS':'FAIL',n,x);if(!c)process.exitCode=1};
await send('Runtime.enable');await send('Page.navigate',{url:`http://localhost:${srv.address().port}/index.html`});await wait(1500);for(let i=0;i<150&&!(await ev('window.stv&&stv.ready===true'));i++)await wait(200);   // effects are preloaded before play
const cur=()=>ev('stv.cur()');
const box=await ev('(()=>{const r=document.getElementById("stage").getBoundingClientRect();return [r.width,r.height]})()');
ok('stage is 4:3',Math.abs(box[0]/box[1]-4/3)<0.02,box.join('x'));
await ev('document.getElementById("pp").click()');await wait(3500);const t1=await cur();ok('time advances while playing',t1>2,t1.toFixed(2)+' s');
await ev('document.getElementById("pp").click()');const a=await cur();await wait(1200);const b=await cur();ok('pause holds',a===b,a.toFixed(2)+' '+b.toFixed(2));
await ev('(()=>{const s=document.getElementById("seek");s.value=2200;s.dispatchEvent(new Event("input"));})()');await wait(1500);
const s1=await cur();ok('slider seek to 220 s',Math.abs(s1-220)<0.5,s1.toFixed(2));
ok('fx13 (crowd - Dali) loaded as a real port at 220 s',await ev('stv.ported(13)'));
const px=()=>ev('(()=>{const c=document.getElementById("c"),d=c.getContext("2d").getImageData(0,0,c.width,c.height).data;let n=0;const s=new Set();for(let i=0;i<d.length;i+=4){if(d[i]|d[i+1]|d[i+2])n++;s.add(d[i]<<16|d[i+1]<<8|d[i+2])}return [c.width,c.height,n,s.size]})()');
const [w,h,n,cols]=await px();ok('fx13 canvas 320x200 non-empty',w===320&&h===200&&n>10000,`${n} lit px, ${cols} colours`);
const hash=()=>ev('(()=>{const c=document.getElementById("c");return Array.from(c.getContext("2d").getImageData(0,0,320,200).data).reduce((a,v,i)=>(a*31+v+i)>>>0,7)})()');
await ev('stv.seek(225.5)');await wait(400);const h1=await hash();await ev('stv.seek(150)');await wait(300);await ev('stv.seek(225.5)');await wait(400);const h2=await hash();
ok('seek(225.5) twice gives the same picture (pure function of music time)',h1===h2);
await ev('stv.seek(226.5)');await wait(400);ok('picture changes with time',(await hash())!==h1);
await ev('document.getElementById("pp").click()');await wait(2000);const p1=await cur();ok('play resumes after seek',p1>226.5&&p1<231,p1.toFixed(2));
await ev('document.getElementById("pp").click()');   // pause: the hash must not move with time
await ev('stv.seek(208.5)');await wait(1500);ok('fx12 (checker tunnel) loaded as a real port at 208.5 s',await ev('stv.ported(12)'));const k1=await hash();
await ev('stv.seek(150)');await wait(300);await ev('stv.seek(208.5)');await wait(1500);ok('fx12 seek(208.5) twice gives the same picture (replayed feedback state)',k1===await hash());
await ev('stv.seek(190)');await wait(4000);ok('fx11 (blue ring, shared 0x2217d engine) loaded as a real port at 190 s',await ev('stv.ported(11)'));const r1=await hash();
await ev('stv.seek(150)');await wait(300);await ev('stv.seek(190)');await wait(4000);ok('fx11 seek(190) twice gives the same picture',r1===await hash());
await ev('stv.seek(262)');await wait(5000);ok('fx15 (blue sphere) loaded as a real port at 262 s',await ev('stv.ported(15)'));
await ev('stv.seek(275)');await wait(6000);ok('fx16 (green blob) loaded as a real port at 275 s',await ev('stv.ported(16)'));
await ev('stv.seek(245)');await wait(2500);ok('fx14 (bar photo + logo) loaded as a real port at 245 s',await ev('stv.ported(14)'));const m1=await hash();
await ev('stv.seek(150)');await wait(300);await ev('stv.seek(245)');await wait(2500);ok('fx14 seek(245) twice gives the same picture (replayed feedback state)',m1===await hash());
await ev('stv.seek(145)');await wait(4000);ok('fx09 (flower blob) loaded as a real port at 145 s',await ev('stv.ported(9)'));
await ev('stv.seek(88)');await wait(3000);ok('fx05 (cube grid) loaded as a real port at 88 s',await ev('stv.ported(5)'));
await ev('stv.seek(10)');await wait(4000);ok('fx00 (helicopter) loaded as a real port at 10 s',await ev('stv.ported(0)'));const o1=await hash();
await ev('stv.seek(150)');await wait(300);await ev('stv.seek(10)');await wait(4000);ok('fx00 seek(10) twice gives the same picture (pure function of music time)',o1===await hash());
await ev('stv.seek(70)');await wait(4000);ok('fx04 (light lines) loaded as a real port at 70 s',await ev('stv.ported(4)'));const q1=await hash();
await ev('stv.seek(150)');await wait(300);await ev('stv.seek(70)');await wait(4000);ok('fx04 seek(70) twice gives the same picture (replayed feedback state)',q1===await hash());
await ev('stv.seek(28)');await wait(4000);ok('fx01 (light rays) loaded as a real port at 28 s',await ev('stv.ported(1)'));const w1=await hash();
await ev('stv.seek(150)');await wait(300);await ev('stv.seek(28)');await wait(4000);ok('fx01 seek(28) twice gives the same picture (replayed feedback state)',w1===await hash());
for (const [i, name, t] of [[2, 'moire plasma', 40], [6, 'vortex', 100], [3, 'moire + logo', 58], [7, 'voronoi wire', 120], [8, 'star logo', 130], [10, 'megablast logo', 165]]) {
  await ev(`stv.seek(${t})`); await wait(3500); ok(`fx${String(i).padStart(2, '0')} (${name}) loaded as a real port at ${t} s`, await ev(`stv.ported(${i})`)); const a1 = await hash();
  await ev('stv.seek(5)'); await wait(300); await ev(`stv.seek(${t})`); await wait(3500); ok(`fx${String(i).padStart(2, '0')} seek(${t}) twice gives the same picture`, a1 === await hash());
}
ok('no page exceptions',exc===0);
ch.kill();srv.close();process.exit(process.exitCode||0);
