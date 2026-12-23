import {dailyReading,names} from './reading.mjs';
import {num,dateLabel} from './model.mjs';

export function DailyReading({data,day,today,compact}){
 const {done,total,completed,counts}=dailyReading(data,day);
 if(compact)return <small className="today-rub" role="status">{day===today?'ورد اليوم':'ورد '+dateLabel(day,true)} · {num(completed)}/٥ · {num(done)} من {num(total)} ربعًا</small>;
 return <div className="daily-reading" role="status" aria-live="polite">
  <div><b>{day===today?'ورد اليوم':'ورد '+dateLabel(day,true)}</b>
   <span>{num(completed)} من ٥ صلوات · {num(done)} من {num(total)} ربعًا</span></div>
  <div aria-hidden="true">{counts.map(({done,total},i)=><i key={names[i]} title={names[i]}><span style={{width:100*done/total+'%'}}/></i>)}</div>
 </div>
}
