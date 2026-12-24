export const cloudOrigin='https://tasky-eight-coral.vercel.app';
export const sharedKeys=('tasks goals contacts city iqama maghrib windows customAreas categoryRules cleanCategories hiddenCategories workReductions weekTargets dailyCaps monthCaps restFloor dailyLimit lightDay lightDays light focusDays planStart trainingAnchor readAnchor weeklyQuran portions reviews quranMistakes readTimes bookmark dhikr dhikrPins planningMemory planImports entries people moneySplit tags records training sleepGoal weight height age sex objective activity meals pageGoal book restDays').split(' ');
export const shared=d=>Object.fromEntries(sharedKeys.filter(k=>d[k]!==undefined).map(k=>[k,d[k]]));
const categoryPreferences=['categoryRules','cleanCategories','hiddenCategories'];
export function mergeCategoryPreferences(prior,next){
 const preserved=Object.fromEntries(categoryPreferences.filter(k=>Object.hasOwn(prior,k)&&!Object.hasOwn(next,k)).map(k=>[k,prior[k]]));
 return {...preserved,...next};
}
export function restoreShared(local,remote){
 const copy={...local};
 for(const key of sharedKeys)delete copy[key];
 return {...copy,...shared(mergeCategoryPreferences(local,remote)),onboarded:true,demo:false,firstRun:false};
}
export const meaningful=d=>['tasks','goals','entries','people','windows','categoryRules','contacts','planningMemory','records','portions','training','focusDays','quranMistakes','dhikr'].some(k=>Object.keys(d[k]||{}).length);
