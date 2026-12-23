// SPDX-License-Identifier: AGPL-3.0-only
import { timingSafeEqual, createHash, createHmac } from "node:crypto";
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
        return send(200,await diaryTool(store,name,args));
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
          for (const k of Object.keys(programme))
            if (Date.parse(k) < Date.now() - 28 * 86400000) delete programme[k];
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
      if(path==="/diary-link" && env.pluginStore){
        if(req.method==="GET")return send(200,{connected:!!await env.pluginStore.get("chat-link")});
        if(req.method==="POST"){
          const {fingerprint}=await json(256);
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

const london=()=>new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/London"}).format(new Date());
function setSnapshot(db,day,now){
  const today=()=>now,week=k=>{
    const start=new Date(k+"T12:00:00Z");
    start.setUTCDate(start.getUTCDate()-start.getUTCDay());
    return Array.from({length:7},(_,i)=>new Date(+start+86400000*i).toISOString().slice(0,10));
  };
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
            /\d+\s*[×x]\s*\d+(?:[.,]\d+)?\s*(?:kg|lb)|amrap|emom|round|circuit|metcon|skipp|planned|tomorrow|didn.t|instead|not |no |failed|warm.?up/i.test(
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
        const d = db.days[k] || {},
          lines = [],
          sums = muscles.map(() => [0, 0, 0]);
        function add(source, label, n) {
          const i = muscleFor(label);
          if (!n) return;
          if (i >= 0) sums[i][source] += n;
          lines.push({ source: ["Hevy", "Log", "WurQ"][source], label, n, i });
        }
        const seen = new Set();
        for (const w of db.h.filter((x) => x.date === k)) {
          const id = w.id || JSON.stringify([w.title, w.ex]);
          if (seen.has(id)) continue;
          seen.add(id);
          for (const [label, sets] of w.ex)
            add(0, label, sets.filter((x) => Number(x[1]) > 0).length);
        }
        const logged = d.status === "Done" || !!d.neon?.length,
          result = db.wu.find((x) => x.date === k);
        const imported=muscles.map(()=>0);
        for(const [,parts] of d.neon||[]){
          for(const [label,score] of parts){
            const n=Number(score.match(/^(\d{1,2})\s*[x×]\s*\d+\b/i)?.[1]), i=muscleFor(label);
            if(i>=0&&n>0&&n<=20&&!/imported|warm.?up|failed/i.test(score)){
              imported[i]+=n;lines.push({source:"Neon",label,n,i});
            }
          }
        }
        if (logged) noteSets(d.note, (l, n) => add(1, l, n));
        if(d.performed && !d.neon?.length && !d.note){
          const t=d.performed.text.split(/(?:^|\n)\s*(?:WOD|METCON|PROGRAMMING NOTES|AMRAP|EMOM)\b/i)[0];
          const strength=t.replace(/([a-z][^\n]*)\n\s*(?=\d+\s*[×x])/gi,"$1 ");
          noteSets(strength,(l,n)=>{if(muscleFor(l)>=0)add(1,l,n)});
        }
        imported.forEach((n,i)=>sums[i][1]=Math.max(sums[i][1],n));
        const paired =
          !!result &&
          (d.neon?.length>0 || d.classLogged === true ||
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
          ...lines.map((x) => x.label),
        ].some((x) => x && dynamicPull(x));

        const automatic = sums.map((row) => Math.max(...row));
        const counts = automatic.map((n, i) =>
          Number.isInteger(d.setTotals?.[i]) &&
          d.setTotals[i] >= 0 &&
          d.setTotals[i] <= 99
            ? d.setTotals[i]
            : n,
        );
        const overlap = sums.some((row) => row.filter(Boolean).length > 1);
        const signature = JSON.stringify([logged, !!result, sums, paired]);
        const review =
          (logged || !!result || overlap) && d.setReview !== signature;
        return {
          k,
          lines,
          counts,
          automatic,
          overlap,
          paired,
          kipping,
          review,
          sums,
          logged,
          result,
          signature,
        };
      }
      function weeklySets(k = day) {
        const dates = week(k),
          days = dates.filter((x) => x <= today()).map(daySets);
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
export async function diaryTool(store,name,a,now=london()){
  const fail=(status=400)=>{throw Object.assign(Error("Diary request refused"),{status})};
  const k=a?.date??now;
  if(!a||typeof k!=="string"||!/^20\d\d-\d\d-\d\d$/.test(k)||
     !Number.isFinite(Date.parse(k))||new Date(k).toISOString().slice(0,10)!==k)fail();
  const record=await store.read();
  if(!record)fail(409);
  const db=record.data;
  if(name==="weekly_sets")return setSnapshot(db,k,now);
  const day=db.days[k]||{meals:[]},meals=day.meals;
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
    db.days[k]=day;
    revision=(await store.write(db,revision)).tag;
  }else if(name!=="daily_meals")fail();
  const active=day.train??(!!day.neon?.length||["Done","Gym","Class"].includes(day.status)||
    (!day.status&&[...db.h,...db.wu].some(w=>w.date===k)));
  const sum=field=>Math.round(meals.reduce((n,m)=>n+m[field],0)*100)/100;
  return {date:k,revision,meals:meals.map(({title,cal,pro,carbs,fat,ingredients},i)=>({position:i+1,title,cal,pro,carbs,fat,ingredients})),
    total:{kcal:sum("cal"),protein_g:sum("pro"),carbs_g:meals.every(m=>Number.isFinite(m.carbs))?sum("carbs"):null,fat_g:meals.every(m=>Number.isFinite(m.fat))?sum("fat"):null},
    target:{kcal:db.targets[active?0:1],protein_g:db.targets[2]}};
}
