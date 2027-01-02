// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import {diaryTool} from "./app.mjs";
const date="2025-03-30";
let data,tag;
function reset(d={},extra={}){
  data={days:{[date]:d},h:[],wu:[],targets:[2100,1900,110],...extra};
  tag="0";
}
const store={read:async()=>({data:structuredClone(data),tag}),write:async(next,prior)=>{
  assert.equal(prior,tag);data=next;tag+="1";return {tag};
}};
const call=(name,args={})=>diaryTool(store,name,{date,...args},date);
const save=(session,extra={})=>call("change_workout",{revision:tag,action:"add",session,...extra});
const week=async()=> (await call("fitness_dashboard")).trainingWeek;
async function note(text,extra={}){
  reset({status:"Done",note:text,...extra});
  return week();
}
for(const [text,status] of [
  ["AMRAP 10, dumbbell snatches 22.5 kg","In conditioning"],
  ["Dumbbell snatches 15 kg (Rx 22.5 kg)","Lighter"],
  ["22.5 kg dumbbell snatches scaled to 15 kg","Lighter"],
  ["15 kg dumbbell snatches, not 22.5 kg","Lighter"],
  ["Incline dumbbell press at 24 kg","No record"]
]){
  const v=await note(text);
  assert.match(v.development[1].detail||v.development[1].status,new RegExp(status==="In conditioning"?"Heavy conditioning":status));
  if(status==="Lighter")assert.doesNotMatch(v.development[1].detail,/Heavy/);
}
const cls={classLogged:true,performed:{text:"AMRAP 10 dumbbell snatches 22.5 kg"}};
const drop=await note("Started at 22.5 kg and dropped to 15 kg",cls);
assert.match(drop.development[1].detail,/Heavy.*22.5.*15/);
assert.equal(drop.sessions[0][2],"Scaled");
for(const suffix of [", scaled",""]){
  const v=await note("Today's WOD"+suffix,cls);
  assert.equal(v.sessions[0][2],suffix?"Scaled":null);
  assert.equal(v.rolling.heavyDays,0);
}
for(const [text,successes,best,failed] of [
  ["I did 6 bar muscle-up singles",6,1],
  ["I linked 3 bar muscle-ups",3,3],
  ["6 failed BMU attempts",0,undefined,6],
  ["4 singles and 2 failed attempts",4,1,2],
  ["3 sets of 2 unbroken BMUs",6,2],
  ["Practised bar muscle-up technique",undefined,undefined]
]){
  const v=await note(text,{performed:{text:"BMU practice"}});
  const g=v.gymnastics[0];
  assert.deepEqual([g.successes,g.best,g.failed],[successes,best,failed],text);
}
const sub=await note("Substituted chest-to-bar for BMUs");
assert.equal(sub.gymnastics.length,0);
assert.match(sub.coverage[3].detail,/chest-to-bar/i);
for(const name of ["Karen","Fran","Grace","Isabel","Helen","Diane","Elizabeth","Cindy","Murph","Jackie"]){
  reset({neon:[["Class",[[name,"8:17 - 5kg"]]]]});
  const v=await week();
  assert.equal(v.rolling.mixedDays,1,name);
  if(["Karen","Fran","Helen","Cindy","Murph","Jackie"].includes(name)){
    assert.equal(v.rolling.areas[2].likelyDays,1,name);
    assert.equal(v.rolling.areas[2].days,0);
  }
  assert.equal((await call("weekly_sets")).groups.some(g=>g.done),false);
}
reset();
const original="AMRAP 10 DB snatch 25 kg; 6 BMU singles; bench press 7 x 3";
const session={type:"WOD",attendance:"confirmed",neon_date:date,standard:"scaled",conditioning:"mixed",
  rounds:4,additional_reps:2,elapsed_seconds:600,active_seconds:480,rest_seconds:[60,60],rpe:8,source:"athlete",confidence:"confirmed",
  movements:[{name:"DB snatch",actual_kg:[15],prescribed_kg:25},{name:"BMU",successful_reps:4,failed_attempts:2,largest_unbroken:1},
  {name:"Bench press",sets:3,reps:5}]};
const first=await save(session,{note:original});
assert.equal(first.sets.groups[2].done,3);
assert.equal((await week()).rolling.heavyDays,0);
assert.equal((await week()).gymnastics[0].successes,4);
assert.equal((await week()).gymnastics[0].failed,2);
await assert.rejects(save(session),{status:409});
await assert.rejects(save(session,{action:"replace",session_id:first.session_id,revision:"0"}),{status:409});
await assert.rejects(save({...session,rpe:13}),{status:400});
session.movements[0].actual_kg=[25,15];
const corrected=await save(session,{action:"replace",session_id:first.session_id,note:"Corrected"});
assert.equal((await week()).rolling.heavyDays,1);
assert.equal(corrected.training[0].sessions[0].original_note,original);
const second=await save({attendance:"confirmed",movements:[{name:"Bench press",sets:2}]},{distinct_session:true});
assert.equal(second.sets.groups[2].done,5);
assert.equal((await week()).sessions[0][1].length,2);
assert.equal((await call("coach_brief")).recent[0].sessions.length,2);
await save(undefined,{action:"bin",session_id:second.session_id});
assert.equal(data.bin[0].value.id,second.session_id);
assert.equal((await call("training_history")).training[0].sessions.length,1);
for(const ref of ["hevy:a","neon:Class","wurq","diary"]){
  reset(ref==="diary"?{status:"Done",note:"Bench press 4 x 6"}:ref==="neon:Class"?{neon:[["Class",[["Bench press","4 x 6"]]]]}:{},
    ref==="hevy:a"?{h:[{id:"a",date,title:"Gym",ex:[["Bench press",Array(4).fill([20,6])]]}]}:
    ref==="wurq"?{wu:[{date,text:"Bench press 4 x 6"}]}:{});
  const x={attendance:"confirmed",import_ref:ref,movements:[{name:"Bench press",sets:2,reps:6}]};
  assert.deepEqual((await call("training_history")).training[0].import_refs,[ref]);
  assert.equal((await save(x)).sets.groups[2].done,2,ref);
  assert.equal((await week()).sessions[0][1].length,1,ref);
  await assert.rejects(save(x),{status:409});
}
reset({}, {h:[{id:"a",date,title:"Gym",ex:[["Bench press",Array(4).fill([20,6])]]}]});
assert.equal((await save({import_ref:"hevy:a",movements:[{name:"Bench press",actual_kg:[18]}]})).sets.groups[2].done,4);
assert.equal(data.h[0].ex[0][1][0][0],20);
reset({neon:[["Class",[["Karen","9:10 scaled"]]]]});
await save({import_ref:"neon:Class",standard:"modified",movements:[{name:"Bike",prescribed_name:"wall balls"}]});
assert.equal((await week()).rolling.areas[2].likelyDays,0);
reset();
await save({attendance:"confirmed",standard:"scaled"});
assert.equal((await week()).rolling.heavyDays,0);
reset({classLogged:true,performed:{text:"AMRAP 10"},status:"Done"});
const v=await week();
assert.equal(v.conditioning[1].likelyDays,1);
assert.equal(v.rolling.conditioning[1].likelyDays,1);
assert.equal(v.rolling.mixedDays,0);
assert(v.rolling.targets.every(t=>t.min>0&&t.uncertain===4&&!t.shortfall));
assert.equal(v.rolling.targets.length,5);
console.log("Structured sessions, annotation, scaling, benchmarks, attempts and incomplete periods passed");

// Compact projections are disposable. Correction reads must preserve the source.
reset();
const prose="I finished all the intervals and the last press was close to failure. "+"I recorded the full details here. ".repeat(12);
const typed={type:"Intervals",attendance:"confirmed",rounds:3,additional_reps:0,standard:"scaled",notes:prose,
  movements:[{name:"DB press",sets:3,actual_kg:[14,14,14],successful_reps:24,notes:"3 × 8, 14 kg per hand. Close to failure."},
    {name:"Step up",sets:2,successful_reps:17,actual_kg:[10,12]},
    {name:"Row",successful_reps:21,notes:"At least 21 calories. Final count unknown."},
    {name:"Ring pull-up",prescribed_name:"Bar muscle-up",successful_reps:3,failed_attempts:1}]};
const persisted=await save(typed,{note:prose});
assert.equal(data.days[date].sessions[0].note,prose);
assert(!data.days[date].sessions[0].notes);
const saved=structuredClone(data);
const readable=(await call("fitness_dashboard")).recent[0].completed[0];
const preview=readable.results.join("\n");
assert.match(preview,/Scaled · 3 rounds/);
assert.match(preview,/DB press · 3 × 8 @ 14 kg each · near failure/);
assert.match(preview,/2 sets @ 10 \/ 12 kg · 17 total reps/);
assert.match(preview,/≥21/);
assert.match(preview,/1 failed · instead of Bar muscle-up/);
assert(!preview.includes("full details"));
assert(!readable.details);
for(const r of [await call("coach_brief"),await call("fitness_dashboard",{compact:true})]){
  assert.equal(r.recent[0].completed.length,1);
  assert(!JSON.stringify(r.recent).includes("full details"));
}
assert.equal((await call("training_history")).training[0].sessions[0].note,prose);
assert.deepEqual(data,saved);
reset({neon:[["WOD",[["Front squat","3 x 4 @ 40,40,40kg"],["WOD","6 + 3"]]]]});
const wd=async()=> (await call("fitness_dashboard")).recent[0].completed;
assert.match((await wd())[0].results.join(" "),/3 × 4 @ 40 kg/);
await save({attendance:"confirmed",import_ref:"neon:WOD",rounds:5,additional_reps:1,movements:[{name:"Front squat",actual_kg:[35],sets:3,reps:4}]});
assert.equal((await wd()).length,1);
assert.match((await wd())[0].results.join(" "),/3 × 4 @ 35 kg/);
assert.doesNotMatch((await wd())[0].results.join(" "),/40 kg|6 rounds/);
reset({}, {h:[{date,id:"a",title:"Gym",ex:[["Bench press",[[40,6],[40,6],[45,4],[40,6]]]]}]});
assert.match((await wd())[0].results.join(" "),/2 × 6 @ 40 kg, 4 @ 45 kg, 6 @ 40 kg/);
await save({attendance:"confirmed",import_ref:"hevy:a",movements:[{name:"Bench press",actual_kg:[42],sets:4,reps:6}]});
assert.equal((await wd()).length,1);
assert.deepEqual((await wd())[0].results,["Bench press · 4 × 6 @ 42 kg"]);
console.log("Compact history, corrections, varying loads, lower bounds and full originals passed");
reset();
await save({attendance:"confirmed",type:"Circuit",notes:"12-10-8; completed opening round. Stopped at the cap. Movement order inferred from the card.",
  movements:[{name:"Bike (calories)",reps:28,notes:"28 calories if performed in order."},
    {name:"Step ups",reps:18,notes:"At least 18; reached the last round, exact number unknown."}]});
const cap=(await wd())[0].results.join(" ");
assert.match(cap,/≈28 cal/);
assert.match(cap,/≥18 reps/);
assert.match(cap,/12-10-8/);
assert.match(cap,/Movement order inferred/);
assert.doesNotMatch(cap,/·\s*·/);
assert.doesNotMatch(cap,/At least 18/);
reset({}, {h:[{date,title:"Upper",ex:[["Curl",[[8,11],[8,10],[8,9]]]]}]});
assert.deepEqual((await wd())[0].results,["Curl · 11 / 10 / 9 reps @ 8 kg"]);

// Source and finish-time confidence are independent of class attendance.
reset({sessions:[{id:"example",type:"CrossFit",benchmark:"Sprint",standard:"modified",attendance:"confirmed",
  conditioning:"mixed",elapsed_seconds:900,confidence:"confirmed",source:"User report",
  notes:"Approximate finish 15 minutes. User supplied actual programme: AMRAP 18 bike, jumps. Started too fast.",
  note:"I think I finished at 15 minutes. I pushed the pace too early.",
  movements:[{name:"Bike (calories)",reps:54,confidence:"likely",notes:"Approximate; 2 short."}]}]});
const unedited=structuredClone(data);
const results=(await wd())[0].results.join(" ");
assert.match(results,/Modified · ≈15:00/);
assert.match(results,/≈54 cal/);
assert.doesNotMatch(results,/User supplied|AMRAP|programme|likely/);
assert.equal((await week()).conditioning[1].confirmedDays,1);
for(const name of ["coach_brief","training_history"]){
  const view=await call(name);
  const x=(view.recent||view.training)[0].sessions[0];
  assert.equal(x.time_estimated,true);
  assert.equal(x.source,"User report");
  assert.match(x.notes,/Started too fast/);
  assert.doesNotMatch(x.notes,/User supplied/i);
  if(name==="training_history")assert.equal(x.note,unedited.days[date].sessions[0].note);
}
assert.deepEqual(data,unedited);
const scheduled=await diaryTool(store,"neon_week",{date},date,{read:async()=>({data:{programme:{[date]:{text:"Sprint"}}}})});
assert.equal(scheduled.classes[0].programme_source,"WodBoard");
reset({}, {wods:{[date]:{text:"Self programmed"}}});
assert.equal((await call("neon_week")).classes[0].programme_source,undefined);
for(const [notes,flag,approx] of [
  ["Approximately 4 reps lost.",undefined,false],["Estimated time cap 15 minutes.",undefined,false],
  ["Last few reps uncertain.",true,true],["Finished in about 15 minutes.",undefined,true],
  ["Estimated finish time later confirmed.",false,false],["Rest about 15 seconds.",undefined,false]
]){
  reset();
  await save({type:"Sprint",attendance:"confirmed",elapsed_seconds:900,notes,...(flag==null?{}:{time_estimated:flag})});
  assert.equal((await wd())[0].results[0],(approx?"≈":"")+"15:00",notes);
}
reset();
await assert.rejects(save({attendance:"confirmed",time_estimated:true}),{status:400});
console.log("Programme source, independent time confidence and preserved original performance passed");

// Class programming belongs to the linked date, never an independent gym log.
const otherDay="2025-03-29";
const paced={type:"CrossFit",text:"THE RELAY\nOn a running clock...\nEMOM 8\n1: 9/7 Cal Bike\n2: 6 Cleans\n3: 8 Dual Dumbbell Lunges\n4: Rest\n\nFrom 11:00 to Finish\n21/15 Cal Bike\n14 Cleans\n16 Dual Dumbbell Lunges\nScore: Time\nTime Cap: 19:00\nPROGRAMMING NOTES\nUnrelated cues.\nKilograms:\nRX: 50/40, 20/10\nInt: 40/30, 10/5"};
const feed={read:async()=>({data:{programme:{[otherDay]:paced,[date]:{type:"CrossFit",text:"DIFFERENT EVENT\nAMRAP 9\nRun"}}}})};
reset({}, {h:[{date,id:"b",title:"Gym",ex:[["Press",[[12,4]]]]}]});
await save({type:"CrossFit",benchmark:"The Relay",neon_date:otherDay,attendance:"confirmed",standard:"modified",elapsed_seconds:1050,time_estimated:true,
  movements:[{name:"Bike (calories)",reps:36,notes:"Estimated across all rounds."},
  {name:"Clean",successful_reps:21,actual_kg:[40],notes:"6/5 in EMOM and 10 in final section; first one round inferred from exceptions."},
  {name:"Dual dumbbell lunge",successful_reps:16,actual_kg:[10],notes:"10 kg per hand; first two rounds inferred."},
  {name:"Single dumbbell lunge",prescribed_name:"Dual dumbbell lunge",successful_reps:16,actual_kg:[10]}]},
  {distinct_session:true,note:"In round 3 I switched to one dumbbell."});
const beforeWod=structuredClone(data);
for(const name of ["training_history","fitness_dashboard","coach_brief"]){
  const view=await diaryTool(store,name,{date,days:1},date,feed);
  const [gym,result]=(view.training||view.recent)[0].completed;
  assert.equal(gym.wod,undefined);
  assert.deepEqual(result.wod.map(b=>b.label),["EMOM 8 · 2 rounds","Rest · 8:00–11:00","11:00 · For time"]);
  assert.equal(result.wod[0].lines[3],"Min 4 · Rest");
  assert.match(JSON.stringify(result.wod),/Time Cap: 19:00.*Rx: 50\/40, 20\/10 kg/);
  assert.doesNotMatch(JSON.stringify(result.wod),/Unrelated|DIFFERENT/);
  const actual=result.results.join("\n");
  assert.match(actual,/Modified · ≈17:30/);
  assert.match(actual,/≈36 cal/);
  assert.match(actual,/40 kg · EMOM ≈6 \/ 5 · Finish 10/);
  assert.match(actual,/≈16 reps @ 10 kg each · EMOM total/);
  assert.match(actual,/16 reps @ 10 kg · Finish, one DB instead of two/);
  assert.doesNotMatch(actual,/19:00|50\/40/);
}
assert.deepEqual(data,beforeWod);
data.days[date].sessions[0].neon_date=date;
data.days[date].sessions[0].movements[1].successful_reps=19;
const conflict=(await diaryTool(store,"training_history",{date},date,feed)).training[0].completed[1];
assert.deepEqual(conflict.wod,[]);
assert.doesNotMatch(conflict.results.join(" "),/Finish 10/);
reset({neon:[["CrossFit",[["WOD","4 + 2"]]]]}, {wods:{[date]:{text:"Strength\nPress 3 × 5\nWOD\nAMRAP 9\n6 burpees\nScore: rounds\nRest 2 min\nAMRAP 3\nBike\nProgramming notes\nTargets: 6"}}});
const boardWod=(await wd())[0];
assert.match(JSON.stringify(boardWod.wod),/Press.*AMRAP 9.*burpees.*Rest 2 min.*AMRAP 3.*Bike/);
assert.deepEqual(boardWod.results,["Score · 4 rounds + 2 reps"]);
console.log("Prescribed WOD phases, dated links, substitutions and estimated splits passed");
