// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import { diaryTool } from "./app.mjs";
const sun = "2025-03-30",
  mon = "2025-03-31",
  tue = "2025-04-01",
  wed = "2025-04-02",
  thu = "2025-04-03",
  sat = "2025-04-05";
const neon = (...pairs) => ({ neon: [["CrossFit", pairs]] });
const done = (note) => ({ status: "Done", note });
async function check(days, extra = {}, date = sun, now = thu) {
  const db = {
    days,
    h: [],
    wu: [],
    chat: ["excluded"],
    profile: "excluded",
    weights: {},
    targets: [2300, 2100, 140],
    ...extra,
  };
  const orig = structuredClone(db);
  let reads = 0;
  const store = {
    read: async () => {
      reads++;
      return { tag: "x", data: db };
    },
  };
  const view = await diaryTool(store, "fitness_dashboard", { date }, now);
  assert.equal(reads, 1);
  assert.deepEqual(
    view.week,
    await diaryTool(store, "weekly_sets", { date }, now),
  );
  assert.deepEqual(db, orig);
  assert(!JSON.stringify(view.trainingWeek).includes("excluded"));
  assert.equal(
    (await diaryTool(store, "basic_dashboard", { date }, now)).trainingWeek,
    undefined,
  );
  return view.trainingWeek;
}
const no = (rows) => rows.every((x) => x.status === "No record");
let v = await check(
  {
    [sun]: { status: "Class" },
    [mon]: { status: "Rest" },
    [sat]: done("Deadlift 3 x 5"),
  },
  { wods: { [sun]: { text: "AMRAP 15, thrusters, 22.5 kg dumbbells" } } },
);
assert(no(v.coverage) && no(v.development) && no(v.conditioning));
assert.deepEqual(v.load.rest, ["Sun","Mon","Tue","Wed"]);
assert.deepEqual(v.load.inferredRest, ["Sun","Tue","Wed"]);
assert.deepEqual(v.load.unknown, ["Thu"]);
assert.equal(v.load.trained.length, 0);
const cls = {
  status: "Done",
  classLogged: true,
  performed: {
    text: "AMRAP 16\n10 thrusters\n5 bar muscle-ups\nPROGRAMMING NOTES\nRPE 9\nRX: DB 22.5 kg",
  },
};
v = await check({ [mon]: cls });
assert.equal(v.development[1].status, "No record");
assert.equal(v.development[3].status, "Class format");
assert.equal(v.load.demanding.length, 0);
assert.match(v.conditioning[1].status, /1 day/);
const hevy = {
  date: sun,
  title: "Gym",
  id: "one",
  ex: [["Back Squat", Array(5).fill([50, 5])]],
};
v = await check(
  {
    [sun]: neon(["WOD", "9:25"]),
    [mon]: neon(["Front Squat", "4 x 4 @ 65kg"]),
  },
  {
    h: [hevy, hevy],
    wu: [{ date: sun, text: "AMRAP · 12:32 · 5 rounds · rest 3:20" }],
  },
);
assert.deepEqual(v.load.trained, ["Sun", "Mon"]);
assert.equal(v.load.longest, 2);
assert.equal(v.load.clashes.length, 1);
assert.equal(v.load.demanding.length, 2);
assert.match(v.conditioning[1].status, /1 day · ≈13 min/);
assert.equal(v.conditioning[2].status, "No record");
v = await check({
  [sun]: done("30 min easy bike"),
  [mon]: done("All-out sprints 8 x 20 sec RPE 9"),
  [tue]: done(
    "AMRAP 12: 22.5 kg dumbbell snatch, wall balls; 2 linked bar muscle-ups",
  ),
  [wed]: done("Skipped deadlifts. Plan 3 sets front squats tomorrow."),
});
assert.match(v.conditioning[0].status, /30 min/);
assert.match(v.conditioning[2].status, /1 day/);
assert.match(v.development[1].detail, /conditioning/);
assert.match(v.development[3].detail, /linked/);
assert.equal(v.development[4].status, "No record");
assert.equal(v.development[0].status, "No record");
v = await check({
  "2025-03-01": neon(["Back Squat", "4 x 4 @ 60kg"], ["Karen", "8:15 Rx"]),
  "2025-03-05": neon(["Back Squat", "1 x 1 @ 105kg"], ["Karen", "8:05 scaled"]),
  [sun]: neon(
    ["Back Squat", "4 x 4 @ 60,60,65,65kg"],
    ["Karen", "8:10 Rx"],
    ["Snatch", "1 x 1 @ 40kg"],
  ),
});
assert.match(v.development[0].detail, /\+5 kg vs 2025-03-01/);
assert.match(v.development[2].detail, /5 s faster/);
assert.match(v.development[4].detail, /40kg/);
v = await check({
  [sun]: neon(["WOD", "8:10"]),
  [tue]: done("60 min class; EMOM 8"),
});
assert.equal(v.load.longest, 1);
assert.doesNotMatch(v.conditioning[1].status, /60/);
console.log("Training overview tests passed");
v = await check({
  [sun]: done("AMRAP 10, dumbbells at 15 kg then barbell 50 kg"),
});
assert.equal(v.development[1].status, "No record");
v = await check({
  [sun]: done("Practised 3 bar muscle-up singles"),
  [mon]: done("Skipped bar muscle-ups"),
});
assert.equal(v.development[3].status, "Recorded");
assert.doesNotMatch(v.development[3].detail, /Skipped/);
v = await check({ [sun]: neon(["CrossFit", "(Deleted workout)"]) });
assert.equal(v.load.trained.length, 0);
v = await check(
  { [sun]: neon(["WOD", "5 + 3"]), [mon]: { status: "Gym" } },
  { wu: [{ date: sun, text: "AMRAP · 14:38 · rest 01:20" }] },
);
assert.equal(v.load.trained.length, 1);
assert.match(v.conditioning[1].status, /1 day · ≈15 min/);
v = await check(
  {},
  {
    h: [
      {
        ...hevy,
        ex: [
          [
            "Incline Press (Dumbbell)",
            [
              [22.5, 8],
              [22.5, 9],
            ],
          ],
        ],
      },
      {
        ...hevy,
        date: "2025-03-01",
        ex: [
          [
            "Incline Press (Dumbbell)",
            [
              [22.5, 7],
              [22.5, 7],
            ],
          ],
        ],
      },
    ],
  },
);
assert.equal(v.development[1].status, "No record");
console.log(
  "Dumbbell context, same-load reps, WurQ overlap, deleted results and skipped skills passed",
);
v = await check({
  "2025-03-01": done("2 linked bar muscle-ups"),
  "2025-03-20": done("Tried but failed 5 linked BMUs"),
  [sun]: done("3 bar muscle-ups in a row. Clean singles on the bar."),
});
assert.match(v.development[3].detail, /3 linked vs 2 on 2025-03-01/);
assert.equal(v.development[4].status, "No record");
v = await check({ [sun]: done("AMRAP 45 seconds. 6 BMU singles") });
assert.doesNotMatch(v.conditioning[1].status, /45 min/);
assert.doesNotMatch(v.development[3].detail, /linked vs/);
assert.doesNotMatch((await check({[sun]:cls})).conditioning[1].status,/16 min/);
assert.equal((await check({[sun]:{...cls,note:"Scaled"}})).development[3].status,"No record");
for(const [note,status] of [["AMRAP DB snatch 15 kg","Lighter conditioning"],["AMRAP DB snatch","Unknown load conditioning"],["AMRAP DB snatch 22.5 kg","In conditioning"],["AMRAP incline dumbbell press 24 kg","No record"]])
  assert.equal((await check({[sun]:done(note)})).development[1].status,status);
v=await check({"2025-03-29":done("Back squat 4 x 4 RPE 9"),[sun]:done("Front squat 4 x 4 RPE 9"),[mon]:done("AMRAP 10"),[tue]:done("AMRAP")});
assert.equal(v.load.longest,4);
assert.equal(v.load.clashes.length,1);
assert.match(v.conditioning[1].status,/10 min · 1 unknown/);
assert.equal(v.rolling.end,sun);
assert.equal(v.rolling.start,"2025-03-03");
assert.equal(v.rolling.weeks[0].start,"2025-03-23");
assert.equal(v.rolling.trainingDays,2);
assert.equal(v.rolling.mixedDays,0);
v=await check({[sat]:done("6 BMU singles")},{},sat,sat);
assert.equal(v.rolling.weeks[0].start,sun);
assert.equal(v.rolling.areas[3].days,1);
assert.equal(v.rolling.areas[3].comparison,null);
{
 const source={days:{[sun]:{...neon(["Fran","8:20 Rx"]),meals:[{cal:300,pro:15}]}},h:[],wu:[],weights:{[sun]:70},targets:[2200,2000,120],notes:["synthetic"]};
 let reads=0;
 const store={read:async()=>({data:structuredClone(source),tag:String(++reads)}),write:async db=>{Object.assign(source,db);return {tag:"saved"}}};
 const call=(name,args={})=>diaryTool(store,name,{date:sun,...args},thu);
 const brief=await call("coach_brief");
 assert.equal(reads,1);
 assert.equal(brief.day.total.kcal,300);
 assert.equal(brief.periods[0].meanKg,70);
 assert.equal(brief.periods[1].meanKg,null);
 assert.deepEqual(brief.trainingWeek,(await call("fitness_dashboard")).trainingWeek);
 const imported=structuredClone(source.days[sun].neon);
 await call("change_workout",{action:"add",kind:"supplement",revision:"3",note:"Scaled. AMRAP DB thrusters 15 kg"});
 const next=await call("coach_brief");
 assert.equal(next.trainingWeek.development[1].status,"Lighter conditioning");
 assert.deepEqual(source.days[sun].neon,imported);
 assert.deepEqual(brief.notes,next.notes);
 assert.deepEqual(brief.day,next.day);
}
{
 const note="Correct Hevy Back Squat: 45kg x 5, 45kg x 5\nCorrect Neon Bench Press: 2 x 6 @ 40kg";
 const data={days:{[sun]:{...done(note),...neon(["Bench Press","6 x 6 @ 50kg"])}},h:[hevy],wu:[],targets:[2200,2000,120]};
 const view=await diaryTool({read:async()=>({data})},"fitness_dashboard",{date:sun},sun);
 assert.equal(view.week.groups[2].done,2);
 assert.match(view.trainingWeek.development[0].detail,/45 kg/);
 assert.equal(data.h[0].ex[0][1][0][0],50);
 assert.equal(data.days[sun].neon[0][1][0][1],"6 x 6 @ 50kg");
}
v=await check({[sun]:done("6 BMU singles"),[mon]:done("6 unbroken BMUs"),[tue]:done("5 BMU attempts")});
assert.deepEqual(v.gymnastics.map(x=>x.best),[1,6,undefined]);
assert.equal(v.gymnastics[2].attempts,5);
assert.equal(v.gymnastics[2].successes,undefined);
v=await check({[sun]:neon(["Bar Muscle-up","4 x 2"]),[mon]:done("5 BMU attempts, 2 successful"),[tue]:done("6 BMUs including 2 linked")});
assert.deepEqual(v.gymnastics.map(x=>x.successes),[8,2,6]);
assert.deepEqual(v.gymnastics.map(x=>x.best),[undefined,undefined,2]);
assert.equal(v.gymnastics[1].attempts,5);
{
 const replay=["Gym",[["Bench press","3 x 5 @ 40kg"]]];
 const data={days:{[sun]:{neon:[replay,replay]}},h:[],wu:[],targets:[2000,1800,100]};
 const d=await diaryTool({read:async()=>({data})},"fitness_dashboard",{date:sun},thu);
 assert.equal(d.week.groups[2].done,3);
 assert.equal(d.trainingWeek.coverage[2].status,"Moderate");
 assert.equal(d.recent[0].neon_results.length,2);
}
v=await check({
  [sun]:done("3 singles and 2 linked BMUs"),
  [mon]:done("6 successful BMUs, including 2 linked"),
  [tue]:done("2 sets of 3 linked BMUs"),
});
assert.deepEqual(v.gymnastics.map(x=>x.successes),[5,6,6]);
assert.deepEqual(v.gymnastics.map(x=>x.best),[2,2,3]);
v=await check({
  [sun]:{neon:[["Strength A",[["Front Squat","2 x 5 @ 50kg"]]],["Strength B",[["Front Squat","2 x 5 @ 50kg"]]]]},
}, {
  h:[
    {date:mon,title:"Morning",id:"morning",ex:[["Chest Press",[[30,8],[30,8]]]]},
    {date:mon,title:"Evening",id:"evening",ex:[["Chest Press",[[30,8],[30,8]]]]},
  ],
});
assert.equal(v.coverage[0].status,"Moderate");
assert.equal(v.coverage[2].status,"Moderate");
v=await check({[sun]:done("AMRAP · active time 08:30")});
assert.match(v.conditioning[1].status,/≈9 min/);
assert.match(v.conditioning[1].detail,/active time/);
v=await check({[sun]:done("AMRAP 12, active time 08:30; 2 BMU singles; 3 linked BMUs\nSeparate session: EMOM 10; 2 BMU singles")},
  {wu:[{date:sun,text:"AMRAP 12; 5 BMUs"}]});
assert.match(v.conditioning[1].status,/1 day · 2 blocks · ≈22 min/);
assert.match(v.conditioning[1].detail,/12 min elapsed · active time ≈9 min/);
assert.equal(v.gymnastics[0].successes,7);
assert.equal(v.gymnastics[0].best,3);
assert.equal(v.sessions[0][1].length,2);
v=await check({[sun]:done("AMRAP 10 scaled from DB snatch 22.5 kg to 15 kg; replaced 5 BMUs with 5 pull-ups")});
assert.equal(v.development[1].status,"Lighter conditioning");
assert.equal(v.development[3].status,"No record");
assert.equal(v.rolling.heavyDays,0);
v=await check({[sun]:done("AMRAP 10 DB snatch 15 kg then 22.5 kg")});
assert.equal(v.rolling.heavyDays,1);
v=await check({[sun]:done("Back squat 3 x 5 at 50% of 1RM")});
assert.equal(v.coverage[0].status,"Light");
v=await check({[sun]:done("Back squat 3 x 5 at 85% of 1RM")});
assert.equal(v.coverage[0].status,"Moderate");
assert.match(v.load.demanding[0],/relative load/);
{
 const data={days:{[sun]:done("Bench press 3 x 6\nSeparate session: Bench press 2 x 5")},h:[{...hevy,ex:[["Bench press",Array(3).fill([40,6])]]}],wu:[],targets:[2000,1800,100]};
 const read=()=>diaryTool({read:async()=>({data})},"weekly_sets",{date:sun},thu);
 assert.equal((await read()).groups[2].done,5);
 data.days[sun].setTotals={2:4};
 assert.equal((await read()).groups[2].done,4);
}
v=await check({[sun]:neon(["AMRAP DB snatches 22.5 kg","5 + 3"])});
assert.equal(v.development[1].status,"No record");
v=await check({[sun]:done("AMRAP RX: DB snatch 22.5 kg"),[mon]:done("HIIT intervals"),[tue]:done("AMRAP DB cleans 20 kg")});
assert.equal(v.development[1].status,"Lighter conditioning");
assert.equal(v.conditioning[2].status,"No record");
v=await check({[sun]:done("AMRAP 12 DB snatch 22.5 kg"),[mon]:done("100 air squats")});
assert.equal(v.rolling.heavyDays,1);
assert.equal(v.coverage[0].status,"Moderate");
v=await check({"2025-03-22":neon(["Karen","8:20 Rx"]),[sun]:neon(["Karen","8:10 Rx"])},
 {wu:[{date:"2025-03-22",text:"Karen splits: 2:30, 2:45, 3:05"},{date:sun,text:"Karen splits: 2:40, 2:40, 2:50"}]});
assert.match(v.development[2].detail,/split range 10 s vs 35 s/);
{
 const old="2022-02-01";
 const data={days:{[old]:done("AMRAP 12 DB snatch 22.5 kg; 2 linked BMUs")},h:[{...hevy,date:old}],wu:[],targets:[2200,2000,120]};
 let tag="v1";
 const store={readView:async()=>({tag,data})};
 const read=async()=> (await diaryTool(store,"fitness_dashboard",{date:sun},thu)).trainingWeek.rolling;
 for(let n=0;n<2;n++){
   const r=await read();
   assert.equal(r.lastHeavy,old);
   assert.equal(r.areas[0].last,old);
   assert.equal(r.areas[3].last,old);
   assert.equal(r.trainingDays,0);
   assert.equal(r.heavyDays,0);
 }
 delete data.days[old];tag="v2";
 assert.equal((await read()).lastHeavy,undefined);
}
const emptyDay=await check({}, {},sun,sun);
assert.deepEqual(emptyDay.load.unknown,['Sun']);
const nextDay=await check({}, {},mon,mon);
assert.deepEqual(nextDay.load.inferredRest,['Sun']);
assert.equal(nextDay.rolling.unknown,1);
assert.equal(nextDay.rolling.inferredRestDays,27);
for(const [days,external] of [
 [{[sun]:done('Ran 5 km')},{}],
 [{[sun]:neon(['WOD','5 rounds'])},{}],
 [{},{h:[{date:sun,title:'Gym',ex:[['Squat',[[50,5]]]]}]}],
 [{},{wu:[{date:sun,text:'AMRAP 12 minutes 5 rounds'}]}]
]){
 const later=await check(days,external,mon,mon);
 assert.deepEqual(later.load.inferredRest,[]);
 assert.deepEqual(later.load.trained,['Sun']);
 assert.equal(later.rolling.inferredRestDays,26);
}
console.log('Inferred rest, open today and late entries from all four sources passed');
