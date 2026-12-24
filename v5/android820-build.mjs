import {build} from 'esbuild';
import {readFile,writeFile,mkdir,cp,rename} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const path=name=>fileURLToPath(new URL(name,import.meta.url));
const publicReview=process.argv.includes('--public-review');
const out=path(publicReview?'../.preview/public-review/':process.argv.includes('--dot-local')?'../.preview/dot-local-822/':'../.preview/android820/');
await mkdir(out,{recursive:true});
await mkdir(out+'licenses',{recursive:true});
for(const name of ['IBMPlexSansArabic-Regular.ttf','IBMPlexSansArabic-Bold.ttf','OFL.txt'])await cp(path('../public/'+name),out+name);
await cp(path('../public/licenses/'),out+'licenses/',{recursive:true,filter:p=>!publicReview||!p.endsWith('madinah-adhan.txt')});
await build({entryPoints:[path('../src/widget-runtime.mjs')],outfile:out+'widget.js',platform:'browser',target:'chrome110',bundle:true,minify:true,legalComments:'inline'});
const tanzil=await readFile(path('tanzil-uthmani.txt'),'utf8');
const notice=tanzil.slice(tanzil.indexOf('# PLEASE DO NOT REMOVE OR CHANGE THIS COPYRIGHT BLOCK')).split(/\r?\n/).filter(line=>line.startsWith('#')).join('\n')+'\n';
if(!notice.startsWith('# PLEASE DO NOT REMOVE')||!notice.includes('Tanzil Project'))throw Error('Missing Tanzil attribution');
await writeFile(out+'licenses/Tanzil.txt',notice);
await writeFile(out+'widget-runtime.html','<!doctype html><meta charset="utf-8"><script src="widget.js"></script>');

await cp(path('mushaf/'),out+'mushaf/',{recursive:true});
await cp(path('AmiriQuran-Regular.ttf'),out+'AmiriQuran-Regular.ttf');
for(const name of ['QCF-LICENSE','QCF-quran-svg-NOTICE.md','QCF-THIRD_PARTY_NOTICES.md','AmiriQuran-OFL.txt']){
  await cp(path(name),out+'licenses/'+name+'.txt')
}
const css=await readFile(path('style.css'),'utf8')+'\n'+await readFile(path('calendar-only.css'),'utf8')+'\n'+await readFile(path('wird-demo.css'),'utf8');
await writeFile(out+'tasky.css',css+
'@font-face{font-family:AmiriQuran;src:url(AmiriQuran-Regular.ttf)}'+
'@font-face{font-family:Plex;src:url(IBMPlexSansArabic-Regular.ttf);font-weight:400 599}'+
'@font-face{font-family:Plex;src:url(IBMPlexSansArabic-Bold.ttf);font-weight:600 900}');
await build({entryPoints:[path('CalendarOnly.jsx')],outfile:out+'tasky.js',platform:'browser',target:'chrome110',bundle:true,minify:true,loader:{'.txt':'text','.md':'text'},jsx:'automatic',legalComments:'inline',define:{TASKY_CALENDAR_ONLY:'true',TASKY_NO_BUNDLED_ADHAN:String(publicReview),TASKY_PUBLIC_PROFILE:String(publicReview),'process.env.NODE_ENV':'"production"'}});
await writeFile(out+'index.html','<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>Tasky</title><link rel="stylesheet" href="tasky.css"><body><div id="root"></div><script src="tasky.js"></script></body></html>');
