import test from 'node:test';
import assert from 'node:assert/strict';
import entries from './day-guide.json' with { type:'json' };
import {readFileSync} from 'node:fs';
const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
test('guide entries have source pages and all prayer and qiyam passages are reachable',()=>{
 assert.equal(entries.length,256);
 assert.equal(new Set(entries.map(e=>e.id)).size,entries.length);
 assert.equal(new Set(entries.map(e=>e.p)).size,19);
 assert.ok(entries.every(e=>e.label.trim()&&e.body.trim()&&!/[�]/.test(e.body)));
 for(let n=0;n<16;n++)assert.ok(entries.some(e=>e.slot===n));
 const night=entries.filter(e=>e.slot===15);
 assert.equal(night.length,2);
 assert.ok(night.every(r=>r.body.includes('لا إله إلا أنت')&&r.p===15));
 assert.equal(entries.filter(e=>e.verse).length,18);
});
test('all quoted Quran fragments are substrings of the bundled Uthmani source',()=>{
 const lines=read('tanzil-uthmani.txt').split(/\r?\n/);
 for(const e of entries.filter(e=>e.verse)){
 const refs=e.verse.split(' – ');
 const quotes=e.body.match(/﴿(.+)﴾/)[1].split(' ۝ ');
 assert.equal(refs.length,quotes.length);
 refs.forEach((ref,i)=>assert.ok(lines.find(l=>l.startsWith(ref.replace(':','|')+'|'))?.includes(quotes[i]),ref));
 }
});
test('reader and APK build do not use page screenshots',()=>{
 for(const file of ['DayGuide.jsx','Devotions.jsx','android-build.mjs'])assert.doesNotMatch(read(file),/day-guide\/|<img|guide-scroll/);
});
