import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseQuran,readingPosition,partEdges,prayers,portion,readingWeek,indexOfPage} from './reading.mjs';
import {shiftDate} from '../src/schedule.mjs';
import meta from '../src/quran-metadata.json' with {type:'json'};
const verses=parseQuran(readFileSync(new URL('tanzil-uthmani.txt',import.meta.url),'utf8'));
test('every selected verse displays its own surah and position',()=>{
 let prior=0;
 for(const [i,[s,v]] of verses.entries()){
  const pos=readingPosition(indexOfPage(i),i);
  assert.equal(pos.surah,meta[+s-1].name);assert.equal(pos.ayah,+v);
  assert.equal((pos.hizb-1)*4+pos.quarter,pos.rub);
  assert.ok(pos.rub>=prior&&pos.rub<=prior+1);prior=pos.rub;
 }
 assert.equal(prior,240);
 assert.deepEqual(readingPosition(604,6235),{i:6235,page:604,surah:'الناس',ayah:6,juz:30,hizb:60,quarter:4,rub:240});
});
test('35 page references form a complete week, including partial boundary pages',()=>{
 const data={readAnchor:'2026-12-19',portions:{}};let next=0,partial=0;
 for(let i=0;i<35;i++){
  const d=shiftDate(data.readAnchor,Math.floor(i/5)),p=prayers[i%5];
  const r=portion(d,p,true,data.readAnchor),edges=partEdges(r);
  assert.equal(edges.start.i,next);assert.equal(edges.end.i,r.last);
  next=r.last+1;partial+=Number(edges.partial);
  data.portions[[d,p,r.first,r.last].join(':')]=true;
 }
 assert.equal(next,6236);assert.ok(partial>0);
 assert.equal(readingWeek(data,data.readAnchor).completed.size,240);
});
