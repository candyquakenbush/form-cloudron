// SPDX-License-Identifier: AGPL-3.0-only
import vm from "node:vm";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import {editorHTML} from "./render-shell.mjs";
const html = editorHTML();
assert(!/sk-[a-z0-9_-]{20}|api-key|BEGIN PRIVATE KEY/i.test(html));
let cloud = null,
  n = 0;
const fetch = async (url, opts) => {
  let result = {},
    status = 200;
  if (url === "/records") {
    if (opts.method === "PUT") {
      const { tag, data } = JSON.parse(opts.body);
      if (tag !== (cloud?.tag ?? null)) status = 409;
      else cloud = { tag: String(++n), data };
    }
    result = cloud;
  }
  return {
    ok: status === 200,
    status,
    json: async () => structuredClone(result),
  };
};
function device(pathname="/",hash="") {
  const els = {},
    mem = new Map();
  const ctx = vm.createContext({
    document: {
      ...(["/manage/","/chat/"].includes(pathname)?{body:{classList:{add(){}}},querySelector:()=>({dataset:{},insertAdjacentHTML(){}})}:{}),
      getElementById: (id) =>
        (els[id] ??= {
          style: {},
          toggleAttribute(){},
          addEventListener() {},
          close() {},
          showModal() {},
        }),
      addEventListener() {},
    },
    localStorage: {
      setItem: (k, v) => mem.set(k, v),
      getItem: (k) => mem.get(k) ?? null,
      removeItem: (k) => mem.delete(k),
    },
    location: { protocol: "https:", pathname, hash },
    fetch,
    AbortSignal,URL,
    structuredClone,
    navigator: { onLine: true },
    window: { addEventListener() {}, history: {} },
    setInterval() {},
    setTimeout() {},
    clearTimeout() {},
    console,
    assert,
  });
  vm.runInContext(html.split("<script>")[1].split("</script>")[0], ctx);
  return (s) => vm.runInContext(s, ctx);
}
const a = device();
assert.match(a('foodSource({url:"https://www.tesco.com/product/sample",basis:"400g",verified:true})'),/Verified kcal & protein.*noopener noreferrer/);
assert.equal(a('foodSource({url:"javascript:alert(1)"})'),"");
assert(!a('foodSource({url:"https://example.com/product",basis:"<script>"})').includes("<script>"));
await new Promise((r) => setImmediate(r));
assert.equal(cloud, null);
assert(
  a(
    "!db.chat.length && !db.h.length && !db.wu.length && !Object.keys(db.wods).length && !db.profile && !db.targets.some(Boolean)",
  ),
);
a("db.targets=[2400,2000,120];say('mac',true)");
await a("syncNow()");
assert.equal(cloud.data.chat[0].text, "mac");
const b = device();
await new Promise((r) => setImmediate(r));
assert.equal(b("db.chat[0].text"), "mac");
b("say('phone',true)");
await b("syncNow()");
await a("syncNow()");
assert.equal(a("db.chat.at(-1).text"), "phone");
a("say('Mac edit',true)");
b("say('phone edit',true)");
await a("syncNow()");
await b("syncNow()");
assert(b("conflict"));
assert.equal(b("db.chat.at(-1).text"), "phone edit");
assert.equal(cloud.data.chat.at(-1).text, "Mac edit");
console.log(
  "Blank shell, transfer in both directions and conflicting changes passed",
);
a(`
services=[{id:'anthropic',name:'Claude',model:'test',images:true},{id:'gemini',name:'Gemini',model:'example',images:true}]
assert(coachSettings().includes("Gemini"))
$('aiChoice').value='anthropic'
$('photo').removeAttribute=()=>{}
globalThis.confirm=()=>false
chooseAI();assert(!online)
globalThis.confirm=()=>true
chooseAI();assert(online);assert.equal(selectedAI().id,'anthropic')
$('aiChoice').value='gemini'
chooseAI();assert.equal(selectedAI().id,'gemini')
chooseAI(true);assert(!online);assert(!db.ai)
`);
console.log(
  "Provider selection, declined consent, switching and local mode passed",
);
a(`
applyProgramme({programme:{"2030-01-01":{type:"CrossFit",text:"WOD\\nDeadlift"}},updated:1,count:1})
assert.equal(W("2030-01-01").title,"Deadlift")
db.wods["2030-01-01"]={title:"My edit"}
applyProgramme({programme:{"2030-01-01":{type:"CrossFit",text:"WOD\\nSquat"}},updated:2,count:1})
assert.equal(W("2030-01-01").title,"My edit")
`);
const phone = device();
phone(`
assert($('brief').innerHTML.includes("Connect"))
window.matchMedia=()=>({matches:true})
openMenu();assert($('sheet').innerHTML.includes("Import records"))
shortcuts();assert($('sheet').innerHTML.includes("Attach photo"));assert($('sheet').innerHTML.includes("15 min extra"))
assert.equal(($('sheet').innerHTML.match(/<button/g)||[]).length,7)
db.targets=[2400,2000,120];D().train=true;D().meals=[{cal:400,pro:30}]
draw();assert($('brief').innerHTML.includes("2000 kcal left"));assert($('brief').innerHTML.includes("90 g protein left"))
$('msg').value="Draft message";openBrief();assert.equal($('workspace').className,'review')
changeView();assert.equal($('workspace').className,'');assert.equal($('msg').value,'Draft message')
syncLabel("Review sync");assert($('brief').innerHTML.includes('Review'))
`);
console.log(
  "Phone setup, shortcuts, daily totals, draft retention and conflict alert passed",
);
const volume = device();
volume(`
day='2025-01-01'
const current=()=>weeklySets(day),numbers=()=>current().groups.map(g=>g.done).join(',')
assert.equal(current().start,"2024-12-29")
assert.equal(current().end,"2025-01-04")
assert.equal(current().groups.map(g=>g.left).join(','),'8,6,8,4,2,0,0')
db.wods[day]={title:"Bench press",text:"Bench press 6 × 5"}
D().status="Class";D().note="Bench press 6 × 5"
assert.equal(numbers(),"0,0,0,0,0,0,0")
const lift=(label,n)=>[label,Array.from({length:n},()=>[20,10])]
const workout={date:day,id:"abc",title:"Upper",ex:[lift("Lat Pulldown (Cable)",4),lift("Incline Bench Press (Barbell)",3),lift("Lateral Raise (Dumbbell)",4),lift("Pec Deck",2),lift("Bicep Curl",2),lift("Chest-supported row",3),lift("Leg Curl",4),lift("Push Press",5),["Pull Up",[[null,0],[null,null]]]]}
db.h=[workout,workout,{...workout,id:"past",date:"2024-12-28"},{...workout,id:"next",date:"2025-01-05"}]
assert.equal(numbers(),"4,4,5,3,2,0,0")
D().status="Done";D().note="Lat pulldown × 4, incline DB press × 3, pec deck × 2, kipping pull-ups 5 x 10"
db.wu=[{date:day,text:"7 rounds, AMRAP 20, 5 sets bench press"}]
assert.equal(numbers(),"4,4,5,3,2,0,0")
assert(daySets(day).overlap)
const originalNote=D().note
D().note+="\\nSeparate session: Bench press 2 x 6"
assert.equal(numbers(),"4,4,7,3,2,0,0")
D().note=originalNote
assert.equal(current().review.length,1)
volumeView()
assert($('sheet').innerHTML.includes('4 left'))
editSets(day);muscles.forEach((_,i)=>$('vol'+i).value="")
$('vol0').value='9';$('vol2').value='0'
$('setForm').onsubmit({preventDefault(){}})
assert.equal(numbers(),"9,4,0,3,2,0,0")
assert.equal(current().review.length,0)
assert.equal(current().groups[0].left,0)
D().setTotals={}
db.h=[];db.wu=[]
D().note="3x8 strict pull-ups, bench press 4 × 6 at 75 kg, 3 sets of lateral raises, AMRAP 5 rounds, 4 × 22kg DB curls, 3 sets leg curls, strict press 3 × 5"
assert.equal(numbers(),"3,3,4,0,0,0,0")
D().note="Triceps pushdown × 5, Shrugs × 2, chest-supported row × 4"
assert.equal(numbers(),"0,0,0,4,0,5,2")
assert.equal(current().groups[6].over,2)
D().setTotals={0:12,1:10,2:11,3:8,4:5}
assert.equal(JSON.stringify(weeklyPrescription(50).items),"[[1,1]]")
assert.equal(weeklyPrescription(15,true,true).items.length,0)
assert(command("weekly sets"))
assert($('sheet').innerHTML.includes("Weekly sets"))
assert.equal(weeklySets("2099-01-06").groups[0].done,0)
`);
console.log(
  "Weekly ranges, year rollover, overlap, corrections, unknown movements and recommendations passed",
);
const { convert } = await import("./hevy.mjs");
const clean = convert({
  workouts: [
    {
      id: "test-id",
      title: "Upper",
      start_time: "2025-01-01T08:00:00Z",
      exercises: [
        {
          title: "Bench Press",
          sets: [
            { type: "warmup", reps: 10 },
            { type: "normal", weight_kg: 40, reps: 10 },
          ],
        },
      ],
    },
  ],
});
assert.equal(clean[0].id, "test-id");
assert.equal(clean[0].ex[0][1].length, 1);
volume(`
db.h=[];db.wu=[];D().setTotals={};D().status="Done"
D().note="Lat pulldown × 4, Incline DB press × 3, DB lateral raise × 4, DB curls × 2, Chest-supported row × 3, Pec deck × 2"
assert.equal(numbers(),"4,4,5,3,2,0,0")
assert.equal(current().groups.map(g=>g.left).join(","),"4,2,3,1,0,0,0")
D().note="AMRAP 15, 7 rounds, kipping pull-ups 10 x 5, rower 3 x 5"
assert.equal(numbers(),"0,0,0,0,0,0,0")
`);
console.log(
  "Hevy warm-up exclusion, logged solo session and conditioning checks passed",
);
const auto = device();
await new Promise((r) => setImmediate(r));
auto(`
db.targets=[2400,2200,120];sync=session=true;cloud.textContent="Synced"
let requestsMade=0;callCloud=async path=>{assert.equal(path,"/hevy");requestsMade++;return [{id:"session1",date:day,title:"Upper",ex:[["Lat pulldown",[[30,10],[30,10]]]]}]}
`);
await auto("checkHevy()");
auto(
  'assert.equal(requestsMade,0);localStorage.setItem("form-hevy-auto","yes")',
);
await auto("checkHevy()");
auto(
  'assert.equal(requestsMade,1);assert.equal(weeklySets().groups[0].done,2);cloud.textContent="Synced"',
);
await auto("checkHevy()");
auto("assert.equal(requestsMade,1)");
console.log("Optional Hevy refresh and repeat check passed");
const paired = device();
paired(`
day="2025-01-02"
const report="Bench press 8 × 8, pull-ups 5 × 10, 90% pacing"
const totals=()=>daySets(day).counts.join(",")
const recordClass=()=>{
 logClass()
 $("actual").value="CrossFit"
 $("note").value="Bench press 3 × 8, kipping pull-ups 5 × 10"
 $("logForm").onsubmit({preventDefault(){}})
}
recordClass()
assert.equal(totals(),"0,0,3,0,0,0,0")
D().train=true
$("wd").value=day;$("wr").value=report
saveWu()
assert.equal(totals(),"0,0,3,0,0,0,0")
assert(D().train)
assert($("sheet").innerHTML.includes("performance only"))
assert(daySets(day).paired)
assert.equal(weeklySets().kippingPullDays.length,1)
volumeView()
assert($("sheet").innerHTML.includes("Pulling workload"))
draft({wurq:report,log:"Bench press 8 × 8"})
assert(!$("sheet").innerHTML.includes("id=lDraft"))
$("uDraft").value=report+" updated"
$("draftForm").onsubmit({preventDefault(){}})
assert.equal(db.wu.length,1)
assert.equal(totals(),"0,0,3,0,0,0,0")
assert.equal(D().note,"Bench press 3 × 8, kipping pull-ups 5 × 10")
day="2025-01-03"
attachWurq(day,report)
assert.equal(totals(),"5,0,8,0,0,0,0")
recordClass()
assert.equal(totals(),"0,0,3,0,0,0,0")
D().setTotals={2:6}
attachWurq(day,report)
assert.equal(totals(),"0,0,6,0,0,0,0")
assert.equal(db.wu.length,2)
day="2025-01-04"
db.h=[{date:day,title:"Strength",ex:[["Strict pull-up",[[0,8],[0,6]]],["Pull Up (Butterfly)",[[0,10]]]]}]
attachWurq(day,report)
assert.equal(totals(),"2,0,0,0,0,0,0")
assert(daySets(day).kipping)
assert.equal(muscleFor("Butterfly (Pec Deck)"),2)
`);
console.log(
  "WurQ pairing in both orders, repeat uploads, AI drafts, daily edits and kipping workload passed",
);

// Exercise the same password derivation and form handlers used in the browser.
const setupDevice = device();
await new Promise((resolve) => setImmediate(resolve));
const context = setupDevice("globalThis");
context.crypto = globalThis.crypto;
context.TextEncoder = TextEncoder;
let creating = true;
const submissions = [];
context.callCloud = async (path, method, body) => {
  if (!method && path === "/setup")
    return { mode: creating ? "create" : "password", salt: "test-salt" };
  if (method === "POST") {
    submissions.push({ path, body });
    creating = false;
  }
  return {};
};
context.startCloud = async () => {};
await setupDevice("passwordPanel()");
assert.match(setupDevice('$("sheet").innerHTML'), /Choose a password/);
setupDevice(
  '$("access").form = {reset(){}}; $("access").value = "sample password for tests"',
);
const submitPassword = () =>
  setupDevice('$("loginForm").onsubmit({preventDefault(){}})');
await submitPassword();
assert.equal(submissions.length, 0);
setupDevice('$("confirmPassword").value = $("access").value');
await submitPassword();
await setupDevice("passwordPanel()");
assert.match(setupDevice('$("sheet").innerHTML'), /Sign in to Tits/);
await submitPassword();
assert.deepEqual(
  submissions.map((s) => s.path),
  ["/setup", "/login", "/login"],
);
assert.match(submissions[0].body.code, /^[a-f0-9]{64}$/);
assert.equal(submissions[0].body.code, submissions[2].body.code);
assert(!JSON.stringify(submissions).includes("sample password"));
console.log("Password confirmation, setup and repeat login passed");
await a(`(async () => {
  const route = { id:"openrouter", name:"OpenRouter", model:"qwen/qwen3.7-flash+google/gemini-2.5-flash-lite", images:true };
  services = [route];
  $("aiChoice").value = route.id;
  describeChoice();
  assert.match($("aiHelp").textContent,/Qwen 3.7 Flash, fallback to Google Gemini/);
  assert.match($("aiHelp").textContent,/paid web search/);
  assert(!coachSettings().includes("OpenRouter · Qwen"));
  let consent = "";
  globalThis.confirm = msg => { consent = msg; return true; };
  chooseAI();
  assert(consent.includes("fallback to Google Gemini"));
  let canvas;
  document.createElement = () => canvas = {getContext:()=>({drawImage(){}}),toDataURL:()=>"data:image/jpeg;base64,AA=="};
  globalThis.createImageBitmap = async f => ({...f,close(){}});
  for (const [width,height,w,h] of [[3000,4000,768,1024],[4000,2000,1024,512],[256,320,256,320]]) {
    await $("image").onchange({target:{files:[{width,height}]}});
    assert.equal(canvas.width,w);
    assert.equal(canvas.height,h);
  }
  chooseAI(true);
})()`);
console.log("Fallback disclosure and portrait, landscape and small photos passed");
const neon=device();
neon(`
const k=today(), sample=[[k,"Class",[["Bench Press","3 x 8 @ 60kg"]]], [k,"Strength",[["Curl","2 x 10"]]]];
const parsed=parseBoard(JSON.stringify([...sample,sample[0]]));
assert.equal(parsed.size,1);
D(k).neon=parsed.get(k);
assert.equal(D(k).neon.length,2);
assert.equal(status(k),"Done");
assert.equal(daySets(k).counts[2],3);
assert.equal(daySets(k).counts[4],2);
attachWurq(k,"Bench Press 3 x 8");
assert(daySets(k).paired);
assert(logNamedWod("I did today's WOD"));
assert(!D(k).performed);
assert(!logNamedWod("Should I do Monday's WOD?"));
assert.throws(()=>parseBoard('[["2024-02-31","Class",[["WOD","1"]]]]'));
const previous=plus(k,-1);
db.wods[previous]={title:"Press",text:"Bench press 3 x 6"};
assert(logNamedWod("I did yesterday’s WOD"));
assert.equal(daySets(previous).counts[2],0);
undoEntry();assert(!D(previous).performed);
recordEntry(k,{meal:{title:"Example",cal:100,pro:10}},"Saved");
assert.equal(tot()[0],100);
undoEntry();assert.equal(tot()[0],0);
draw();assert($("simple").innerHTML.includes("Completed training"));assert($("simple").innerHTML.includes("Neon Programming"));
`);
console.log("History import, named workouts, overlap, diary and undo passed");
const guideTest=device();
guideTest(`
day="2025-01-01";
const dates=week(day);
assert.equal(dates.join(","),"2024-12-29,2024-12-30,2024-12-31,2025-01-01,2025-01-02,2025-01-03,2025-01-04");
assert.equal(weekStart("2026-12-23"),"2026-12-20");
assert.equal(weekStart("2026-12-27"),"2026-12-27");
assert.equal(weekStart("2026-12-26"),"2026-12-20");
assert.equal(parseWeek("Sunday\\nRow\\nMonday\\nRun",day).map(x=>x.key).join(","),"2024-12-29,2024-12-30");
db.h=[{id:"sun",date:dates[0],title:"Upper body",ex:[["Lat pulldown",[[35,10],[35,9]]]]}];
D(dates[1]).neon=[["CrossFit",[["Back Squat","5 x 3"]]]];
assert.equal(weeklySets().groups[0].done,2);
assert.equal(weeklySets("2024-12-28").groups[0].done,0);
["Bike","Back Squat","Bench press","Wall balls and thrusters","Burpees and running","Bike"].forEach((text,i)=>db.wods[dates[i]]={title:"WOD",text});
const list=trainingWeek(day,day);
assert.equal(list.map(x=>x.tag).join(","),"Trained,Logged,Not logged,Prioritise,Skip,Optional,");
assert(list[3].label.includes("Thrusters"));
assert(list[4].reason.includes("recovery"));
assert.equal(list[6].label,"No programme imported");
D(day).status="Rest";assert.equal(trainingWeek(day,day)[3].tag,"Rest");
draw();
assert(!$("simple").innerHTML.includes("Plan week"));
assert(!$("simple").innerHTML.includes("Add WOD"));
assert($("simple").innerHTML.includes("Sun 29 Dec – Sat 4 Jan"));
assert(htmlForGuide());
function htmlForGuide(){return neonGuide(list).includes('class="verdict attend"')}
`);
console.log("Sunday start, weekday parsing, set boundaries and Neon class guidance passed");
const control=device();
control(`
day="2024-02-02";
db.targets=[2400,2000,120];
const breakfast={title:"Breakfast",cal:330,pro:21}, lunch={title:"Lunch",cal:450,pro:30};
D().meals=[breakfast];
saveCoachMeal(day,"Actually it was less",{mealAction:"replace",mealNumber:1,meal:{...breakfast,cal:230}});
assert.equal(tot()[0],230);assert.equal(D().meals.length,1);
saveCoachMeal(day,"It was a small sprinkling",{mealAction:"add",meal:{...breakfast,cal:239}});
assert.equal(tot()[0],230);assert.equal(D().meals.length,1);
assert($("sheet").innerHTML.includes("Replace"));
assert(!$("sheet").innerHTML.includes("Add as a separate meal"));
D().meals.push(lunch);
saveCoachMeal(day,"Change breakfast",{mealAction:"replace",mealNumber:1,meal:{...breakfast,cal:200}});
$("choice0").onclick();
assert.equal(tot()[0],650);assert.equal(D().meals[1].title,"Lunch");
assert(diaryRequest("Delete breakfast"));
assert.equal(tot()[0],650);
$("choice0").onclick();assert.equal(tot()[0],450);
assert.equal(db.bin.length,1);binView();$("choice0").onclick();
assert.equal(tot()[0],650);assert.equal(db.bin.length,0);
assert(diaryRequest("Can you give me a breakdown?"));
assert(db.chat.at(-1).text.includes("650 kcal"));
assert.equal(D().meals.length,2);
const raw=JSON.stringify([[day,77]]);
assert.equal(weighInBatch(raw).add.length,1);
db.weights[day]=78;
assert.equal(weighInBatch(raw).keep.length,1);
db.boardKg={[day]:78};
assert.equal(weighInBatch(raw).updates.length,1);
db.weights[day]=77;
assert.equal(weighInBatch(raw).updates.length,0);
assert.throws(()=>weighInBatch(JSON.stringify([[day,77],[day,80]])));
const example=weeklySets();
example.groups.forEach((g,i)=>{g.left=i===1?2:i===3?1:0;g.done=g.min-g.left});
const advice=setAdvice("How would you fill my remaining weekly sets in 15 minutes?",example,"Lateral raises before tomorrow’s thrusters");
assert.match(advice,/Lateral raise – 2 × 12–20/);
assert.match(advice,/Chest-supported row – 1 × 8–12/);
assert(!advice.includes("thrusters"));
assert.equal(setAdvice("How many calories left?",example,"Food"),"Food");
const h=$("simple").innerHTML;
assert(h.indexOf("Weekly sets")<h.indexOf("Neon Programming"));
for(const tag of ["Trained","Logged","Optional","Skip","Prioritise"]){
  const out=neonGuide([{key:day,label:"Row",tag,tone:"attend"}]);
  assert.equal(out.includes("verdict"),tag==="Prioritise");
}
`);
console.log("Meal correction, ambiguous repeats, bin, metric conflicts and compact diary passed");
const manage=device("/manage/");
await new Promise(resolve=>setImmediate(resolve));
manage(`
  assert.equal($("workspace").hidden,true);
  assert.equal($("toolsHome").hidden,false);
  assert.match($("toolGrid").innerHTML,/Quick log/);
  assert.match(document.title,/Diary settings/);
  toolsView("log");
  assert.equal($("workspace").hidden,false);
  assert.match($("msg").placeholder,/Log a meal/);
  assert.equal($("chatMode").textContent,"Local commands");
  delete db.template;
  assert.equal(getLifts().length,7);
  assert.equal(db.template,undefined);
  toolsView("home");
  plan();
  assert.equal($("workspace").hidden,false);
  assert.equal(reviewing,true);
  toolsView("home");
  session=false;
  syncLabel("Connect");
  assert.equal($("accountHint").hidden,false);
  assert.equal($("hintAction").textContent,"Sign in to Tits");
  assert.equal($("workspace").hidden,true);
`);
console.log("Hosted settings, local logging, planning and disconnected state passed");

const hookDevice=device("/manage/");
await new Promise(resolve=>setImmediate(resolve));
await hookDevice(`(async()=>{
 location.origin="https://test.example.invalid";
 callCloud=async(path,method,{action})=>{
   assert.equal(path,"/hevy-push");assert.equal(method,"POST");
   return action==="enable"?{secret:"sample-token"}:{enabled:false};
 };
 await hevyPush();
 assert($("sheet").innerHTML.includes("Create token"));
 await hevyPush("enable");
 assert.equal($("hookURL").value,location.origin+"/hevy-webhook");
 assert.equal($("hookToken").value,"sample-token");
 assert(!$("sheet").innerHTML.includes("sample-token"));
 let copied;
 navigator.clipboard={writeText:async v=>{copied=v}};
 await copyHook({},"hookToken");
 assert.equal(copied,"sample-token");
})()`);
console.log("Webhook setup and copying passed");
const direct=device('/manage/');
await new Promise(resolve=>setImmediate(resolve));
const phoneHTML=readFileSync(new URL('./public/log/index.html',import.meta.url),'utf8');
assert.equal(direct('exactMeal.toString()').replace(/^ +/gm,''),phoneHTML.slice(phoneHTML.indexOf('function exactMeal(text)'),phoneHTML.indexOf('let state=null')).trim().replace(/^ +/gm,''));
direct(String.raw`
  db.targets=[2400,2000,120];
  db.days={};db.weights={};db.h=[];db.wu=[];db.chat=[];
  session=false;online=db.ai=true;provider='openrouter';
  let coachCalls=[];
  fetch=async(path,opts)=>{coachCalls.push([path,JSON.parse(opts.body)]);return {ok:true,json:async()=>({reply:"**Try this** <b>safe</b>"})}};
  $("photo").removeAttribute=()=>{};
  transcript.insertAdjacentHTML=()=>{};
  const sendText=async t=>{$("msg").value=t;await $("composer").onsubmit({preventDefault(){}})};
  for(const t of ["75.25kg","weighed 75.25","weigh-in 75.25 kg","my weight is 75.25","BW: 75.25","75,25 kg","I weighed in at 75.25 kg this morning"])
    assert.equal(directLog(t)?.weight,75.25,t);
  for(const t of ["Should I weigh 75kg?","75 kg bench","my goal is 75kg","I might do a workout","Don't log my workout","I did not do CrossFit","Did I run","I did a run, how should I recover?","should I eat lunch 620/40","is 620/40 enough?", "Do not log lunch 620/40", "12/10","tomorrow 82kg","75kg 5 reps","I did yesterday's WOD"])
    assert(!directLog(t),t);
  assert(directLog("2027-02-31 70kg").error);
  assert.equal(directLog("workout: bench 3x5 at 70kg").weight,undefined);
  assert.equal(directLog("Completed a 5 km run").log,"Completed a 5 km run");
  assert.equal(directLog("Yesterday 72.45kg").k,plus(today(),-1));
  assert.equal(directLog("breakfast 500 kcal 30g protein 55g carbs 10g fat").meal.carbs,55);
  assert.match(bubbles([{text:"**Bold** + **More** <img src=x>"}]),/<strong>Bold<\/strong> \+ <strong>More<\/strong> &#60;img/);
  assert(!bubbles([{text:"**<script>**",user:true}]).includes("<strong>"));
`);
await direct(`(async()=>{
  await sendText("75.25 kg");assert.equal(db.weights[day],75.25);
  await sendText("75.25 kg");assert.match(db.chat.at(-1).text,/already logged/);
  await sendText("weight 74.25");assert.equal(db.weights[day],75.25);
  $("choice0").onclick();assert.equal(db.weights[day],74.25);
  undoEntry();assert.equal(db.weights[day],75.25);
  await sendText("Lunch 620/40");assert.equal(D().meals.length,1);assert.equal(D().meals[0].est,false);
  await sendText("Lunch 620/40");assert.equal(D().meals.length,1);
  $("choice1").onclick();
  await sendText("Completed a 5 km run");assert.equal(D().actual,"Run");assert.equal(D().classLogged,false);undoEntry();
  await sendText("did CrossFit");assert.equal(D().classLogged,true);undoEntry();
  await sendText("Workout: bench 3x5 at 70kg");assert.equal(D().status,"Done");assert.equal(D().note,"bench 3x5 at 70kg");
  assert.equal(D().classLogged,false);
  assert.equal(db.weights[day],75.25);
  await sendText("did CrossFit");assert.equal(D().note,"bench 3x5 at 70kg");
  $("choice1").onclick();
  await sendText("yesterday 72.45 kg");assert.equal(db.weights[plus(today(),-1)],72.45);
  assert.equal(coachCalls.length,0);
  assert(db.chat.every(m=>m.local));
  await sendText("Lunch: a chicken sandwich");
  assert.equal(coachCalls.length,1);assert.equal(coachCalls[0][0],"/coach");
  assert(!coachCalls[0][1].summary.hevy);assert(!coachCalls[0][1].summary.profile);
  await sendText("How should I train this week?");
  assert.equal(coachCalls.length,2);
  assert(coachCalls[1][1].summary.weeklyWorkingSets);
  assert(!coachCalls[1][1].summary.chat.some(m=>m.text==="Lunch 620/40"));
  assert.match(db.chat.at(-1).text,/Try this/);
})()`);
console.log("Chat fast path, precision, duplicate checks, undo, safe bold, compact meals and coaching fallback passed");

for(const shortcut of [device("/chat/"), device("/manage/","#log")]){
  assert.equal(shortcut('$("workspace").hidden'),false);
  assert.equal(shortcut('$("toolsHome").hidden'),true);
}
assert.equal(device("/manage/")('$("toolsHome").hidden'),false);
const appLink=JSON.parse(readFileSync(new URL("./public/chat/app.webmanifest",import.meta.url)));
assert.equal(appLink.start_url,"/chat/");
assert.equal(appLink.id,"/chat/");
console.log("Chat home screen, legacy shortcut and separate settings launch passed");
const fastWorkout=device("/chat/");
await new Promise(r=>setImmediate(r));
fastWorkout(`
  db.h=[];db.wu=[];db.days={};db.targets=[2100,1900,100];session=false;
  const typed="I completed a bench press workout. I did 4 sets of 8 reps at 40 kilograms";
  saveDirect(directLog(typed));
  assert.match(D().note,/4 × 8 @ 40 kg/);
  assert(!D().note.includes("I did"));
  const prior=plus(day,-1);
  db.days[prior]={sessions:[{attendance:"confirmed",type:"Gym",note:"raw chat narrative without useful data ".repeat(12),
     movements:[{name:"Squat",sets:3,reps:5,actual_kg:[60,60,60]}]}]};
  const rows=coachHistory("review my training");
  assert.equal(new Set(rows.map(r=>r.date)).size,rows.length);
  assert.equal(rows.find(x=>x.date===prior).completed[0].results[0],"Squat · 3 × 5 @ 60 kg");
  assert(!JSON.stringify(rows).includes("raw chat narrative"));
  assert(JSON.stringify(coachHistory("original records")).includes("raw chat narrative"));
  assert(D(prior).sessions[0].note.includes("raw chat narrative"));
`);
console.log("Chat shorthand and single dated coaching context passed");
await fastWorkout(`(async()=>{
  db.h=[{date:day,title:"Upper",id:"lift-a",ex:[["Cable row",[[30,8],[30,8],[30,8]]]]}];
  db.days[day]={meals:[]};
  recordEntry(day,{log:"I did 3 sets of 8 reps at 30 kg. Last set RPE 8"},"Added note");
  assert.equal(workoutDay(day).completed.length,1);
  assert.equal(D().classLogged,false);
  assert.match(workoutDay(day).completed[0].results.join(" "),/RPE 8/);
  db.days={};db.h=[];db.ai=online=true;provider="openrouter";session=false;
  fetch=async(path,opts)=>({ok:true,json:async()=>({reply:"Noted",log:"I completed a row workout. I did 3 sets of 9 reps at 25 kilograms"})});
  await ask("I did some rows and would like to log them");
  assert.match(D().note,/3 × 9 @ 25 kg/);
  assert.equal(D().classLogged,false);
})()`);
console.log("Imported workout note stays linked and model log uses compact notation");
