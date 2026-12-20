import { createRequire } from 'module';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require('/opt/node-tools/node_modules/playwright'); }
import path from 'path'; import fs from 'fs';
const dir = path.dirname(new URL(import.meta.url).pathname);
fs.mkdirSync(path.join(dir,'jpg'),{recursive:true});
const b = await pw.chromium.launch(); const p = await b.newPage({viewport:{width:1200,height:1200}});
await p.goto('file://'+path.join(dir,'perfil.html')); await p.evaluate(()=>document.fonts.ready);
for (const id of ['avatar','hl-1-empieza','hl-2-como-leer','hl-3-registro','hl-4-gratis','hl-5-glosario','hl-6-18'])
  await p.locator('#'+id).screenshot({path:path.join(dir,'jpg',id+'.jpg'),type:'jpeg',quality:92});
await b.close(); console.log('ok');
