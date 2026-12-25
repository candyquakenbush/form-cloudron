// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import {diaryTool} from './app.mjs';
const date="2025-03-30",mon="2025-03-31",tue="2025-04-01";
let data={days:{},targets:[2000,1800,100],h:[],wu:[],wods:{[date]:{text:"Team row"}}},tag="A";
const store={read:async()=>structuredClone({data,tag}),write:async(next,v)=>{
  assert.equal(v,tag);data=next;tag+="a";return {tag};
}};
const read=(name="weekly_plan",d=date)=>diaryTool(store,name,{date:d},tue);
const change=args=>diaryTool(store,"change_plan",{revision:tag,date,action:"save",agreed:true,...args},tue);
const entries=[{id:"n",date,kind:"neon",title:"Team",priority:"Prioritise",scaling:"Easy"},
  {id:"s",date:mon,kind:"solo",title:"Strength"},{id:"a",date:mon,kind:"accessory",title:"Pulls"}];
for(const args of [{agreed:false,entries},{entries:[{...entries[0],date:"2025-04-06"}]},
  {entries:[{...entries[0],actual:true}]},{entries:[{id:"missing"}]},{revision:"old",entries}])
  await assert.rejects(change(args));
await change({entries,summary:"Strength first"});
await change({entries});
assert.equal((await read()).plan.entries.length,3);
assert.deepEqual((await read("fitness_dashboard")).recent,[]);
assert.equal((await read("coach_brief")).trainingWeek.sessions.length,0);
data.wods[date].text="Squats";
await change({entries:[{id:"s",date:tue},{id:"n",scaling:"Reduce volume"}]});
let plan=(await read("weekly_plan",mon)).plan;
assert.equal(plan.entries[0].programmeChanged,true);
assert.equal(plan.entries[0].priority,"Prioritise");
assert.equal(plan.entries[1].date,mon);
assert.equal(plan.entries[2].date,tue);
await change({entries:[{id:"n",reviewed:true}],remove:["a"]});
assert.equal((await read()).plan.entries[0].programmeChanged,false);
await change({action:"archive"});
assert.equal((await read("fitness_dashboard")).plan,null);
await change({action:"restore"});
await change({date:"2025-04-06",entries:[{id:"r",date:"2025-04-06",kind:"rest",title:"Rest"}]});
assert.equal((await read()).plan.entries.length,2);
assert.equal((await read("weekly_plan","2025-04-06")).plan.entries.length,1);
assert.deepEqual(data.days,{});
console.log("Dated plan lifecycle passed");

import {completed,describe,weightTrend} from "./diary-view.mjs";
const note="Attended class. Scaled. Exact changes and loads unknown. No score reported.";
const log={classLogged:true,note,neon:[["CrossFit",[["WOD","4 + 13 - 12kg"]]]]};
const merged=completed(log,[],"Conditioning",{text:"In teams of 3\n400m run"});
assert.equal(merged.completed.length,1);
assert.match(merged.completed[0].results.join(" "),/4 rounds \+ 13 reps\nReported load · 12 kg/);
assert.doesNotMatch(merged.training_note,/unknown|no score/i);
assert.equal(log.note,note);
assert(completed({...log,note:"Scored 3 + 12"},[]).issues);
const correction={import_ref:"neon:CrossFit",attendance:"confirmed",rounds:6,additional_reps:2};
const corrected=completed({...log,sessions:[correction]},[]);
assert.match(corrected.completed[0].results.join(" "),/6 rounds \+ 2 reps/);
assert.doesNotMatch(corrected.completed[0].results.join(" "),/4 rounds/);
assert.equal(completed({sessions:[{attendance:"unknown"}]},[]).completed.length,0);
assert.deepEqual(completed({performed:{text:"Squats"}},[]).completed,[]);
assert.equal(describe({text:"9 Rounds\n10 cal row\nwall balls\nthrusters"}),"Row, wall balls & thrusters");
const shift=(k,n)=>new Date(Date.parse(k)+n*86400000).toISOString().slice(0,10);
const trend=weights=>weightTrend({weights},date,shift,true);
assert.equal(trend({}).latest,null);
assert(trend({"2024-01-01":70}).stale);
assert.equal(trend({[date]:65}).current.meanKg,null);
const sample={[date]:70,[shift(date,-1)]:72,[shift(date,-9)]:75};
assert.equal(trend(sample).current.meanKg,73);
assert.equal(trend(sample).changeKg,null);
for(const n of [15,30,38,45])sample[shift(date,-n)]=70;
assert.equal(trend(sample).changeKg,2);
const days=Array.from({length:7},(_,i)=>shift(date,i));
const fixture={days:{},h:days.map(date=>({date,title:"Upper",ex:[]})),targets:data.targets,
  wods:Object.fromEntries(days.map(date=>[date,{text:"Back squats and AMRAP"}]))};
fixture.h.push({...fixture.h[2]},{date:tue,title:"Lower",ex:[]});
const dashboard=now=>diaryTool({read:async()=>({data:fixture})},"fitness_dashboard",{date},now);
const all=await dashboard(days[6]);
assert.equal(all.recent.flatMap(x=>x.completed).length,8);
assert.equal((await dashboard(shift(date,-1))).recent.length,0);
fixture.h=[];
const future=await dashboard(shift(date,-1));
assert.equal(future.classes.filter(c=>c.advice.priority==="Prioritise").length,1);
assert.equal(future.recent.length,0);
for(const phrase of ["scaled down to 15 kg","reduced to 15 kg","used 15 kg instead","15 kg used instead","actual 15 kg"]){
 fixture.days[date]={status:"Done",note:"AMRAP 10: dumbbell snatches 22.5 kg "+phrase};
 const v=(await dashboard(date)).trainingWeek;
 assert.equal(v.rolling.heavyDays,0,phrase);
 assert.match(v.development[1].detail,/Lighter.*15/,phrase);
}
for(const text of ["DB snatches 15 kg instead of 22.5 kg","DB snatches not 22.5 kg","DB snatches 22.5 kg or kettlebell swings"]){
 fixture.days[date].note="AMRAP 10: "+text;
 assert.equal((await dashboard(date)).trainingWeek.rolling.heavyDays,0);
}
fixture.days[date].note="Three linked bar muscle-ups";
assert.equal((await dashboard(date)).trainingWeek.gymnastics[0].best,3);
console.log("Confirmed activity, reconciliation, provisional priorities, fallback loads and weight windows passed");

assert.deepEqual(completed({status:"Done",note:"AMRAP: DB cleans 25 kg scaled down to 12 kg"},[]).reported_loads,
  [{referenced_kg:25,actual_kg:12}]);
assert.equal(completed({status:"Done",actual:"Supplement",note:"RPE 7"},[{title:"Upper",ex:[]}]).completed.length,1);
assert.equal(completed({...log,note:"Actually 10 kg"},[]).completed[0].results.join(" ").includes("12 kg"),false);

const retrospective=await dashboard(days[6]);
assert(retrospective.classes.every(x=>x.advice));
assert.equal(retrospective.classes[0].advice.source,"Retrospective fit");
