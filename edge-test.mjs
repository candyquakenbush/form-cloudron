// SPDX-License-Identifier: AGPL-3.0-only
import { randomBytes, createHash } from "node:crypto";
import assert from "node:assert/strict";
import { hevyAlarm, makeDiary, serve } from "./edge.mjs";
const origin = "https://test.example.invalid";
const env = {
  FORM_ORIGIN: origin,
  FORM_ACCESS: randomBytes(32).toString("hex"),
  FORM_KEY: randomBytes(32).toString("hex"),
  HEVY_API_KEY: "fake",
  OPENROUTER_API_KEY: "fake",
  OPENROUTER_MODEL: "test/model",
};
const map = new Map();
const storage = {
  get: (key) => map.get(key),
  put: (key, v) => map.set(key, v),
  transaction: async (cb) => cb(storage),
};
const remote = async (url, opts) => {
  if (url.startsWith("https://api.hevyapp.com/"))
    return Response.json({ workouts: [] });
  assert(url.startsWith("https://openrouter.ai/"));
  assert.equal(
    opts.headers.Authorization || opts.headers.authorization,
    "Bearer fake",
  );
  return Response.json({
    choices: [
      {
        finish_reason: "stop",
        message: { content: JSON.stringify({ reply: "Sample coaching" }) },
      },
    ],
  });
};
let handler = makeDiary(env, storage, remote);
env.DIARY = {
  idFromName: (k) => k,
  get: (k) => ({ fetch: (req) => handler(req) }),
};
env.ASSETS = { fetch: () => new Response("sample page") };
let session = "";
const call = (
  path,
  body,
  headers = {},
  method = body ? "POST" : "GET",
  config = env,
) =>
  serve(
    new Request(origin + path, {
      method,
      headers: {
        origin,
        cookie: session,
        "Content-Type": "application/json",
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
    }),
    config,
  );
assert.equal(
  (await call("/login", {}, {}, "POST", { ...env, FORM_KEY: "" })).status,
  503,
);
assert.equal((await call("/")).status, 200);
assert.equal((await call("/config.json")).status, 404);
assert.equal((await call("/records")).status, 401);
assert.equal((await call("/login", { code: "wrong" })).status, 401);
const login = await call("/login", { code: env.FORM_ACCESS });
assert.equal(login.status, 200);
assert.match(
  login.headers.get("set-cookie"),
  /Secure; HttpOnly; SameSite=Strict/,
);
session = login.headers.get("set-cookie").split(";")[0];
const caps = await (await call("/capabilities")).json();
assert(caps.hevy && caps.coach);
assert(!JSON.stringify(caps).includes("fake"));
assert.deepEqual(await (await call("/hevy")).json(), []);
const ai = await call("/coach", {
  text: "test",
  summary: {},
  provider: "openrouter",
  model: "test/model",
});
assert.equal((await ai.json()).reply, "Sample coaching");
const data = {
  days: {},
  chat: [{ text: "Private test diary 🍐" }],
  targets: [1, 2, 3],
};
const put = (tag, extra = {}) => call("/records", { data, tag }, extra, "PUT");
assert.equal(
  (await put(null, { origin: "https://wrong.invalid" })).status,
  403,
);
assert.equal((await put(null)).status, 200);
assert(!Buffer.from(map.get("diary").body).includes("Private test diary"));
handler = makeDiary(env, storage, remote);
const saved = await (await call("/records")).json();
assert.deepEqual(saved.data, data);
assert.equal((await put(null)).status, 409);
const race = await Promise.all([put(saved.tag), put(saved.tag)]);
assert.deepEqual(race.map((x) => x.status).sort(), [200, 409]);
// Phone logging is confined to the signed-in session and current UK date.
assert.equal((await call("/chat/")).status,200);
assert.match((await call("/chat/app.webmanifest")).headers.get("content-type"),/manifest/);
assert.equal((await call("/log/")).status,200);
assert.match((await call("/log/app.webmanifest")).headers.get("content-type"),/manifest/);
assert.equal((await call("/quick-meal",null,{cookie:""})).status,401);
const before=await (await call("/quick-meal")).json();
assert(before.openrouter&&!JSON.stringify(before).includes("Private test"));
const payload={action:"add",date:before.date,revision:before.revision,meal:{title:"Soup",cal:321,pro:19.5},estimate:false};
assert.equal((await call("/quick-meal",payload,{cookie:""})).status,401);
assert.equal((await call("/quick-meal",payload,{origin:"https://other.invalid"})).status,403);
assert.equal((await call("/quick-meal",{...payload,meal:{...payload.meal,cal:-20}})).status,400);
assert.equal((await call("/quick-meal",{...payload,action:"replace"})).status,400);
assert.equal((await call("/quick-meal",{...payload,date:"2000-01-01"})).status,409);
const phone=await (await call("/quick-meal",payload)).json();
assert.equal(phone.total.kcal,321);
assert.equal(phone.total.protein_g,19.5);
assert.equal(phone.total.carbs_g,null);
assert.equal((await call("/quick-meal",payload)).status,409);
assert.equal((await call("/quick-meal",{...payload,revision:phone.revision})).status,409);
const removed=await (await call("/quick-meal",{action:"undo",date:phone.date,revision:phone.revision,position:1})).json();
assert.equal(removed.meals.length,0);
assert.equal((await (await call("/records")).json()).data.bin[0].value.title,"Soup");
const labelled={...payload,revision:removed.revision,estimate:true,meal:{...payload.meal,
  ingredients:[{name:"Soup",stated_kcal:321,protein_g:19.5,carbs_g:null,fat_g:null}],
  source:{verified:true,basis:"One pot",url:"https://www.tesco.com/products/sample",partial:false}}};
assert.equal((await call("/quick-meal",{...labelled,meal:{...labelled.meal,source:{...labelled.meal.source,url:"javascript:alert(1)"}}})).status,400);
const lookedUp=await (await call("/quick-meal",labelled)).json();
assert.deepEqual(lookedUp.meals[0].source,labelled.meal.source);
const storedMeal=(await (await call("/records")).json()).data.days[before.date].meals[0];
assert.equal(storedMeal.est,false);
assert.deepEqual(storedMeal.source,labelled.meal.source);
assert.equal((await put(lookedUp.revision)).status,200);
console.log("Phone macros, access isolation, replay, missing macros and bin passed");
const { uploadKey } = await (await call("/wodboard/pair", {})).json();
const key = new Date().toISOString().slice(0, 10);
const upload = { days: [{ key, type: "Class", text: "Workout sample" }] };
assert.equal((await call("/wodboard", upload)).status, 403);
const token = {
  authorization: "Bearer " + uploadKey,
  origin: "chrome-extension://example",
  cookie: "",
};
assert.equal((await call("/wodboard", upload, token)).status, 200);
assert.equal((await call("/records", null, token)).status, 401);
assert.equal(
  (await (await call("/wodboard")).json()).programme[key].text,
  "Workout sample",
);
assert(!Buffer.from(map.get("wodboard").body).includes("Workout sample"));
handler = makeDiary(
  { ...env, FORM_KEY: randomBytes(32).toString("hex") },
  storage,
  remote,
);
assert.equal((await call("/records")).status, 502);
console.log(
  "Worker adapter, encrypted persistence, conflicts, provider mocks and feed isolation passed",
);

import { personalDiary } from "./edge.mjs";
map.clear();
delete env.FORM_ACCESS;
delete env.FORM_KEY;
const fresh = { FORM_ORIGIN: origin };
handler = personalDiary(fresh, storage);
session = "";
const pending = await call("/setup");
const browser = pending.headers.get("set-cookie").split(";")[0];
const { fingerprint } = await pending.json();
const proof = { code: randomBytes(32).toString("hex") };
assert.equal((await call("/setup", proof, { cookie: browser })).status, 403);
fresh.FORM_OWNER = fingerprint;
assert.equal((await call("/setup", proof)).status, 403);
session = browser;
assert.equal(
  (await call("/setup", proof, { origin: "https://wrong.invalid" })).status,
  403,
);
assert.equal((await call("/setup", { code: "short" })).status, 400);
const setup = await (await call("/setup")).json();
assert.equal(setup.mode, "create");
assert.equal((await call("/setup", proof)).status, 200);
assert.equal((await call("/setup", proof)).status, 409);
assert(!JSON.stringify(map.get("owner-v1")).includes(proof.code));
session = "";
assert.equal((await call("/records")).status, 401);
assert.equal(
  (await call("/login", { code: map.get("owner-v1").signing })).status,
  401,
);
assert.equal((await call("/login", { code: "wrong" })).status, 401);
session = (await call("/login", proof)).headers.get("set-cookie").split(";")[0];
assert.equal((await put(null)).status, 200);
handler = personalDiary({ FORM_ORIGIN: origin }, storage);
assert.equal((await (await call("/setup")).json()).salt, setup.salt);
assert.deepEqual((await (await call("/records")).json()).data, data);

{
// A linked plugin can see set counts and meal fields only.
storage.delete=k=>map.delete(k);
const secret=randomBytes(32).toString("hex");
const tool=(name,args={})=>serve(new Request(origin+"/diary-plugin",{
 method:"POST",headers:{authorization:"Bearer "+secret,"content-type":"application/json"},body:JSON.stringify({name,args})
}),env);
const fingerprint=createHash("sha256").update(secret).digest("hex");
assert.equal((await tool("weekly_sets")).status,401);
assert.equal((await call("/diary-link",{fingerprint},{cookie:""})).status,401);
assert.equal((await call("/diary-link",{fingerprint})).status,200);
const date="2025-02-02", prior=await (await call("/records")).json();
Object.assign(prior.data,{chat:["hidden"],notes:[],weights:{[date]:70},wods:{[date]:{text:"Squats"}},days:{},wu:[{date,text:"Sample"}],h:[{date,ex:[["Lateral raise",[[1,12],[1,13]]]]}]});
assert.equal((await call("/records",prior,{},"PUT")).status,200);
const limited=await (await tool("fitness_dashboard",{date})).json();
assert(limited.limited && !limited.recent && !limited.classes);
assert(!JSON.stringify(limited).includes("Sample"));
const week=await (await tool("weekly_sets",{date})).json();
assert.equal(week.start,date);
assert.equal(week.groups[1].left,4);
assert(!JSON.stringify(week).includes("hidden"));
assert.equal((await tool("coach_brief")).status,403);
assert.equal((await call("/diary-link",{coach:true},{cookie:""})).status,401);
assert.equal((await call("/diary-link",{coach:true})).status,200);
const probe=()=>tool("change_plan",{date});
assert.equal((await probe()).status,403);
await call("/diary-link",{planning:true});
assert.equal((await probe()).status,409);
assert.equal((await (await tool("weekly_plan",{date})).json()).canEditPlan,true);
await call("/diary-link",{planning:false});
assert.equal((await probe()).status,403);
const brief=await (await tool("coach_brief",{date})).json();
assert.equal(brief.canEditPlan,false);
assert.equal(brief.sets.groups[1].left,4);
assert.equal(brief.programme.classes.length,7);
assert.equal(brief.recent.length,1);
assert.equal(brief.recent[0].wurq_report,"Sample");
assert.equal(brief.programme.classes[0].text,"Squats");
assert(!JSON.stringify(brief).includes("hidden"));
assert.equal((await (await tool("hevy_progress",{date,exercise:"LATERAL"})).json()).sessions.length,1);
assert.equal((await (await tool("weight_history",{date})).json()).weights.length,1);
assert.equal((await tool("training_history",{days:32})).status,400);
const edit=(action,revision,props)=>tool("update_coaching",{action,revision,...props});
const note=await (await edit("add",brief.revision,{text:"Sample decision"})).json();
assert.equal(note.notes[0].text,"Sample decision");
assert.equal((await edit("add",brief.revision,{text:"Stale"})).status,409);
assert.equal((await edit("forget",note.revision,{position:1,previous:"Wrong"})).status,409);
const updated=await (await edit("replace",note.revision,{position:1,previous:"Sample decision",text:"Change"})).json();
const forgotten=await (await edit("forget",updated.revision,{position:1,previous:"Change"})).json();
assert.equal(forgotten.notes.length,0);
const target=await (await edit("targets",forgotten.revision,{training_kcal:2400,rest_kcal:2100,protein_g:120})).json();
assert.equal(target.targets.training_kcal,2400);
const dashboard=await (await tool("fitness_dashboard",{date})).json();
const compact=await (await tool("fitness_dashboard",{date,compact:true})).json();
assert.deepEqual(compact.week,dashboard.week);
assert.deepEqual(compact.day,dashboard.day);
assert.equal(compact.recent[0].hasWurQ,true);
assert(!JSON.stringify(compact).includes("kg_reps"));
assert.equal(dashboard.day.date,date);
assert.equal(dashboard.classes[0].text,"Squats");
assert.equal(dashboard.recent[0].hevy.length,1);
assert(!JSON.stringify(dashboard).includes("hidden"));
const exercise=async(action,revision,extra={})=>tool("change_workout",{date,revision,action,kind:"neon",...extra});
assert.equal((await exercise("add",target.revision)).status,403);
assert.equal((await call("/diary-link",{workouts:true})).status,200);
const logged=await (await exercise("add",target.revision,{note:"15 kg dumbbells"})).json();
assert.equal(logged.training[0].completed_programme,"Squats");
assert.equal((await exercise("add",target.revision)).status,409);
assert.equal((await exercise("add",logged.revision)).status,409);
const corrected=await (await exercise("replace",logged.revision,{note:"20 kg dumbbells"})).json();
assert.equal(corrected.training[0].training_note,"20 kg dumbbells");
const binned=await (await exercise("bin",corrected.revision)).json();
assert.equal(binned.training[0].wurq_report,"Sample");
assert.equal(binned.training[0].hevy.length,1);
assert(!binned.training[0].completed_programme);
const solo=await (await exercise("add",binned.revision,{kind:"solo",note:"Lateral raises 3 x 12"})).json();
assert.equal(solo.training[0].class_logged,false);
assert.equal(solo.sets.groups[1].done,3);
await call("/diary-link",{workouts:false});
assert.equal((await exercise("bin",solo.revision)).status,403);
console.log("Dashboard, direct class and solo logs, corrections, duplicate prevention, bin and revocation passed");
const paused=await (await call("/records")).json();
paused.data.pauseMemory=true;paused.data.notes=["hidden"];
await call("/records",paused,{},"PUT");
const memory=await (await tool("coaching_profile")).json();
assert.equal(memory.notes.length,0);
assert.equal((await edit("add",memory.revision,{text:"Blocked"})).status,403);
await call("/diary-link",{coach:false});
assert.equal((await tool("coach_brief")).status,403);
console.log("Coach scope, paused memory, notes, targets, paired training and date filters passed");
assert.equal((await tool("records")).status,403);
const sample={date,action:"add",title:"Breakfast",ingredients:[{name:"Oats",protein_g:4,carbs_g:15,fat_g:1}],
revision:(await (await tool("daily_meals",{date})).json()).revision};
const added=await (await tool("change_meal",sample)).json();
assert.equal(added.total.kcal,85);
assert.equal((await tool("change_meal",sample)).status,409);
sample.revision=added.revision;
assert.equal((await tool("change_meal",sample)).status,409);
sample.ingredients[0].stated_kcal=60;
const edited=await (await tool("change_meal",{...sample,position:1,action:"replace"})).json();
assert.equal(edited.total.kcal,60);
assert.equal(edited.meals.length,1);
const removed=await (await tool("change_meal",{date,revision:edited.revision,position:1,action:"bin"})).json();
assert.equal(removed.meals.length,0);
assert.equal((await (await call("/records")).json()).data.bin[0].value.cal,60);
await call("/diary-link",{fingerprint:null});
assert.equal((await tool("daily_meals")).status,401);
console.log("Plugin isolation, weekly read, add, replay, correction, bin and revocation passed");
}
map.delete("owner-v1");
assert.equal((await call("/setup", proof, { cookie: browser })).status, 409);
console.log(
  "Owner approval, password sign-in, restart and overwrite protection passed",
);

// A full diary read is never required to paint the home screen.
{
 const db=new Map();
 const mem={get:k=>db.get(k),put:(k,v)=>db.set(k,v),transaction:cb=>cb(mem)};
 const day="2025-01-12";
 const sample={days:{[day]:{meals:[]}},chat:["private"],targets:[2400,2000,120],wu:[],h:[]};
 const provider=async()=>Response.json({workouts:[{id:"solo",title:"Upper",start_time:day+"T10:00:00Z",exercises:[{title:"Lat Pulldown",sets:[{weight_kg:10,reps:8}]}]}]});
 env.FORM_KEY=randomBytes(32).toString("hex");env.FORM_ACCESS=randomBytes(32).toString("hex");
 handler=makeDiary(env,mem,provider);
 session=(await call("/login",{code:env.FORM_ACCESS})).headers.get("set-cookie").split(";")[0];
 assert.equal((await call("/dashboard", null, {cookie:""})).status,401);
 assert.equal((await call("/dashboard?date=2026-02-30")).status,400);
 assert.equal((await call("/sync-hevy",{}, {cookie:""})).status,401);
 assert.equal((await call("/sync-hevy",{}, {origin:"https://wrong.invalid"})).status,403);
 const save=await call("/records",{data:sample,tag:null},{},"PUT");
 assert.equal(save.status,200);
 const view=async()=> (await call("/dashboard?date="+day)).json();
 assert.equal((await view()).recent.length,0);
 let alarm=null;
 Object.assign(mem,{getAlarm:()=>alarm,setAlarm:t=>alarm=t,delete:k=>db.delete(k)});
 const setup=(action,headers)=>call("/hevy-push",{action},headers);
 assert.equal((await setup("enable",{cookie:""})).status,401);
 assert.equal((await setup("enable",{origin:"https://other.invalid"})).status,403);
 const {secret}=await (await setup("enable")).json();
 assert.match(secret,/^[a-f0-9]{64}$/);
 const notify=authorization=>serve(new Request(origin+"/hevy-webhook",{method:"POST",headers:{authorization},body:'{"title":"Untrusted"}'}),env);
 assert.equal((await notify("a".repeat(64))).status,401);
 assert.equal(alarm,null);
 assert.equal((await notify(secret)).status,200);
 assert(alarm);
 const due=alarm;
 assert.equal((await notify("Bearer "+secret)).status,200);
 assert.equal(alarm,due);
 assert.equal((await view()).recent.length,0);
 await assert.rejects(hevyAlarm(env,mem,async()=>new Response(null,{status:503})));
 assert.equal((await (await setup("status")).json()).failed,true);
 db.set("owner-v1",{key:env.FORM_KEY});
 await hevyAlarm({...env,FORM_KEY:undefined},mem,provider);
 const result=await (await setup("status")).json();
 assert(result.checked && result.received && !result.failed && !result.secret && !result.digest);
 const tag=(await (await call("/records")).json()).tag;
 await hevyAlarm(env,mem,provider);
 assert.equal((await (await call("/records")).json()).tag,tag);
 await setup("disable");
 assert.equal((await notify(secret)).status,401);
 await hevyAlarm(env,mem,()=>assert.fail("Disabled"));
 console.log("Hevy push authentication, retries, idempotence and revocation passed");
 const updated=await view();
 assert.equal(updated.day.date,day);
 assert.equal(updated.week.groups[0].done,1);
 assert(!JSON.stringify(updated).includes("private"));
 assert.equal((await (await call("/sync-hevy",{})).json()).changed,false);
 assert.deepEqual((await (await call("/records")).json()).data.chat,["private"]);
}
console.log("Dashboard isolation, date selection, cache invalidation and Hevy refresh passed");

import { readFileSync } from "node:fs";
import vm from "node:vm";
import { diaryTool } from "./app.mjs";
{
 const date="2026-12-20";
 const data={days:{[date]:{meals:[]}},targets:[2600,2250,150],wu:[],h:[{date:"2026-12-22",title:"Upper",ex:[["Lat pulldown",[[30,10]]]]}]};
 const fixture=await diaryTool({read:async()=>({data})},"fitness_dashboard",{date},"2026-12-24");
 assert.equal(fixture.week.groups[0].done,1,"Selecting Sunday must retain later sets");
 assert.equal(fixture.recent.length,1,"The selected week includes later confirmed sessions");
 const nodes={},requests=[],node=()=>({children:[],style:{},append(n){this.children.push(n)},setAttribute(){},replaceChildren(){this.children=[]}});
 const doc={getElementById:id=>nodes[id]??=node(),createElement:node,addEventListener(){}};
 const ctx={window:{addEventListener(){}},location:{hash:""},navigator:{},localStorage:{getItem:()=>null},document:doc,fetch:async path=>{requests.push(path);return Response.json(fixture)}};
 const script=readFileSync("public/dashboard.html","utf8").split("<script>")[1].split("</script>")[0];
 await vm.runInNewContext(script,ctx);
 assert.deepEqual(requests,["/dashboard"]);
 assert.equal(nodes.cloud.textContent,"Synced");
 assert.equal(nodes.nav.children.length,3);
 const panel=JSON.stringify(nodes.panel);
 assert(panel.includes('Weekly sets') && panel.indexOf('Weekly Training Overview')>panel.indexOf('Weekly sets'));
 for (const title of ['Muscle coverage','CrossFit development','Conditioning','Training & rest','Last four weeks','Days trained','Confirmed mixed conditioning'])assert(panel.includes(title));
 assert.doesNotMatch(panel,/Longest run|Unrecorded|additional likely|Trends|minimum confirmed/);
 assert(!readFileSync("public/dashboard.html","utf8").includes(">Log food<"));
 assert(fixture.trainingWeek.rolling.highlights);
 nodes.nav.children[1].onclick();assert.match(JSON.stringify(nodes.panel),/Completed training/);
 nodes.nav.children[2].onclick();assert.match(JSON.stringify(nodes.panel),/Neon programming/);
 assert.equal(requests.length,1);
 ctx.fetch=async()=>Response.json({},{status:401});
 await nodes.refresh.onclick();
 assert.equal(nodes.cloud.textContent,"Connect");assert.equal(nodes.panel.children.length,0);
 assert.equal(nodes.access.hidden,false);
 assert.equal(nodes.accessAction.href,"/manage/#signin");
 ctx.fetch=async()=>Response.json({},{status:503});
 await nodes.refresh.onclick();
 assert.equal(nodes.accessAction.href,"/manage/");
 ctx.fetch=async()=>Response.json(fixture);
 await nodes.refresh.onclick();
 assert.equal(nodes.access.hidden,true);
 assert.equal(nodes.nav.children.length,3);
 console.log("Single request, tab switching, signed-out view and Sunday regression passed");
}
