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
