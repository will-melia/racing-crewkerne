// Headless screenshots. node tools/shot.mjs OUT.png "URL-or-path" [--js "expr"] [--size 1280x720] [--wait 0]
import puppeteer from 'puppeteer-core'; const a = process.argv.slice(2), o = (k, d) => { const i = a.indexOf('--' + k); return i < 0 ? d : a[i + 1]; }, [w, h] = o('size', '1280x720').split('x').map(Number);
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio', '--autoplay-policy=no-user-gesture-required'] }); const p = await b.newPage(); await p.setViewport({ width: w, height: h });
p.on('console', m => { if (['error', 'warn'].includes(m.type())) console.log(m.type() + ':', m.text().slice(0, 600)); }); p.on('pageerror', e => console.log('PAGEERROR', String(e.stack || e).slice(0, 800)));
const url = a[1].startsWith('http') ? a[1] : `http://localhost:${process.env.PORT||5199}/` + a[1]; await p.goto(url, { waitUntil: 'domcontentloaded' });
try { await p.waitForFunction('window.READY===true', { timeout: 120000 }); } catch { console.log('timed out waiting for READY'); }
if (o('js')) console.log('js:', JSON.stringify(await p.evaluate(o('js')))); await new Promise(r => setTimeout(r, +o('wait', 0))); await p.screenshot({ path: a[0], type: a[0].endsWith('jpg') ? 'jpeg' : 'png' }); await b.close();
