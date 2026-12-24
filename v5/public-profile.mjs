export function cleanProfile(base,today){
 return {...base,onboarded:true,demo:false,calendarOnly:true,firstRun:true,cleanCategories:true,
  goals:[],tasks:[],entries:[],people:[],contacts:[],banks:[],records:{},focusDays:{},windows:[],
  customAreas:[],categoryRules:{},hiddenCategories:[],weekTargets:{'عمل':0,'علم':0,'علاقات':0},
  dailyCaps:{},monthCaps:{},workReductions:[],reminders:false,adhan:false,meals:2,selectedGoal:'',readAnchor:today};
}
export function publicCatalog(data,builtins){
 const routes={'عائلتي':'علاقات','أسرتي':'علاقات'};
 const used=[...(data.tasks||[]).map(t=>t.area),...(data.goals||[]).map(g=>routes[g.route]||g.route),
  ...(data.windows||[]).flatMap(w=>w.areas||[]),...Object.keys(data.categoryRules||{})];
 const offered=data.cleanCategories?['أخرى',...used.filter(a=>!['دين','حر'].includes(a))]:[...builtins,...Object.keys(data.categoryRules||{})];
 return [...new Set([...offered,...(data.customAreas||[])])].filter(a=>a&&!(data.hiddenCategories||[]).includes(a));
}
