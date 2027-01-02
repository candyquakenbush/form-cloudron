// SPDX-License-Identifier: AGPL-3.0-only
import {briefNote,estimatedTime,performanceNotes,programmeText} from "./workouts.mjs";
import {completed,weightTrend,recommend,describe} from "./diary-view.mjs";
import {planSchema,readPlan,editPlan} from "./plans.mjs";
import { randomBytes, timingSafeEqual, createHash, createHmac } from "node:crypto";
import { weeklyOverview, reviewedDay } from "./overview.mjs";
import { syncHevy } from "./hevy.mjs";
import { cleanSource } from "./nutrition.mjs";
import { handler, calculateMeal } from "./api.mjs";

export function createApp(env, store, feed, remote = fetch) {
  const origin = env.FORM_ORIGIN;
  if (
    !origin ||
    new URL(origin).origin !== origin ||
    !origin.startsWith("https://") ||
    !env.FORM_ACCESS ||
    env.FORM_ACCESS.length < 32
  )
    throw Error("Set HTTPS origin and a random 32+ character access code.");
  const api = handler(env, remote);
  const uploadKey = createHmac("sha256", env.FORM_ACCESS)
    .update("wodboard-write-v1:" + origin)
    .digest("hex");
  let uploads = Promise.resolve();
  const hash = (s) => createHash("sha256").update(s).digest();
  const equal = (a, b) => timingSafeEqual(hash(a), hash(b));
  const sign = (expires) =>
    expires +
    "." +
    createHmac("sha256", env.FORM_ACCESS)
      .update(origin + expires)
      .digest("hex");
  let failures = [],
    queue = Promise.resolve();
  return async (req, res) => {
    const path = req.url;
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    );
    function send(status, value) {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(value));
    }
    async function json(max) {
      let raw = "";
      req.setEncoding("utf8");
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > max) throw Error();
      }
      return JSON.parse(raw);
    }
    try {
      if (path === "/healthz") return send(200, { ok: true });
      if (path === "/diary-plugin" && req.method === "POST" && env.pluginStore) {
        const key=req.headers.authorization?.match(/^Bearer ([0-9a-f]{64})$/)?.[1];
        if (!key || req.headers.origin || req.headers.host!==new URL(origin).host ||
            !equal(hash(key).toString("hex"),await env.pluginStore.get("chat-link")||""))
          return send(401,{});
        const {name,args}=await json(24000);
        if (["weekly_sets", "daily_meals", "change_meal"].includes(name))
          return send(200, await diaryTool(store,name,args,london(),feed));
        const scope = await env.pluginStore.get("coach-link");
        if (!scope || !equal(hash(key).toString("hex"), scope)) {
          if (name !== "fitness_dashboard") return send(403,{});
          // Basic links can see only the two projections already authorised.
          return send(200, await diaryTool(store, "basic_dashboard", args, london()));
        }
        if(name==="change_plan" && await env.pluginStore.get("plan-link")!==scope)return send(403,{});
        if(name==="change_workout" && await env.pluginStore.get("workout-link")!==scope)return send(403,{});
        const result=await diaryTool(store,name,args,london(),feed);
        if(name==="coach_brief"||name==="weekly_plan")
          result.canEditPlan=!result.paused&&await env.pluginStore.get("plan-link")===scope;
        return send(200,result);
      }
      if (path === "/wodboard" && req.method === "POST") {
        if (
          req.headers.host !== new URL(origin).host ||
          req.headers["content-type"] !== "application/json" ||
          !equal(req.headers.authorization || "", "Bearer " + uploadKey)
        )
          return send(403, {});
        const days = await json(200000)
          .then((x) => x?.days)
          .catch(() => null);
        if (!Array.isArray(days) || !days.length || days.length > 7)
          return send(400, {});
        const additions = {};
        for (const d of days) {
          if (
            typeof d?.key !== "string" ||
            !/^20[0-9]{2}-[0-9]{2}-[0-9]{2}$/.test(d.key) ||
            !(Math.abs(Date.parse(d.key) - Date.now()) < 9 * 86400000) ||
            new Date(d.key).toISOString().slice(0, 10) !== d.key ||
            additions[d.key] ||
            typeof d.text !== "string" ||
            !d.text.trim() ||
            d.text.length > 20000 ||
            typeof d.type !== "string" ||
            !d.type.trim() ||
            d.type.length > 100
          )
            return send(400, {});
          additions[d.key] = { type: d.type, text: d.text };
        }
        const pending = uploads.then(async () => {
          const prev = await feed.read();
          const programme = { ...prev?.data.programme, ...additions };
          // Keep the running order for history once the full coaching notes expire.
          for (const k of Object.keys(programme)){
            const age=(Date.now()-Date.parse(k))/86400000;
            if(age>365)delete programme[k];
            else if(age>28&&!programme[k].summary){
              const {type,text}=programme[k];
              programme[k]={type,text:programmeText(text),summary:true};
            }
          }
          await feed.write(
            { programme, updated: Date.now(), count: days.length },
            prev?.tag ?? null,
          );
        });
        uploads = pending.catch(() => {});
        await pending;
        return send(200, { accepted: days.length });
      }
      if (
        req.headers.host !== new URL(origin).host ||
        req.headers["sec-fetch-site"] === "cross-site" ||
        (req.method !== "GET" &&
          (req.headers.origin !== origin ||
            req.headers["content-type"] !== "application/json"))
      )
        return send(403, {});
      const cookie = (value, ttl) =>
        res.setHeader(
          "Set-Cookie",
          "__Host-form=" +
            value +
            "; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=" +
            ttl,
        );
      if (path === "/login" && req.method === "POST") {
        failures = failures.filter((t) => Date.now() - t < 60000);
        if (failures.length >= 10)
          return send(429, { error: "Wait a minute before trying again." });
        const { code } = await json(1024);
        if (
          typeof code !== "string" ||
          !(env.passwordVerifier
            ? equal(hash(code).toString("hex"), env.passwordVerifier)
            : equal(code, env.FORM_ACCESS))
        ) {
          failures.push(Date.now());
          return send(401, {
            error: env.passwordVerifier
              ? "Check your password."
              : "Check your Tits access code.",
          });
        }
        cookie(sign(Date.now() + 30 * 86400000), 2592000);
        return send(200, { ok: true });
      }
      const token =
          req.headers.cookie?.match(/(?:^|; *)__Host-form=([^;]+)/)?.[1] || "",
        expiry = Number(token.split(".")[0]);
      if (!expiry || expiry <= Date.now() || !equal(token, sign(expiry)))
        return send(401, { error: "Connect to Tits again." });
      if (path === "/quick-meal" && ["GET","POST"].includes(req.method)) {
        const input=req.method==="POST"?await json(24000):undefined;
        const result=await quickMeal(store,input,london());
        return send(200,{...result,meals:result.meals.map(({position,title,cal,pro,source})=>({position,title,cal,pro,source:cleanSource(source)})),
          openrouter:!!(env.OPENROUTER_API_KEY&&env.OPENROUTER_MODEL)});
      }
      if (path === "/dashboard" && req.method === "GET") {
        const view = await diaryTool(store, "fitness_dashboard", { date: req.date ?? undefined }, london(), feed);
        return send(200, { ...view, hevyEnabled: !!env.HEVY_API_KEY });
      }
      if (path === "/sync-hevy" && req.method === "POST" && env.HEVY_API_KEY) {
        return send(200, await syncHevy(env.HEVY_API_KEY, store, remote));
      }
      if (path === "/hevy-push" && env.pluginStore && env.HEVY_API_KEY && req.method === "POST") {
        const {action} = await json(256);
        const db = env.pluginStore;
        if (action === "enable") {
          const secret = randomBytes(32).toString("hex");
          await db.put("hevy-push", {digest: hash(secret).toString("hex")});
          return send(200, {secret});
        }
        if (action === "disable") {
          await db.delete("hevy-push");
          return send(200, {enabled:false});
        }
        if (action !== "status") return send(400, {});
        const config = await db.get("hevy-push");
        return send(200, {enabled:!!config, received:config?.received, checked:config?.checked, failed:config?.failed});
      }
      if(path==="/diary-link" && env.pluginStore){
        const linked=await env.pluginStore.get("chat-link");
        const access=async()=>({connected:!!linked,planning:!!linked&&linked===await env.pluginStore.get("plan-link"),coach:!!linked&&linked===await env.pluginStore.get("coach-link"),workouts:!!linked&&linked===await env.pluginStore.get("workout-link")});
        if(req.method==="GET")return send(200,await access());
        if(req.method==="POST"){
          const {fingerprint,coach,workouts,planning}=await json(256);
          if(typeof planning==="boolean"){
            if(!linked||!(await access()).coach)return send(409,{});
            if(planning)await env.pluginStore.put("plan-link",linked);
            else await env.pluginStore.delete("plan-link");
            return send(200,await access());
          }
          if(typeof workouts==="boolean"){
            if(!linked||!(await access()).coach)return send(409,{});
            if(workouts)await env.pluginStore.put("workout-link",linked);
            else await env.pluginStore.delete("workout-link");
            return send(200,await access());
          }
          if(typeof coach==="boolean"){
            if(!linked)return send(409,{});
            if(coach)await env.pluginStore.put("coach-link",linked);
            else {await env.pluginStore.delete("plan-link");await env.pluginStore.delete("coach-link");await env.pluginStore.delete("workout-link")}
            return send(200,{connected:true,coach});
          }
          if(fingerprint!==null && (typeof fingerprint!=="string"||!/^[a-f0-9]{64}$/.test(fingerprint)))return send(400,{});
          await env.pluginStore.delete("plan-link");await env.pluginStore.delete("coach-link");
          await env.pluginStore.delete("workout-link");
          if(fingerprint===null)await env.pluginStore.delete("chat-link");
          else if(typeof fingerprint==="string"&&/^[a-f0-9]{64}$/.test(fingerprint))
            await env.pluginStore.put("chat-link",fingerprint);
          else return send(400,{});
          return send(200,{connected:!!fingerprint});
        }
      }
      if (path === "/wodboard/pair" && req.method === "POST")
        return send(200, { uploadKey });
      if (path === "/wodboard" && req.method === "GET")
        return send(200, (await feed.read())?.data || { programme: {} });
      if (path === "/logout" && req.method === "POST") {
        cookie("", 0);
        return send(200, {});
      }
      if (path === "/records" && req.method === "GET")
        return send(200, await store.read());
      if (path === "/records" && req.method === "PUT") {
        const { data, tag } = await json(6000000);
        const pending = queue.then(async () => {
          const existing = await store.read();
          if ((existing?.tag ?? null) !== tag)
            throw Object.assign(Error("Changes detected on another device."), {
              status: 409,
            });
          // Older diary clients predate weekly plans. Only a plan operation
          // can remove a week by archiving it.
          if(existing?.data?.trainingPlans && data && !data.trainingPlans)
            data.trainingPlans=existing.data.trainingPlans;
          return store.write(data, tag);
        });
        queue = pending.catch(() => {});
        return send(200, await pending);
      }
      if (["/coach", "/hevy", "/capabilities"].includes(path))
        return await api(req, res);
      send(404, {});
    } catch (e) {
      send(e.status || 502, {
        error: e.status
          ? e.message
          : "Connection failed. Check server settings.",
      });
    }
  };
}

// The phone shortcut only supplies a draft. A signed-in same-origin request
// confirms the entry. Never return the full diary or accept a provider key.
async function quickMeal(store, input, today) {
  const reject = (status,message)=>{ throw Object.assign(Error(message),{status}) };
  let diary=store;
  if (input !== undefined) {
    if(!input || input.date!==today)reject(409,"The day has changed. Check today's log.");
    if(input.action==="undo"){
      return diaryTool(store,"change_meal",{action:"bin",date:today,position:input.position,revision:input.revision},today);
    }
    const {title,cal,pro,carbs,fat,ingredients}=input.meal||{};
    const grams=v=>Number.isFinite(v)&&v>=0&&v<=2000;
    if(input.action!=="add" || typeof title!=="string" || !title.trim() || title.length>160 ||
       !Number.isInteger(cal)||cal<0||cal>20000||!grams(pro)||!(carbs==null||grams(carbs))||
       !(fat==null||grams(fat))||typeof input.estimate!=="boolean") reject(400,"Check the meal and amounts.");
    const record=await store.read();
    if(!record||input.revision!==record.tag)reject(409,"Your diary changed. Review today's meals before saving.");
    const day=record.data.days[today]??={meals:[]};
    const meals=day.meals??=[];
    const meal={title:title.trim(),cal,pro,est:input.estimate};
    if(carbs!=null)meal.carbs=carbs;
    if(fat!=null)meal.fat=fat;
    if(ingredients!=null){
      const item=calculateMeal({title:meal.title,ingredients});
      if(!input.estimate||!item||item.cal!==cal||item.pro!==pro||item.carbs!==meal.carbs||item.fat!==meal.fat)
        reject(400,"Check the ingredient totals.");
      meal.ingredients=item.ingredients;
    }
    if(input.estimate&&ingredients&&input.meal.source){
      const source=cleanSource(input.meal.source);
      if(!source)reject(400,"Check the nutrition source.");
      meal.source=source;
      meal.est=!source.verified||source.partial;
    }
    if(input.repeat!==true&&meals.some(m=>m.cal===cal&&m.pro===pro))
      reject(409,"These amounts already appear today. Check before adding another.");
    meals.push(meal);
    const {tag}=await store.write(record.data,record.tag);
    diary={read:async()=>({data:record.data,tag})};
  }
  return diaryTool(diary,"daily_meals",{date:today},today);
}

const ukDate = new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/London"});
const london = () => ukDate.format(new Date());
function week(k) {
    const start=new Date(k+"T12:00:00Z");
    start.setUTCDate(start.getUTCDate()-start.getUTCDay());
    return Array.from({length:7},(_,i)=>new Date(+start+86400000*i).toISOString().slice(0,10));
}
function trainingIndex(db, start, end) {
  const hevy = new Map(), wurq = new Map();
  for (const w of db.h || []) {
    if (w.date < start || w.date > end) continue;
    if (!hevy.has(w.date)) hevy.set(w.date, []);
    hevy.get(w.date).push(w);
  }
  for (const w of db.wu || [])
    if (w.date >= start && w.date <= end && !wurq.has(w.date)) wurq.set(w.date, w);
  return { hevy, wurq };
}
function setSnapshot(db,day,now,index){
      function boardSummary(k) {
        return (db.days[k]?.neon || []).map(([type,parts])=>
          (type==="-"?"CrossFit":type)+" · "+parts.map(p=>p.join(" ")).join(" · ")).join("\n");
      }
      const muscles = [
        ["Lats", 8, 12, "Highest", "Lat pulldown"],
        ["Side delts", 6, 10, "Very high", "Lateral raise"],
        ["Chest", 8, 12, "High · upper chest first", "Incline press"],
        ["Upper/mid-back", 4, 8, "Supporting", "Chest-supported row"],
        ["Biceps", 2, 5, "Secondary · direct", "Curl"],
        ["Triceps", 0, 4, "Secondary · direct", ""],
        ["Upper traps", 0, 0, "No extra work", ""],
      ];
      function dynamicPull(label) {
        return (
          /\b(?:kip(?:ping|ped)?|butterfly)\b/i.test(label) &&
          /pull[ -]?up|chin[ -]?up|chest[ -]to[ -]bar|\b(?:c2b|ctb|pu)s?\b/i.test(
            label,
          )
        );
      }
      function muscleFor(label) {
        if (dynamicPull(label)) return -1;
        const s = label.toLowerCase().replace(/[-_]/g, " ");
        if (
          /warm ?up|kipping|butterfly pull|muscle up|upright row|rower|rowing|calorie|ski erg|high pull|clean|jerk|thruster|snatch|reverse curl|leg curl|hamstring|wrist|rear delt raise|push press|shoulder press|overhead press|handstand/.test(
            s,
          )
        )
          return -1;
        if (/shrug/.test(s)) return 6;
        if (/tricep|push ?down|skull ?crusher/.test(s)) return 5;
        if (/\bcurls?\b/.test(s)) return 4;
        if (/(?:lateral|side) raises?/.test(s)) return 1;
        if (
          /pull ?down|pull ?up|chin ?up|pull ?over|lat (?:biased )?row/.test(s)
        )
          return 0;
        if (/face pull|reverse (?:pec|fl[yie])|rear delt fly|\brows?\b/.test(s))
          return 3;
        if (
          /\bbench(?:ing)?\b(?!.*(?:row|squat))|chest press|incline.*press|(?:flat db|flat dumbbell) press|pec deck|chest fl|cable (?:fl|cross)|push ?ups?|\bdips?\b/.test(
            s,
          )
        )
          return 2;
        return -1;
      }
      function noteSets(note, add) {
        for (const line of String(note || "").split(/[,;·\n]+/)) {
          if (
            /\d+\s*[×x]\s*\d+(?:[.,]\d+)?\s*(?:kg|lb)|amrap|emom|round|circuit|metcon|skipp|planned|prescribed|target|tomorrow|didn.t|instead|not |no |failed|warm.?up|swapped|substituted|replaced|scaled from/i.test(
              line,
            )
          )
            continue;
          const matches = [
            ...line.matchAll(
              /\b(\d{1,2})\s*(?:sets?\b|[×x]\s*\d+\b)|×\s*(\d{1,2})\s*$/gi,
            ),
          ];
          if (matches.length !== 1) continue;
          if (matches[0][2] && /\d\s*×/.test(line)) continue;
          const n = Number(matches[0][1] || matches[0][2]);
          if (n > 0 && n <= 20) add(line.trim(), n);
        }
      }
      function daySets(k) {
        const {day:d,workouts} = reviewedDay(db.days[k]||{},index.hevy.get(k) || []),
          labels = [],
          sums = muscles.map(() => [0, 0, 0]);
        function add(source, label, n) {
          const i = muscleFor(label);
          if (!n) return;
          if (i >= 0) sums[i][source] += n;
          labels.push(label);
        }
        const seen = new Set();
        for (const w of workouts) {
          const id = w.id || JSON.stringify([w.title, w.ex]);
          if (seen.has(id)) continue;
          seen.add(id);
          for (const [label, sets] of w.ex)
            add(0, label, sets.filter((x) => Number(x[1]) > 0).length);
        }
        const logged = d.status === "Done" || !!d.neon?.length,
          result = index.wurq.get(k);
        const imported=muscles.map(()=>0);
        for(const [,parts] of d.neon||[]){
          for(const [label,score] of parts){
            const n=Number(score.match(/^(\d{1,2})\s*[x×]\s*\d+\b/i)?.[1]), i=muscleFor(label);
            if(i>=0&&n>0&&n<=20&&!/imported|warm.?up|failed|skipped|planned|prescribed/i.test(score+" "+label) && !/\b(?:amrap|emom|wod|metcon|rounds?)\b/i.test(label) && !/^\d+\s*[x×]\s*0\b/i.test(score)){
              imported[i]+=n;labels.push(label);
            }
          }
        }
        const [primary,...separate] = (d.note||"").split(/^\s*Separate session:\s*/im);
        const extra = muscles.map(()=>0);
        if (logged) {
          noteSets(primary, (l, n) => add(1, l, n));
          for (const part of separate) noteSets(part,(label,n)=>{
            const i=muscleFor(label);
            if (i>=0) extra[i]+=n;
            labels.push(label);
          });
        }
        for(const x of d.sessions||[]){
          if(x.attendance!=="confirmed"&&!x.import_ref||x.attendance==="absent"||x.confidence==="likely"||x.confidence==="unknown")continue;
          for(const m of x.movements||[]){
            if(!m.name||!m.sets||m.reps===0||m.successful_reps===0||m.confidence&&m.confidence!=="confirmed")continue;
            const i=muscleFor(m.name);
            if(i<0)continue;
            if(x.import_ref)add(x.import_ref.startsWith("hevy:")?0:1,m.name,m.sets);
            else {extra[i]+=m.sets;labels.push(m.name);}
          }
        }
        // An attended programme is never proof of completed sets.
        imported.forEach((n,i)=>sums[i][1]=Math.max(sums[i][1],n));
        const paired =
          !!result &&
          (d.sessions?.some(x=>x.import_ref==="wurq") || d.neon?.length>0 || d.classLogged === true ||
            !!d.note?.trim() ||
            seen.size > 0 ||
            (logged &&
              d.classLogged === undefined &&
              !!d.actual &&
              d.actual !== "WurQ"));
        if (result && !paired) noteSets(result.text, (l, n) => add(2, l, n));
        const kipping = [
          boardSummary(k), logged && d.note,
          logged && d.actual,
          result?.text,
          ...labels,
        ].some((x) => x && dynamicPull(x));

        const automatic = sums.map((row,i) => Math.max(...row)+extra[i]);
        const counts = automatic.map((n, i) =>
          Number.isInteger(d.setTotals?.[i]) &&
          d.setTotals[i] >= 0 &&
          d.setTotals[i] <= 99
            ? d.setTotals[i]
            : n,
        );
        const overlap = sums.some((row) => row.filter(Boolean).length > 1);
        const signature = JSON.stringify([logged, !!result, sums, paired, ...(separate.length||d.sessions?.length?[extra]:[])]);
        const review =
          (logged || !!result || overlap) && d.setReview !== signature;
        return { k, counts, kipping, review };
      }
      function weeklySets(k = day) {
        const dates = week(k),
          days = dates.filter((x) => x <= now).map(daySets);
        const groups = muscles.map(
          ([name, min, max, priority, exercise], i) => {
            const done = days.reduce((n, d) => n + d.counts[i], 0);
            return {
              name,
              min,
              max,
              priority,
              exercise,
              done,
              left: Math.max(0, min - done),
              over: Math.max(0, done - max),
            };
          },
        );
        return {
          start: dates[0],
          end: dates[6],
          groups,
          kippingPullDays: days.filter((d) => d.kipping).map((d) => d.k),
          review: days.filter((x) => x.review).map((x) => x.k),
        };
      }

  return weeklySets(day);
}
const workoutSchema = (() => {
  const str = (maxLength=120)=>({type:"string",minLength:1,maxLength});
  const choice = (...values)=>({type:"string",enum:values});
  const num = (maximum,minimum=0,type="integer")=>({type,minimum,maximum});
  const count=num(10000), kg=num(1000,0,"number"), seconds=num(86400,0,"number");
  const list = items=>({type:"array",items,minItems:1,maxItems:60});
  const obj = (properties,required=[])=>({type:"object",properties,required,additionalProperties:false});
  const confidence=choice("confirmed","likely","unknown");
  const move=obj({
    name:{...str(),description:"Performed movement only. Use prescribed_name for a substitution or planned movement."},
    prescribed_name:str(),prescribed_kg:kg,actual_kg:list(kg),
    sets:num(99,1),reps:count,successful_reps:count,failed_attempts:count,
    linked_reps:count,largest_unbroken:count,practice:{type:"boolean"},
    conditioning:{type:"boolean"},confidence,notes:str(500)
  });
  return obj({
    type:str(),neon_date:{type:"string",pattern:"^20[0-9]{2}-[0-9]{2}-[0-9]{2}$"},
    import_ref:{...str(300),description:"Exact import_refs entry from training_history. One overlay per source."},
    attendance:choice("confirmed","unknown","absent"),standard:choice("rx","scaled","modified","unknown"),
    benchmark:str(),conditioning:choice("aerobic","mixed","high_intensity"),
    rounds:count,additional_reps:count,elapsed_seconds:seconds,time_estimated:{type:"boolean",description:"True if the reported finish time is approximate. Independent of attendance."},active_seconds:seconds,
    rest_seconds:list(seconds),effort:str(),rpe:num(10,0,"number"),movements:list(move),
    notes:str(1800),source:str(),confidence
  });
})();
function validWorkout(value,rule=workoutSchema) {
  if(rule.enum)return rule.enum.includes(value);
  switch(rule.type){
    case "object": return !!value && typeof value==="object" && !Array.isArray(value) &&
      Object.keys(value).length>0 && Object.entries(value).every(([key,v])=>
        Object.hasOwn(rule.properties,key) && validWorkout(v,rule.properties[key]));
    case "array": return Array.isArray(value)&&value.length>=1&&value.length<=rule.maxItems&&value.every(x=>validWorkout(x,rule.items));
    case "string": return typeof value==="string" && !!value.trim() &&
      (!rule.pattern||new RegExp(rule.pattern).test(value)) && (!rule.maxLength||value.length<=rule.maxLength);
    case "boolean": return typeof value==="boolean";
    default: return (rule.type==="integer"?Number.isInteger(value):Number.isFinite(value)) &&
      value>=rule.minimum&&value<=rule.maximum;
  }
}
function importRefs(d,workouts,report) {
  const refs=[...workouts.map(w=>"hevy:"+(w.id||w.title)),...(d.neon||[]).map(([title])=>"neon:"+title)];
  if(report)refs.push("wurq");
  if(d.note||d.performed||d.classLogged)refs.push("diary");
  return refs.filter(r=>refs.indexOf(r)===refs.lastIndexOf(r));
}
function changeSession(db,d,k,a,refs,fail){
  const sessions=d.sessions??=[],i=sessions.findIndex(x=>x.id===a.session_id);
  if(a.action==="add" ? a.session_id!=null : i<0)fail(409);
  const old=sessions[i];
  if(a.action==="bin"){
    if(a.session||a.note!=null)fail();
    (db.bin??=[]).unshift({kind:"Session",k,value:old,i,label:old.note||old.type||"Workout"});
    sessions.splice(i,1);
  }else{
    const x=a.session;
    if(!validWorkout(x)||JSON.stringify(x).length>16000||a.note!=null&&(typeof a.note!=="string"||a.note.length>1800))fail();
    if(x.time_estimated!=null&&x.elapsed_seconds==null)fail();
    if(x.active_seconds>x.elapsed_seconds || x.neon_date && (!Number.isFinite(Date.parse(x.neon_date))||
      new Date(x.neon_date).toISOString().slice(0,10)!==x.neon_date))fail();
    for(const m of x.movements||[]){
      if(!m.name&&!m.prescribed_name || m.linked_reps>m.successful_reps || m.largest_unbroken>m.successful_reps ||
         m.linked_reps>m.largest_unbroken)fail();
    }
    if(a.distinct_session!=null&&typeof a.distinct_session!=="boolean")fail();
    const ref=x.import_ref;
    if(ref && (!refs.includes(ref)||sessions.some(s=>s!==old&&s.import_ref===ref)))fail(409);
    if(old?.import_ref&&old.import_ref!==ref)fail(409);
    if(!old&&ref==="wurq"&&refs.some(r=>r!=="wurq"))fail(409);
    if(!old&&!ref&&(sessions.length||refs.length||d.neon?.length)&&a.distinct_session!==true)fail(409);
    if(!old&&sessions.length>=20)fail();
    const entry={...x,id:old?.id||crypto.randomUUID(),note:a.note??old?.note};
    // Keep the source once. A verbatim replay in the coach's notes adds no evidence.
    if(entry.notes&&entry.note?.trim()===entry.notes.trim())delete entry.notes;
    if(entry.notes)entry.notes=performanceNotes(entry.notes);
    if(estimatedTime(entry))entry.time_estimated=true;
    if(entry.movements)entry.movements=entry.movements.map(m=>{
      if(!m.notes||m.notes.trim()!==entry.note?.trim())return m;
      const {notes,...fields}=m;
      return fields;
    });
    if(old?.original_note||old?.note&&old.note!==entry.note)entry.original_note=old.original_note||old.note;
    if(old)sessions[i]=entry;
    else sessions.push(entry);
  }
  delete d.setReview;
  return old?.id||sessions.at(-1).id;
}

export async function diaryTool(store,name,a,now=london(),feed){
  const fail=(status=400)=>{throw Object.assign(Error("Diary request refused"),{status})};
  const k=a?.date??now;
  if(!a||typeof k!=="string"||!/^20\d\d-\d\d-\d\d$/.test(k)||
     !Number.isFinite(Date.parse(k))||new Date(k).toISOString().slice(0,10)!==k)fail();
  const writes = name==="change_plan" || name === "change_meal" || name === "change_workout" || name === "update_coaching";
  const record = await (writes || !store.readView ? store.read() : store.readView());
  if(!record)fail(409);
  const db=record.data;
  const shift=(end,n)=>new Date(Date.parse(end)+86400000*n).toISOString().slice(0,10);
  const days=a.days??(name==="weight_history"?90:7);
  // Build the index only when needed. An earlier selection still needs the
  // whole week for set counts, while its training history stops at that date.
  let index;
  function training() {
    if (index) return index;
    if (name === "training_history" || name === "hevy_progress") {
      const span = name === "hevy_progress" ? 366 : days;
      return index = trainingIndex(db, shift(k, 1-span), k);
    }
    const last = name === "coach_brief" && k > now ? now : k;
    return index = trainingIndex(db, ["fitness_dashboard","coach_brief","neon_week"].includes(name) ? "" : shift(last,-6), week(k)[6]);
  }
  if(name==="weekly_sets")return setSnapshot(db,k,now,training());
  const profile=revision=>({
    revision,today:now,profile:typeof db.profile==="string"?db.profile:"",
    targets:{training_kcal:db.targets[0],rest_kcal:db.targets[1],protein_g:db.targets[2]},
    paused:!!db.pauseMemory,notes:db.pauseMemory?[]:(db.notes||[]).map((text,i)=>({position:i+1,text}))
  });
  if(name==="update_coaching"){
    if(a.revision!==record.tag)fail(409);
    if(db.pauseMemory)fail(403);
    if(a.action==="targets"){
      const vals=[a.training_kcal,a.rest_kcal,a.protein_g];
      if(!vals.every(v=>Number.isInteger(v)&&v>0&&v<=20000)||vals[2]>1000)fail();
      db.targets=vals;
    }else{
      const notes=db.notes??=[], i=a.position-1;
      if(!["add","replace","forget"].includes(a.action))fail();
      if(a.action==="add"?a.position!=null:!Number.isInteger(a.position)||!notes[i]||notes[i]!==a.previous)fail(409);
      if(a.action==="forget")notes.splice(i,1);
      else{
        const text=typeof a.text==="string"?a.text.trim():"";
        if(!text||text.length>400||/[\r\n]/.test(text))fail();
        if(notes.some(n=>n.toLowerCase()===text.toLowerCase()))fail(409);
        if(a.action==="add"){if(notes.length>=20)fail(409);notes.push(text)}
        else notes[i]=text;
      }
    }
    return profile((await store.write(db,record.tag)).tag);
  }
  if(name==="coaching_profile")return profile(record.tag);
  const inRange=(date,start,end)=>date>=start&&date<=end;
  const compact = name === "fitness_dashboard" && a.compact === true;
  let published;
  const programmeFor=date=>db.wods?.[date]||published?.[date];
  const history=(start,end)=>{
    const {hevy: byDay, wurq: reports} = training();
    const keys = [];
    for (let d = end > now ? now : end; d >= start; d = shift(d,-1)) {
      if (db.days[d] || byDay.has(d) || reports.has(d)) keys.push(d);
    }
    return keys.flatMap(date=>{
      const d=db.days[date]||{}, seen=new Set(), hevy=[];
      for(const h of byDay.get(date) || []){
        const id=h.id||JSON.stringify([h.title,h.ex]);
        if(seen.has(id))continue;
        seen.add(id);hevy.push(compact ? h.title : {title:h.title,exercises:h.ex.map(([name,sets])=>({name,kg_reps:sets}))});
      }
      const wurq=reports.get(date)?.text;
      // Normalise old generated annotations on read. Leave the original user
      // report and stored session intact, including the underlying revision.
      const sessions=d.sessions?.length?d.sessions.map(x=>({
        ...x,...(x.notes?{notes:performanceNotes(x.notes)}:{}),
        ...(estimatedTime(x)?{time_estimated:true}:{})
      })):undefined;
      if(!sessions&&!hevy.length&&!wurq&&!d.neon?.length&&!d.classLogged&&!d.performed&&!d.note&&d.status!=="Done")return [];
      const view=completed(d,byDay.get(date)||[],wurq,programmeFor(date),programmeFor);
      // Full inputs remain available via training_history and editor search.
      for(const row of view.completed)delete row.details;
      if (compact) return [{date,hevy,completed:view.completed,issues:view.issues,classLogged:!!d.classLogged,results:(d.neon||[]).map(([c])=>c),
        sessions:sessions?.map(({id,type,standard,benchmark})=>({id,type,standard,benchmark})),workout:d.actual,note:view.completed.length?undefined:briefNote(view.training_note),hasWurQ:!!wurq}];
      if(name==="coach_brief"&&view.completed.length){
        return [{date,completed:view.completed,issues:view.issues,reported_loads:view.reported_loads,
          sessions:sessions?.map(({note,original_note,...facts})=>facts),
          wurq_report:wurq&&briefNote(wurq,300)}];
      }
      return [{date,hevy,sessions,import_refs:importRefs(d,byDay.get(date)||[],wurq),neon_results:d.neon||[],class_logged:!!d.classLogged,
        completed_programme:d.performed?.text,...view,original_note:name==="training_history"&&view.training_note!==d.note?d.note:undefined,workout:d.actual,wurq_report:wurq}];
    });
  };

  if(!Number.isInteger(days)||days<1||days>(name==="weight_history"?366:31))fail();
  const start=shift(k,1-days);
  if(name==="training_history"||name==="change_workout")
    published=(await (feed?.readView?feed.readView():feed?.read()))?.data?.programme;
  if(name==="training_history")return {start,end:k,training:history(start,k),revision:record.tag};
  if(name==="weight_history"){
    const weights=Object.entries(db.weights||{}).filter(([date,kg])=>inRange(date,start,k)&&Number.isFinite(kg)&&kg>0)
      .sort(([a],[b])=>b.localeCompare(a)).map(([date,kg])=>({date,kg}));
    return {start,end:k,weights};
  }
  if(name==="hevy_progress"){
    const term=typeof a.exercise==="string"?a.exercise.trim().toLowerCase():"";
    if(!term||term.length>100)fail();
    const sessions=history(shift(k,-365),k).flatMap(d=>d.hevy.flatMap(w=>w.exercises
      .filter(e=>e.name.toLowerCase().includes(term)).map(e=>({date:d.date,...e}))));
    return {through:k,sessions:sessions.slice(0,20),more:sessions.length>20};
  }
  if(name==="change_workout"){
    if(!a.date||k>now||!["add","replace","bin"].includes(a.action))fail();
    if(record.tag!==a.revision)fail(409);
    const d=db.days[k]??={meals:[]};
    if(a.session!=null||a.session_id!=null){
      const ix=training();
      const session_id=changeSession(db,d,k,a,importRefs(d,ix.hevy.get(k)||[],ix.wurq.has(k)),fail);
      if(a.action!=="bin"&&a.session?.import_ref&&reviewedDay(d,ix.hevy.get(k)||[]).check)fail(409);
      const {tag}=await store.write(db,record.tag);
      return {date:k,revision:tag,action:a.action,session_id,training:history(k,k),sets:setSnapshot(db,k,now,ix)};
    }
    if(d.sessions?.some(s=>s.import_ref==="diary")||d.sessions?.length&&a.action==="add")fail(409);
    const keys=["note","actual","classLogged","performed","status","setReview","setTotals","train"];
    const has=!!(d.classLogged||d.performed||d.note);
    if(a.action==="add"?has:!has)fail(409);
    if(a.action==="bin"){
      const value=Object.fromEntries(keys.filter(key=>key in d).map(key=>[key,d[key]]));
      (db.bin??=[]).unshift({kind:"Training",k,value,label:[d.actual,d.note].filter(Boolean).join(" · ")||"Training"});
      for(const key of keys)delete d[key];
    }else{
      if(!["neon","solo","supplement"].includes(a.kind)||typeof (a.note??"")!=="string"||(a.note?.length||0)>1800)fail();
      if(a.kind==="neon"&&d.neon?.length&&!has)fail(409);
      if(a.kind==="supplement" && !(d.neon?.length || training().hevy.has(k) || training().wurq.has(k)))fail(409);
      let source;
      if(a.kind==="neon"){
        source=d.performed||db.wods?.[k]||(await feed?.read())?.data?.programme?.[k];
        if(!source?.text)fail(400);
      }else if(!a.note?.trim())fail();
      if(a.action==="replace" && !!d.performed !== !!source)fail(409);
      d.note=a.note?.trim()||"";
      if(reviewedDay(d,training().hevy.get(k)||[]).check)fail(409);
      d.status="Done";d.classLogged=!!source;
      d.actual=source?.title||source?.type||(source?"CrossFit":a.kind==="supplement"?"Supplement":"Solo gym");
      if(source)d.performed={title:d.actual,text:source.text};
      delete d.train;delete d.setReview;
    }
    const {tag}=await store.write(db,record.tag);
    return {date:k,revision:tag,action:a.action,training:history(k,k),sets:setSnapshot(db,k,now,training())};
  }
  let overview;
  if (name === "basic_dashboard")
    overview = { limited:true, week:setSnapshot(db,k,now,training()) };
  if(name==="weekly_plan"||name==="change_plan"||name==="coach_brief"||name==="neon_week"||name==="fitness_dashboard"){
    const dates = week(k);
    const source =
      (await (feed?.readView ? feed.readView() : feed?.read()))?.data;
    published=source?.programme;
    const classes=Array.from({length:7},(_,i)=>{
      const date=dates[i],w=db.wods?.[date]||source?.programme?.[date];
      return w?{date,type:w.type,title:w.title,text:w.text,
        programme_source:w===published?.[date]?"WodBoard":undefined}:{date,missing:true};
    });
    if(name==="weekly_plan"||name==="change_plan"){
      if(db.pauseMemory)fail(403);
      let revision=record.tag;
      if(name==="change_plan"){
        if(a.revision!==revision)fail(409);
        editPlan(db,classes,a,validWorkout,fail);
        revision=(await store.write(db,revision)).tag;
      }
      return {revision,start:dates[0],today:now,plan:readPlan(db,classes,true)};
    }
    const plan=db.pauseMemory?null:readPlan(db,classes);
    const programme={classes,feed_updated:source?.updated,plan};
    const sets=setSnapshot(db,k,now,training());
    const end=k>now?now:k;
    const weekEnd=dates[6]<now?dates[6]:now;

    const trainingWeek = weeklyOverview(db,dates,now,sets,training(),end,shift,d=>setSnapshot(db,d,now,training()),store.readView ? record.tag : undefined);
    const latest=name==="coach_brief"?history(shift(end,-6),end):null;
    const recent=latest&&end===weekEnd?latest.filter(r=>r.date>=sets.start):history(sets.start,weekEnd);
    recommend(classes,plan,sets,trainingWeek,now,recent,[db.profile,...(db.pauseMemory?[]:db.notes||[])].join(" "));
    if(name==="neon_week")return programme;
    const weight=weightTrend(db,end,shift,name==="fitness_dashboard"&&!compact);
    if(name==="coach_brief"){
      programme.remaining=plan?.entries.filter(e=>e.date>=now&&e.priority!=="Deprioritise"&&
        !recent.some(r=>r.date===e.date&&r.completed.some(x=>e.kind==="neon"?x.class:x.title.toLowerCase()===e.title.toLowerCase()))).map(e=>e.id);
      programme.nextWeek=week(shift(k,7)).flatMap(date=>{
        const c=db.wods?.[date]||published?.[date];
        return c?[{date,title:describe(c)}]:[];
      });
      const periods=[0,7].map(offset=>{
        const dates=Array.from({length:7},(_,i)=>shift(end,-offset-i));
        const logged=dates.filter(d=>db.days[d]?.meals?.length);
        const means=field=>logged.length?Math.round(logged.reduce((sum,d)=>
          sum+db.days[d].meals.reduce((n,m)=>n+m[field],0),0)/logged.length):null;
        const weights=dates.map(d=>db.weights?.[d]).filter(x=>Number.isFinite(x)&&x>0);
        return {end:dates[0],mealDays:logged.length,loggedKcalPerDay:means("cal"),loggedProteinPerDay:means("pro"),
          weighIns:weights.length,meanKg:weights.length?Math.round(weights.reduce((a,b)=>a+b,0)*100/weights.length)/100:null};
      });
      overview={...profile(record.tag),sets,programme,weight,recent:latest,periods,trainingWeek,
        freshness:{lastTrainingInWeek:latest[0]?.date,feed:source?.updated??null,
          lastWeight:Object.keys(db.weights||{}).filter(d=>d<=end && db.weights[d]>0).sort().at(-1)},
        evidence:"programme_source identifies the prescription. Session source identifies performance. time_estimated and ≈ mark estimates. Programme is planned only. Never infer Rx. Check actual results and corrections. Past days with no training are presumed rest until a workout arrives. load.inferredRest is part of load.rest. Today stays open. Inferred rest does not establish recovery. Meal logs may be partial."};
    } else overview={week:sets,today:now,plan,weight,classes:compact?classes.map(({date,title,type,text,description,advice,programme_source})=>({date,programme_source,priority:advice?.priority,summary:description||title||text?.slice(0,90)||type||"Unavailable"})):classes,feedUpdated:source?.updated,recent,
      trainingWeek:compact ? {checks:trainingWeek.checks,gymnastics:trainingWeek.gymnastics,rolling:trainingWeek.rolling,sessions:trainingWeek.sessions,summary:trainingWeek.summary,priorities:trainingWeek.priorities,load:trainingWeek.load,
        development:trainingWeek.development,conditioning:trainingWeek.conditioning,
        coverage:trainingWeek.coverage.map(({name,status})=>({name,status}))} : trainingWeek};
  }
  const day=db.days[k]||{meals:[]},meals=day.meals||[];
  let revision=record.tag;
  if(name==="change_meal"){
    if(!a.date||k>now||!["add","replace","bin"].includes(a.action))fail();
    if(a.revision!==revision)fail(409);
    const i=a.position-1;
    if(a.action==="add"?a.position!=null:!Number.isInteger(a.position)||!meals[i])fail();
    if(a.action==="bin"){
      const value=meals[i];
      (db.bin??=[]).unshift({kind:"Meal",k,value,i,label:value.title+" · "+value.cal+" kcal · "+value.pro+" g protein"});
      meals.splice(i,1);
    }else{
      if(typeof a.title!=="string"||a.title.length>160||!Array.isArray(a.ingredients)||a.ingredients.length>40||
        a.ingredients.some(x=>!x||typeof x.name!=="string"||x.name.length>180||
          ![x.protein_g,x.fat_g,x.carbs_g].every(n=>Number.isFinite(n)&&n>=0&&n<=2000)))fail();
      const meal=calculateMeal({title:a.title.trim(),ingredients:a.ingredients.map(x=>({...x,stated_kcal:x.stated_kcal??null}))});
      if(!meal||meal.cal>20000)fail();
      if(a.action==="add"){
        if(meals.some(m=>m.title.trim().toLowerCase()===meal.title.toLowerCase()||JSON.stringify(m.ingredients)===JSON.stringify(meal.ingredients)))fail(409);
        meals.push(meal);
      }else meals[i]=meal;
    }
    day.meals=meals;
    db.days[k]=day;
    revision=(await store.write(db,revision)).tag;
  }else if(name!=="daily_meals"&&!overview)fail();
  const active=day.train??(day.sessions?.some(s=>s.attendance==="confirmed")||!!day.neon?.length||["Done","Gym","Class"].includes(day.status)||
    (!day.status&&(index ? index.hevy.has(k)||index.wurq.has(k) : db.h?.some(w=>w.date===k)||db.wu?.some(w=>w.date===k))));
  const sum=field=>Math.round(meals.reduce((n,m)=>n+m[field],0)*100)/100;
  const nutrition={date:k,revision,meals:overview ? undefined : meals.map(({title,cal,pro,carbs,fat,ingredients,source},i)=>({position:i+1,title,cal,pro,carbs,fat,ingredients,...(source?{source}: {})})),
    total:{kcal:sum("cal"),protein_g:sum("pro"),carbs_g:meals.every(m=>Number.isFinite(m.carbs))?sum("carbs"):null,fat_g:meals.every(m=>Number.isFinite(m.fat))?sum("fat"):null},
    target:{kcal:db.targets[active?0:1],protein_g:db.targets[2]}};
  if(!overview)return nutrition;
  const {date,total,target}=nutrition;
  if(name==="coach_brief")return {...overview,day:{date,total,target,mealCount:meals.length},asOf:new Date().toISOString()};
  return {...overview,day:{date,total,target,meals:meals.map(({title,cal,pro})=>({title,cal,pro}))},asOf:new Date().toISOString()};
}
