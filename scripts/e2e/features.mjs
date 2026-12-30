import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core'; import c from '@sparticuz/chromium';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const dist=fileURLToPath(new URL('../../dist', import.meta.url)), O='http://localhost:4500';
const pad=n=>String(n).padStart(2,'0');
const t=d=>{const x=new Date(d);return `${x.getUTCFullYear()}${pad(x.getUTCMonth()+1)}${pad(x.getUTCDate())}${pad(x.getUTCHours())}${pad(x.getUTCMinutes())}00 +0000`};
const names=['One','Two','Three','Gone','Refused'];
let m3u=`#EXTM3U x-tvg-url="${O}/epg.xml"\n`+names.map((n,i)=>`#EXTINF:-1 tvg-id="c${i+1}" tvg-chno="${i+1}" group-title="News",${n}\n${O}/${n==='Gone'?'gone':n==='Refused'?'refused':'live'}/${i+1}${n==='Gone'||n==='Refused'?'.m3u8':''}\n`).join('');
m3u+=Array.from({length:12000},(_,i)=>`#EXTINF:-1 tvg-chno="${i+100}" group-title="Bulk",Bulk channel ${i}\n${O}/live/b${i}\n`).join('');
const now=Date.now();
const epg=`<tv><channel id="c1"><display-name>One</display-name></channel><programme start="${t(now-1800e3)}" stop="${t(now+1800e3)}" channel="c1"><title>Current Show</title></programme><programme start="${t(now+5400e3)}" stop="${t(now+9000e3)}" channel="c1"><title>Later Show</title></programme></tv>`;
const types={js:'text/javascript',css:'text/css',html:'text/html',svg:'image/svg+xml',webm:'video/webm',json:'application/json'};
fs.mkdirSync('out',{recursive:true});
execFileSync('ffmpeg',['-loglevel','error','-y','-f','lavfi','-i','testsrc=size=640x360:rate=15','-t','60','-c:v','libvpx','-b:v','200k','out/ch.webm']);
const video=fs.readFileSync('out/ch.webm');
http.createServer((q,r)=>{const u=q.url.split('?')[0];
 const send=(code,type,body)=>{r.writeHead(code,{'content-type':type,'access-control-allow-origin':'*'});r.end(body)};
 if(u==='/list.m3u')return send(200,'audio/x-mpegurl',m3u);
 if(u==='/epg.xml')return send(200,'application/xml',epg);
 if(u.startsWith('/live/'))return send(200,'video/webm',video);
 if(u.startsWith('/gone/'))return send(404,'text/plain','no');
 if(u.startsWith('/refused/'))return send(403,'text/plain','no');
 let f=path.join(dist,u); if(!f.startsWith(dist)||!fs.existsSync(f)||fs.statSync(f).isDirectory())f=dist+'/index.html';
 send(200,types[f.split('.').pop()]||'application/octet-stream',fs.readFileSync(f));
}).listen(4500);
const b=await puppeteer.launch({executablePath:await c.executablePath(),args:[...c.args,'--autoplay-policy=no-user-gesture-required'],headless:true});
const p=await b.newPage(); await p.setViewport({width:1280,height:720});
const errors=[]; p.on('pageerror',e=>errors.push(e.message));
let workers=0; p.on('workercreated',w=>{if(w.url().includes('m3u'))workers++});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const text=()=>p.evaluate(()=>document.body.innerText);
const click=(label)=>p.evaluate(l=>{const e=[...document.querySelectorAll('button,a,summary,[role=button]')].find(x=>(x.getAttribute('aria-label')||x.innerText||'').trim().startsWith(l));if(!e)return false;e.click();return true},label);
let fail=0; const check=(n,ok)=>{console.log((ok?'PASS ':'FAIL ')+n);if(!ok)fail++};
const player=()=>p.evaluate(()=>document.querySelector('[data-tv-player]')?.innerText||'');
const src=()=>p.evaluate(()=>document.querySelector('[data-tv-player] video')?.currentSrc||'');
await p.goto(O); await p.waitForSelector('#welcome-link');
await p.type('#welcome-link',O+'/list.m3u'); await p.keyboard.press('Enter'); await sleep(2500);
for(let i=0;i<4;i++){ if(await click('Import playlist')) { await sleep(6000); break; } }
await p.screenshot({path:'out/1.png'});



const open1=()=>p.evaluate(()=>[...document.querySelectorAll('button')].find(b=>b.innerText.split('\n').map(s=>s.trim()).includes('One'))?.click());
check('large playlist parsed in a worker', workers===1);
const title=async()=>{await p.mouse.move(100,100);await p.mouse.move(200,150);await sleep(300);return (await player()).split('\n').slice(0,4).join(' | ')};
await click('Live'); await sleep(1200);
console.log((await text()).slice(0,300).replace(/\n+/g,' | '));
await open1(); await sleep(1500); await p.screenshot({path:'out/2.png'});
if(!await p.$('[data-tv-player]')) { await click('Watch')||await click('Full screen')||await click('Play'); await sleep(1500); }
await sleep(1500); check('player opens', !!await p.$('[data-tv-player]'));
console.log(await title(), await src());
await p.keyboard.press('PageUp'); await sleep(2000); check('PageUp goes to channel 2', (await src()).endsWith('/live/2'));
await p.keyboard.press('PageDown'); await sleep(2000); check('PageDown returns to 1', (await src()).endsWith('/live/1'));
await p.keyboard.press('Digit3'); await sleep(2500); check('typing 3 goes to channel 3', (await src()).endsWith('/live/3'));
await p.keyboard.press('KeyL'); await sleep(2000); check('L returns to the last channel', (await src()).endsWith('/live/1'));
await p.keyboard.press('Digit9'); await p.keyboard.press('Digit9'); await sleep(1900); check('unknown number is reported', (await player()).includes('No channel 99'));
await sleep(2000);
await p.keyboard.press('ArrowUp'); await sleep(800); check('web Up arrow does not change channel', (await src()).endsWith('/live/1'));
await p.keyboard.press('Digit4'); await sleep(20000); console.log((await player()).replace(/\n+/g,' | ')); check('404 is explained', (await player()).includes('no longer has'));
await p.screenshot({path:'out/3.png'});
await p.keyboard.press('Digit5'); await sleep(18000); console.log((await player()).replace(/\n+/g,' | ')); check('403 is explained', (await player()).includes('refused access'));
await p.keyboard.press('Digit1'); await sleep(2500);
await p.mouse.move(300,200); await p.evaluate(()=>document.querySelector('[data-tv-player] [aria-label="Settings"]').click()); await sleep(300); check('menu has sleep timer and last channel', /Sleep timer/.test(await player()) && /Back to/.test(await player()));
await p.screenshot({path:'out/4.png'});
await click('Sleep timer'); await sleep(200); await click('15 min'); await sleep(300); await p.evaluate(()=>document.querySelector('[data-tv-player] [aria-label="Settings"]').click()); await sleep(300); check('sleep timer counts down', /15 min left/.test(await player())); await p.evaluate(()=>document.querySelector('[data-tv-player] [aria-label="Settings"]').click());
await p.evaluate(()=>window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))); await sleep(800);
check('Escape closes player', !await p.$('[data-tv-player]'));
// TV mode
await p.goto(O+'?tv=1'); await sleep(3000); await click('Live'); await sleep(1500); await open1(); await sleep(1500);
if(!await p.$('[data-tv-player]')) { await click('Watch')||await click('Full screen')||await click('Play'); }
await sleep(2500); await p.evaluate(()=>document.activeElement?.blur());
await p.keyboard.press('ArrowUp'); await sleep(2000); check('TV: Up changes channel', (await src()).endsWith('/live/2'));
await p.keyboard.press('ArrowRight'); await sleep(500); check('TV: Right reaches the controls', await p.evaluate(()=>!!document.activeElement?.closest('[data-tv-player]')&&document.activeElement.tagName!=='BODY'));
await sleep(5000); await p.keyboard.press('ArrowDown'); await sleep(2000); check('TV: after controls fade, Down changes channel', (await src()).endsWith('/live/1'));
await p.evaluate(()=>window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))); 
// guide offset + backup
await p.goto(O); await sleep(3000);
await click('Settings'); await sleep(800); console.log((await text()).replace(/\n+/g,' | ').slice(0,400));
await click('Connections'); await sleep(800);
await p.evaluate(()=>document.querySelectorAll('details').forEach(d=>d.open=true)); await sleep(300);
const sel=await p.$('details select'); check('guide time control shown', !!sel); if(sel){await sel.select('-2'); await sleep(1500);
}
await p.goto(O); await sleep(2500); await click('Live'); await sleep(1500);
check('guide offset moves the programme', (await text()).includes('Later Show'));
await p.screenshot({path:'out/5.png'});
await p.goto(O); await sleep(2500); await click('Settings'); await sleep(600); await click('About and storage'); await sleep(800);
await p.screenshot({path:'out/6.png'}); check('backup panel shown', (await text()).includes('Save backup'));
const cdp=await p.createCDPSession(); fs.rmSync('out/dl',{recursive:true,force:true}); fs.mkdirSync('out/dl',{recursive:true}); await cdp.send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:path.resolve('out/dl')});
await p.type('[aria-label="Backup passphrase"]','correct horse'); await click('Save backup'); await sleep(5000);
const files=fs.readdirSync('out/dl'); check('backup file downloads', files.length>0);
if(files.length){const before=await (await p.$('input[type=file][accept*=json]')).uploadFile('out/dl/'+files[0]); await sleep(6000);
 await p.goto(O); await sleep(3000); check('app loads after restore', (await text()).length>100);}
console.log('page errors:',errors); console.log('failures:',fail); await b.close(); process.exit(fail?1:0);
