const own=(obj,key)=>Object.hasOwn(obj||{},key);
export const categoryRule=(data,a)=>{const rule=own(data.categoryRules,a)?data.categoryRules[a]:undefined;return rule&&Array.isArray(rule.days)&&Number.isInteger(rule.minutes)?rule:undefined;};
export const categoryName=(data,a)=>categoryRule(data,a)?.name||a;
export const categoryVisible=(data,a)=>!categoryRule(data,a)?.archived;
const dayNumber=day=>new Date(day+'T12:00Z').getUTCDay();
export const categoryEligible=(data,a,day,fixed=false)=>{
 const rule=categoryRule(data,a);
 return !rule||(!rule.archived&&day>=rule.from&&rule.days.includes(dayNumber(day))&&(fixed||rule.mode!=='fixed'));
};
export const categoryWeek=r=>r?.archived||!Array.isArray(r?.days)||!Number.isInteger(r?.minutes)?0:r.minutes*r.days.length;
export function savedCategory(data,key,raw,today,categories){
 const name=String(raw.name??'').trim().replace(/\s+/g,' ');
 if(!name||name.length>32||['دين','حر','عائلتي','أسرتي','__proto__','prototype','constructor','new'].includes(name))throw Error('اختر اسمًا صالحًا للفئة.');
 const normalized=s=>s.normalize('NFKC').toLowerCase().replace(/[ـً-ٟ]/gu,'').replace(/[أإآ]/g,'ا');
 if(categories.some(a=>a!==key&&(normalized(a)===normalized(name)||normalized(categoryName(data,a))===normalized(name))))throw Error('اسم الفئة مستخدم.');
 const id=key||name,days=[...new Set(raw.days)].sort((a,b)=>a-b),minutes=+raw.minutes;
 if(!Number.isInteger(minutes)||minutes<15||minutes>840||!days.length||!days.every(n=>Number.isInteger(n)&&n>=0&&n<=6))throw Error('اختر مدة من ١٥ دقيقة إلى ١٤ ساعة ويومًا واحدًا على الأقل.');
 const mode=raw.mode==='fixed'?'fixed':'flexible',start=+raw.start;
 if(mode==='fixed'&&(!Number.isInteger(start)||start<0||start+minutes>1440))throw Error('اختر بداية ونهاية في نفس اليوم.');
 const prior=categoryRule(data,id);
 const rule={name,minutes,days,mode,from:prior?.from||today,...(mode==='fixed'?{start}:{}),archived:!!raw.archived};
 const rules={...data.categoryRules,[id]:rule};
 const weekTargets={...data.weekTargets,[id]:categoryWeek(rule)},dailyCaps={...data.dailyCaps},monthCaps={...data.monthCaps};
 if(rule.archived)delete dailyCaps[id]; else dailyCaps[id]=minutes;
 if(rule.archived)delete monthCaps[id];
 let windows=(data.windows||[]).filter(w=>w.categoryRule!==id);
 if(rule.mode==='fixed'&&!rule.archived){
  const window={id:'category-window:'+id,title:name,categoryRule:id,window:true,areas:[id],earliest:rule.from,
   repeat:{days,from:rule.from},anchor:{start:{id:'clock',minute:start},end:{id:'clock',minute:start+minutes}}};
  const clash=windows.some(w=>w.categoryRule&&!categoryRule(data,w.categoryRule)?.archived&&w.repeat?.days?.some(x=>days.includes(x))&&
   start<w.anchor?.end?.minute&&w.anchor?.start?.minute<start+minutes);
  if(clash)throw Error('تتداخل الفترة مع فئة ثابتة أخرى في أحد الأيام.');
  windows=[...windows,window];
 }
 return {categoryRules:rules,weekTargets,dailyCaps,monthCaps,windows,hiddenCategories:(data.hiddenCategories||[]).filter(a=>a!==id),customAreas:categories.includes(id)?(data.customAreas||[]):[...new Set([...(data.customAreas||[]),id])]};
}

const routeId=a=>['عائلتي','أسرتي'].includes(a)?'علاقات':a;
export function categoryReferences(data,id){
 return {
  tasks:(data.tasks||[]).filter(t=>t.area===id).length,
  goals:(data.goals||[]).filter(g=>routeId(g.route)===id).length,
  windows:(data.windows||[]).filter(w=>w.categoryRule!==id&&w.areas?.includes(id)).length,
  history:Object.values(data.focusDays||{}).filter(d=>Object.hasOwn(d||{},id)).length,
  settings:Number(Object.hasOwn(data.areaBlocks||{},id)),
  archives:data.archivedCategoryReferences?.[id]||0,
  active:Number(!!data.activeSession?.timers?.some(t=>t.focusArea===id))
 };
}
export function deletedCategory(data,id){
 if(id==='أخرى')throw Error('«أخرى» مساحة مرنة غير قابلة للحذف.');
 if(Object.values(categoryReferences(data,id)).some(Boolean))throw Error('انقل المهام والمواعيد المرتبطة أو أرشف الفئة لحماية سجلها.');
 const without=values=>Object.fromEntries(Object.entries(values||{}).filter(([key])=>key!==id));
 const weekTargets=without(data.weekTargets);
 if(['عمل','علم','علاقات'].includes(id))weekTargets[id]=0;
 return {categoryRules:without(data.categoryRules), dailyCaps:without(data.dailyCaps), monthCaps:without(data.monthCaps),weekTargets,
  windows:(data.windows||[]).filter(w=>w.categoryRule!==id),customAreas:(data.customAreas||[]).filter(a=>a!==id),
  hiddenCategories:[...new Set([...(data.hiddenCategories||[]),id])]};
}
