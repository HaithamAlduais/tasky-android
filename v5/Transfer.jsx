import {useState,useRef,useEffect} from 'react';
import {FileDown,Clipboard,Check,ArrowLeft,FileText,ShieldCheck,Plus} from 'lucide-react';
import {Strip} from './Strip.jsx';
import {compactHandoff,handoff,previewPlan} from './exchange.mjs';
import {localDay,num} from './model.mjs';
import {native} from './native.mjs';
import guide from '../TASKY_AGENT.md';
import skill from '../TASKY_SKILL.md';
import {exchangePacket} from './assistant-sync.mjs';
import {Memory} from './Coordination.jsx';

const labels=[['notes','ملاحظات الأهداف والمراحل والمهام'],['worship','الورد والأذكار والأخطاء'],['health','النوم والتمرين والتغذية والكتب'],['people','الأشخاص وتفضيلات التواصل'],['money','الأرصدة والحركات المالية']];
export function Transfer({data,mode,money,commit,save,batch}){
 const [tab,select]=useState(mode),[text,write]=useState(batch||''),[opts,toggle]=useState({}),[draft,preview]=useState(null);
 const [error,fail]=useState(''),[busy,wait]=useState(false),[status,say]=useState('');
 const [kind,choose]=useState(money?'legacy':'state'),[full,setFull]=useState(false);
 const [pending,acknowledge]=useState(null);
 function reset(){acknowledge(null);look('');say('');fail('')}
 const [inspect,look]=useState('');
 const lock=useRef(false);
 const [approved,approve]=useState(false);
 const change=t=>{write(t);preview(null);fail('');say('')};
 function run(){
  try{
   say('');approve(false);
   const now=new Date(),proposal=previewPlan(data,text,now);
   preview({...proposal,changed:proposal.changed||!!batch,source:data,minute:Math.floor(+now/60000)});fail('');
  }catch(e){fail(e.message);preview(null)}
 }
 useEffect(()=>{if(batch)run()},[]);
 function accept(){
  if(!draft||lock.current||draft.changed&&!approved)return;
  if(data!==draft.source||Math.floor(Date.now()/60000)!==draft.minute){
   run();say('تغيّر الوقت أو الجدول. راجع المعاينة المحدّثة قبل الاعتماد.');return;
  }
  lock.current=true;
  try{
   const next={...data,...draft.fields};
   commit(next);
  }catch{lock.current=false;fail('تعذّر حفظ الخطة على الجهاز. لم تُعتمد الإضافة.')}
 }
 async function output(method){
  wait(true);fail('');say('');
  try{
   const now=new Date();
   const packet=['state','delta'].includes(kind)?exchangePacket(data,opts,now,kind==='delta'):null;
   const raw=packet?.text??(kind==='skill'?skill:full?handoff(data,opts,guide,now):compactHandoff(data,opts,now));
   const filename='Tasky-'+({skill:'Skill-',state:'State-',delta:'Delta-',legacy:full?'':'Compact-'})[kind]+localDay({location:data.city},now)+(method==='pdf'?'.pdf':'.txt');
   if(method==='preview'){look(raw);return}
   acknowledge(null);
   if(method==='copy'){
    if(native){if(!native.copyTaskyText(raw))throw Error()}
    else await navigator.clipboard.writeText(raw);
    acknowledge(packet?.point);say('تم النسخ. ألصق المحتوى في محادثتك.');return;
   }
   if(native){
    if(!native.exportTaskyAgenda(filename,raw,method==='pdf'))throw Error();
    acknowledge(packet?.point);say('اختر مكان الحفظ ثم أرفق الملف في محادثتك.');
   }else if(method==='pdf'){
    const w=window.open('','_blank');if(!w)throw Error();
    w.document.title=filename;
    const pre=w.document.createElement('pre');pre.textContent=raw;pre.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;font:12px/1.55 sans-serif;direction:ltr';w.document.body.append(pre);w.print();
   }else{
    const href=URL.createObjectURL(new Blob([raw],{type:'text/plain;charset=utf-8'}));
    const a=document.createElement('a');a.href=href;a.download=filename;a.click();acknowledge(packet?.point);setTimeout(()=>URL.revokeObjectURL(href),2000);
   }
  }catch(e){fail(e.message?.includes('أرسل الحالة')?e.message:'تعذّر إتمام التصدير. جرّب الملف النصي أو قلّل الأقسام الاختيارية.')}
  finally{wait(false)}
 }
 const counts=[['هدف',data.goals.length],['مرحلة',data.goals.reduce((s,g)=>s+(g.milestones||[]).length,0)],['مهمة',data.tasks.length],['فترة',data.windows?.length||0]];
 return <div className="stack exchange72">
 <Strip label="تبادل الخطة" value={tab} options={[[ 'out','تصدير الأجندة'],['in','لصق خطة']]} change={v=>{select(v);fail('');say('');look('')}}/>
 {tab==='out'?<>
 <Strip label="مشاركة المساعد" value={kind} change={v=>{reset();choose(v)}} options={[[ 'skill','المهارة'],['state','الحالة'],['delta','التغييرات'],['legacy','التصدير السابق']]}/>
 {kind==='legacy'?<>
 <Strip label="حجم التصدير" value={full} change={v=>{setFull(v);look('');say('');fail('')}} options={[[false,'تصدير مختصر للمساعد'],[true,'تصدير كامل']]}/>
 <div className="export72"><p>{full?'للتشخيص · الدليل المفصّل وحجوزات ٤٢ يومًا':'كل المهام مع تقويم ٧ أيام والمواعيد الثابتة والعجز حتى نهاية التخطيط'}</p>
 <div>{counts.map(([name,v])=><span key={name}><strong>{num(v)}</strong>{name}</span>)}</div></div>
 <label className="line"><input type="checkbox" checked={!!opts.notes} onChange={e=>{toggle({...opts,notes:e.target.checked});look('');say('')}}/>إرفاق ملاحظات الأهداف والمراحل والمهام</label>
 <details open={!!money}><summary>إضافة بيانات خاصة إلى الملف</summary>
 {labels.slice(1).map(([k,name])=><label className="line" key={k}><input type="checkbox" checked={!!opts[k]} onChange={e=>{toggle({...opts,[k]:e.target.checked});look('');say('')}}/>{name}</label>)}</details>
 </>:<>
 <small>{kind==='skill'?'أرسل المهارة عند بدء محادثة جديدة أو بعد تحديثها. لا تحتوي على بياناتك.':kind==='state'?'أرسل الحالة بعد المهارة. استخدم التغييرات في المرات التالية مع المساعد نفسه.':'تغييرات منذ آخر تأكيد استلام. إذا فقد المساعد الحالة السابقة فأرسل الحالة كاملة.'}</small>
 {kind!=='skill'&&<>
 <Memory data={data} save={next=>{save(next);reset()}}/>
 {['memory','notes'].map(k=><label key={k} className="line"><input type="checkbox" checked={!!opts[k]} onChange={e=>{reset();toggle({...opts,[k]:e.target.checked})}}/>{k==='memory'?'مشاركة الذاكرة':'مشاركة الملاحظات'}</label>)}
 </>}
 </>}
 {kind!=='skill'&&<small>العناوين قد تتضمن أسماء أو تفاصيل شخصية. راجع الملف قبل مشاركته. لا يُرسل شيء تلقائيًا.</small>}
 {data.activeSession&&<small>جلسة جارية. يعرض الملف تقدّمها المؤقت منفصلًا حتى تحفظ النتيجة.</small>}
 <button className="primary" disabled={busy} onClick={()=>output('copy')}><Clipboard/>نسخ الكل</button>
 {pending&&<button className="soft" onClick={()=>{try{save({...data,syncBase:pending});reset();say('حُفظت نقطة المزامنة')}catch{fail('تعذّر حفظ نقطة المزامنة')}}}>أؤكد أن المساعد استلم هذه النسخة</button>}
 <div className="pair"><button className="soft" disabled={busy} onClick={()=>output('text')}><FileText/>ملف نصّي</button>{kind==='legacy'&&<button className="soft" disabled={busy} onClick={()=>output('pdf')}><FileDown/>حفظ ملف PDF</button>}</div>
 <button className="quiet" onClick={()=>inspect?look(''):output('preview')}>{inspect?'إغلاق المعاينة':'معاينة المحتوى'}</button>
 {inspect&&<textarea dir="ltr" aria-label="معاينة المحتوى" rows="9" readOnly value={inspect}/>}
 </>:draft?<>
 <small>الحجوزات المقترحة تشمل السعة الإضافية تلقائيًا. راجع النقص والتعارضات قبل الاعتماد.</small>
 <div className="row"><b>{draft.changed?'معاينة التغييرات':'معاينة الإضافة'} · {num(draft.rows.length)}</b><button className="subtle" onClick={()=>preview(null)}>تعديل النص</button></div>
 {draft.rows.map((r,i)=><div key={i} className={r.deleted?"review72 deleted75":"review72"}><span>{r.kind}</span><div><b>{r.title}</b><small dir="auto">{r.detail}</small></div></div>)}
 {draft.moved.length>0&&<details><summary>حجوزات مرنة ستتغير · {num(draft.moved.length)}</summary>{draft.moved.map((t,i)=><p key={i}>{t}</p>)}</details>}
 {draft.warnings.map((t,i)=><p className="risk" dir="rtl" key={i}>{t}</p>)}
 {draft.notices.map((t,i)=><small key={i} dir="rtl">{t}</small>)}
 {draft.funds&&<div className="nutrition"><b>أثر التعديلات بالريال</b>{[['cash','الرصيد'],['saving','الادخار'],['investing','الاستثمار'],['spending','الصرف المتبقي'],['forecast','المتوقع بعد ٣٠ يومًا']].map(([k,l])=><div key={k} className="row"><small>{l}</small><bdi dir="ltr">{(draft.funds.before[k]/100).toFixed(2)} → {(draft.funds.after[k]/100).toFixed(2)}</bdi></div>)}<small>تسجيل محلي فقط. لا توجد حوالات أو مدفوعات.</small></div>}
 {draft.changed&&<label className="line"><input type="checkbox" checked={approved} onChange={e=>approve(e.target.checked)}/>راجعت التغييرات{draft.destructive?' والحذف':''}{draft.funds?' والمبالغ':''}</label>}
 <button className={draft.destructive?'remove73':'primary'} disabled={draft.changed&&!approved} onClick={accept}>{draft.changed?<><Check/>تطبيق التغييرات</>:<><Plus/>إضافة الكل</>}</button>
 </>:<>
 <b>الصق رد المساعد هنا</b>
 <textarea dir="ltr" aria-label="نص الخطة" autoFocus spellCheck={false} rows={7} value={text} onChange={e=>change(e.target.value)} placeholder={'{"title":"كتابة الفصل الأول","minutes":45}'}/>
 <small><ShieldCheck size={15}/> يقرأ تاسكي بيانات JSON فقط. عاين كل التغييرات قبل الحفظ.</small>
 <button className="primary" disabled={!text.trim()} onClick={run}><Check/>معاينة الخطة</button>
 <button className="quiet" onClick={()=>select('out')}>أحتاج دليل المساعد وحالتي الحالية <ArrowLeft/></button>
 </>}
 {status&&<p role="status">{status}</p>}
 {error&&<p role="alert" className="risk">{error}</p>}
 </div>
}
