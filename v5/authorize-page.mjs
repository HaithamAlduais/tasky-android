// Match the 16 random bytes issued by sync('dot'). Never accept a device
// bearer or the 24-byte workspace activation credential as a grant.
export function readGrant(raw){
 if(typeof raw!=='string')return null;
 const value=raw.normalize('NFC').replace(/[\s\u061c\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/gu,'');
 if(/^[A-Za-z0-9_-]{22}$/.test(value))return 'main.'+value;
 return /^(?:main|qa)\.[A-Za-z0-9_-]{22}$/.test(value)?value:null;
}

export function showConsent(res,client,nonce,issue='',scopes=[]){
 const planning=scopes.length>0;
 const messages={
  format:'لم يصل رمز ربط كامل. اختر «ربط Dot» في تاسكي واضغط «نسخ الرمز». لا تستخدم رمز التفعيل أو رمز جهاز آخر.',
  expired:'الرمز غير مطابق أو انتهت صلاحيته. استخدم أحدث رمز من «ربط Dot» خلال عشر دقائق ولمرة واحدة.',
  conflict:'تغيّرت بيانات المزامنة أثناء الربط. أعد المحاولة من هذه الصفحة.',
  retry:'تعذّر الاتصال بالمزامنة مؤقتًا. أعد المحاولة من هذه الصفحة.'
 };
 res.setHeader('Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'; base-uri 'none'; style-src 'unsafe-inline'; connect-src 'self'; script-src 'nonce-"+nonce+"'");
 res.setHeader('Referrer-Policy','strict-origin');
 res.setHeader('Content-Type','text/html; charset=utf-8');
 return res.status(issue?400:200).end(`<!doctype html><html lang="ar" dir="rtl">
 <meta charset="utf-8"><meta name="referrer" content="strict-origin"><meta name="viewport" content="width=device-width,initial-scale=1">
 <title>Tasky · ${client}</title>
 <style>
 body{font:16px/1.75 system-ui;margin:8vh auto;max-width:410px;padding:22px;color:#232038}
 h1{font-size:1.42rem;margin-block:18px 8px}p{margin:6px 0 18px}
 input,button{display:block;box-sizing:border-box;width:100%;padding:12px;font:inherit;border-radius:14px;border:1px solid #cbcbd7;margin:10px 0}
 button{background:#5146ca;color:white;cursor:pointer;font-weight:600;border:0}button:disabled{opacity:.5}
 [hidden]{display:none}small{display:block;color:#635f74}details{margin-top:18px}summary{cursor:pointer;color:#5146ca}label{font-weight:600}
 [role=alert]:not(:empty){padding:12px;background:#fff2e6;color:#923b09;border-radius:12px;margin:14px 0}
 </style>
 <strong dir="ltr">Tasky</strong>
 <h1>ربط تاسكي بـ <bdi>${client}</bdi></h1>
 <p>يمكن للمساعد قراءة جدولك وأسماء المهام والأهداف واقتراح تغييرات تنتظر موافقتك في تاسكي. لا يقرأ سجلات المال أو الذاكرة الخاصة.</p>
 ${planning?'<p>يشمل الربط ملاحظات المهام والأهداف والمراحل والجدول وإعدادات السعة. قد تستخدم منتجات أخرى مرتبطة بحساب ChatGPT نفس الاتصال.</p>':'<p>لا يشمل هذا الإذن قراءة الملاحظات.</p>'}
 <div role="alert" id="problem">${messages[issue]||''}</div>
 <button id="direct" type="button" hidden>السماح من هذا الجهاز المرتبط</button>
 <details id="manual" open><summary>استخدام رمز من جهاز آخر</summary>
 <form method="post" autocomplete="off">
 ${planning?'<label><input type="checkbox" required name="planningConsent" value="'+scopes.join(' ')+'">أوافق على قراءة الملاحظات'+(scopes.includes('planning.preview')?' ومعاينة الخطط':'')+(scopes.includes('planning.apply')?' وتنفيذ التعديلات التي أعتمدها في تاسكي':'')+(scopes.includes('planning.remove')?' بما فيها الحذف والأرشفة بعد تأكيد كل عنصر':'')+'</label>':''}
 <label>رمز «ربط Dot»<input required name="grant" dir="ltr" autocomplete="off" autocapitalize="none" spellcheck="false" type="password"></label>
 <small>من تاسكي ← الإعدادات ← المزامنة وDot ← ربط Dot. انسخ الرمز كاملًا مع البادئة والنقطة.</small>
 <button type="submit">${planning?'السماح بالصلاحيات المحددة':'السماح بالقراءة والاقتراح'}</button>
 </form></details>
 <script nonce="${nonce}">
 const direct=document.getElementById('direct'),manual=document.getElementById('manual'),form=document.forms[0],problem=document.getElementById('problem');
 try{
  const device=JSON.parse(localStorage.getItem('tasky8-device')||'null');
  if(device?.token){
   direct.hidden=false;
   if(!problem.textContent&&!form.elements.planningConsent)manual.open=false;
   direct.onclick=async()=>{
    if(form.elements.planningConsent&&!form.elements.planningConsent.reportValidity())return;
    direct.disabled=true;
    try{
     const response=await fetch('/api/tasky',{method:'POST',credentials:'omit',headers:{Authorization:'Bearer '+device.token,'Content-Type':'application/json'},body:JSON.stringify({op:'dot'})});
     if(!response.ok)throw Error();
     const {code}=await response.json();
     if(!code)throw Error();
     form.elements.grant.value=code;
     form.requestSubmit();
    }catch{
     manual.open=true;direct.disabled=false;
     problem.textContent='تعذر الربط من هذا المتصفح. استخدم رمزًا من جهاز مرتبط.';
    }
   };
  }
 }catch{}
 </script></html>`);
}
