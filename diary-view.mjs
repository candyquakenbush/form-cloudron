// SPDX-License-Identifier: AGPL-3.0-only
import {reviewedDay} from "./overview.mjs";

const movements=[
  [/back squat/i,"back squat"],[/front squat/i,"front squat"],[/deadlift/i,"deadlift"],
  [/(?:dumbbell|db)s? (?:alternating )?snatch/i,"DB snatches"],[/goblet squat|air squat/i,"squats"],
  [/\brow(?:ing)?\b/i,"row"],[/wall ?balls?/i,"wall balls"],[/thruster/i,"thrusters"],
  [/bar muscle[- ]?up|\bbmu/i,"bar muscle-ups"],[/clean (?:&|and) jerk/i,"clean & jerk"],
  [/snatch/i,"snatches"],[/clean/i,"cleans"],[/jerk/i,"jerks"],[/burpee/i,"burpees"],
  [/\brun(?:ning)?\b/i,"running"],[/ski(?:erg)?\b/i,"ski"],[/bike/i,"bike"],
  [/pull[- ]?up/i,"pull-ups"],[/toes to bar/i,"toes-to-bar"],[/handstand/i,"handstands"],
  [/box jump/i,"box jumps"],[/lunge/i,"lunges"],[/press/i,"presses"],[/double under/i,"double-unders"]
];
const first=s=>s.charAt(0).toUpperCase()+s.slice(1);
const prescription=s=>String(s||"").replace(/\\n/g,"\n").split(/programming notes|movement goals|kilograms:|score:/i)[0];
const generic=/^(?:strength|wod|crossfit|workout|metcon|conditioning|amrap|emom|in teams|for time|session|training|\d+)(?:\b|$)/i;
export function describe(c){
  const t=prescription(c.text||c.title);
  const names=movements.filter(([re])=>re.test(t)).map(([,v])=>v);
  if(/teams? of|in teams|partner/i.test(t))return /run\b/i.test(t)?"Team conditioning & running":"Team conditioning";
  if(names.length&&/strength|back squat|deadlift/i.test(t)&&/amrap/i.test(t))
    return first(names[0])+" & "+(/dumbbell|\bdb\b/i.test(t)?"DB ":"")+"AMRAP";
  if(names.includes("DB snatches")&&names.includes("snatches"))names.splice(names.indexOf("snatches"),1);
  if(names.includes("clean & jerk"))for(const n of ["cleans","jerks"])if(names.includes(n))names.splice(names.indexOf(n),1);
  const list=names.slice(0,3);
  if(list.length)return first(list.length>1?list.slice(0,-1).join(", ")+" & "+list.at(-1):list[0]);
  return c.title&&!generic.test(c.title)?c.title:/amrap/i.test(t)?"AMRAP conditioning":c.type||c.title||"Class";
}
const formatScore=s=>String(s).replace(/^(\d+)\s*\+\s*(\d+)\b/,"$1 rounds + $2 reps")
  .replace(/\s*[-–·]\s*(\d+(?:\.\d+)?)\s*kg$/i,"\nReported load · $1 kg");
const cleanNote=(note,scored,load)=>String(note||"")
  .split(/(?<=[.!?])\s+|\n/).filter(x=>!(scored&&/^(no score (?:reported|recorded)|score unknown)\.?$/i.test(x.trim())))
  .map(x=>load?x.replace(/exact changes and loads unknown/i,"Exact changes unconfirmed")
    .replace(/^(?:loads? unknown|no load reported)\.?$/i,""):x).filter(Boolean).join("\n");
const validScore=([,s])=>s&&!/^(?:\(Deleted workout\)|dns|did not start|skipped)$/i.test(s);
function gymTitle(h){
  if(h.title&&!generic.test(h.title)&&!/^weekend|^(?:morning|evening|afternoon|night|lunch)(?: workout)?$/i.test(h.title))return h.title;
  const names=h.ex.map(([n])=>n).join(" ");
  const top=/bench|pull.?up|pulldown|fly|lateral raise|chin.?up/i.test(names);
  if(top&&/hip thrust|glute/i.test(names))return "Upper body & glutes";
  return h.ex.slice(0,2).map(([n])=>n.split(" (")[0]).join(" & ")||"Gym";
}
function structured(x){
  const moves=(x.movements||[]).map(m=>[m.name||m.prescribed_name,
    m.actual_kg?.length&&m.actual_kg.join(", ")+" kg",m.sets&&m.sets+(m.reps?" × "+m.reps:" sets"),
    m.successful_reps!=null&&m.successful_reps+" successful",m.failed_attempts&&m.failed_attempts+" failed",
    m.largest_unbroken&&m.largest_unbroken+" unbroken",m.linked_reps&&m.linked_reps+" linked",m.notes].filter(Boolean).join(" · "));
  return [x.standard&&x.standard!=="unknown"&&(x.standard==="rx"?"Rx":first(x.standard)),
    x.rounds!=null&&formatScore(x.rounds+" + "+(x.additional_reps??0)),
    x.elapsed_seconds!=null&&x.elapsed_seconds+" s",...moves,x.notes,x.note].filter(Boolean);
}
// Expand independent sessions. Linked corrections, wearable evidence and the
// legacy class note annotate the result they describe, never a second workout.
export function completed(day,hevy,report,programme){
  const {day:d,workouts,check}=reviewedDay(day,hevy);
  const sessions=[],used=new Set(),issues=[];
  const linked=ref=>d.sessions?.find(x=>x.import_ref===ref);
  if(check)issues.push("Check the corrected movement against its import.");
  for(const h of workouts){
    const id=h.id||JSON.stringify([h.title,h.ex]);
    if(used.has(id))continue;
    used.add(id);
    const x=linked("hevy:"+(h.id||h.title));
    if(x?.attendance==="absent")continue;
    const title=gymTitle(h);
    sessions.push({title:"Hevy · "+title,original:h.title,
      results:[...h.ex.map(([name,sets])=>name+" · "+sets.map(([kg,n])=>(kg==null?"":kg+" kg × ")+(n??"–")).join(", ")),...structured(x||{})]});
  }
  const [primary,...extra]=(d.note||"").split(/^\s*Separate session:\s*/im);
  const diary=linked("diary");
  const classLog=d.classLogged||d.performed||day.classLogged&&diary||/attended (?:neon|class|crossfit)/i.test(primary);
  const groups=(d.neon||[]).filter(([t,p])=>p.some(validScore)||linked("neon:"+t));
  const confirmed=day.status==="Done"||day.classLogged||diary?.attendance==="confirmed";
  const board=groups.length?groups:classLog&&confirmed?[["CrossFit",[]]]:[];
  let note=primary;
  for(const [i,[type,parts]] of board.entries()){
    const overlay=linked("neon:"+type), x=overlay||(!i&&diary);
    if(x?.attendance==="absent")continue;
    const rows=parts.filter(validScore),score=rows.map(([,v])=>v).join(" ");
    const source=!i&&(classLog||/attended (?:neon|class|crossfit)/i.test(primary))?primary:"";
    const manual=source.match(/(?:score|scored|correction)\s*[:·-]?\s*(\d+\s*\+\s*\d+)/i);
    const imported=score.match(/(\d+)\s*\+\s*(\d+)/);
    const conflict=manual&&imported&&manual[1].replace(/\s/g,"")!==imported[0].replace(/\s/g,"");
    if(conflict&&!/correct|actually/i.test(source)&&x?.rounds==null)issues.push("Diary and WodBoard scores differ. Confirm the rounds and reps.");
    const explicit=x?.rounds!=null||conflict&&/correct|actually/i.test(source);
    const manualKg=source.match(/(?:correct(?:ed|ion)?|actually|used|load)\s*[:·-]?\s*([\d.]+)\s*kg/i);
    const importedKg=score.match(/[-–]\s*([\d.]+)\s*kg/i);
    const override=manualKg&&importedKg&&+manualKg[1]!==+importedKg[1];
    if(override&&!/correct|actually/i.test(source))issues.push("Diary and WodBoard loads differ. Confirm which movement each load describes.");
    const clean=cleanNote(source,!!rows.length,/\d\s*kg/i.test(score));
    if(source)note=clean;
    const original=day.actual||day.performed?.title||type;
    const text=day.performed?.text||programme?.text||rows.map(([m])=>m).join(" ");
    const label=x?.benchmark||describe({title:original,text,type});
    const name=type==="-"?"CrossFit":type;
    const results=rows.map(([m,v])=>{
      if(override&&/correct|actually/i.test(source))v=v.replace(/\s*[-–]\s*[\d.]+\s*kg$/i,"");
      if(explicit&&/^\d+\s*\+/.test(v))return v.match(/[-–]\s*([\d.]+)\s*kg$/i)?.[1]?
        "Reported load · "+v.match(/[-–]\s*([\d.]+)\s*kg$/i)[1]+" kg":"";
      return (m==="WOD"?"Score":m)+" · "+formatScore(v);
    });
    sessions.push({title:name+(label!==name?" · "+label:""),original,
      results:[...structured(x||{}),...results,clean].filter(Boolean),class:true});
  }
  if(confirmed&&!classLog&&diary?.attendance!=="absent"&&(!sessions.length||diary||day.actual&&
      !/^(?:wurq|hevy|neon|crossfit|wod|supplement)$/i.test(day.actual)&&!hevy.some(h=>h.title===day.actual))){
    sessions.push({title:diary?.benchmark||diary?.type||d.actual||"Training",original:day.actual,
      results:[primary,...structured(diary||{})].filter(Boolean)});
  }else if(!classLog&&primary&&confirmed&&sessions.length)sessions[0].results.push(primary);
  if(confirmed)for(const part of extra)if(part.trim())sessions.push({title:part.trim().split("\n")[0].slice(0,70),results:[part]});
  for(const x of d.sessions||[])if(!x.import_ref&&x.attendance==="confirmed"){
    sessions.push({title:x.benchmark||x.type||x.movements?.[0]?.name||"Training",results:structured(x)});
  }
  const wearable=linked("wurq");
  if(report&&wearable?.attendance!=="absent"){
    if(!sessions.length)sessions.push({title:wearable?.type||"WurQ",results:structured(wearable||{})});
    (sessions.find(x=>x.class)||sessions[0]).wearable=true;
  }
  const loads=[];
  if(confirmed&&!d.sessions?.some(x=>x.movements?.length)){
    for(const line of primary.split(/[\n;]/)){
      if(!/(?:dumbbell|\bdb)s?\b/i.test(line)||/\bor\b|maybe|possibly|then|started|halfway|not |never/i.test(line))continue;
      const match=line.match(/(\d+(?:\.\d+)?)\s*kg[, ]+(?:(?:scaled(?: down)?|reduced|lowered) to|used|actual[: ]*)\s*(\d+(?:\.\d+)?)\s*kg/i);
      if(match)loads.push({referenced_kg:+match[1],actual_kg:+match[2]});
    }
  }
  return {completed:sessions,reported_loads:loads.length?loads:undefined,issues:issues.length?issues:undefined,training_note:note||undefined};
}

// Equal weight per sampled seven-day block limits bias from daily clusters.
// Two blocks support a mean. Require three for a period-to-period comparison.
export function weightTrend(db,end,shift,full=false){
  const all=Object.entries(db.weights||{}).filter(([k,v])=>k<=end&&v>0&&Number.isFinite(v)&&/^\d{4}-\d\d-\d\d$/.test(k))
    .sort(([a],[b])=>b.localeCompare(a));
  const mean=a=>a.reduce((n,x)=>n+x,0)/a.length;
  const round=n=>Math.round(n*100)/100;
  const period=offset=>{
    const buckets=[[],[],[],[]];
    for(const [d,v] of all){
      const age=(Date.parse(end)-Date.parse(d))/86400000-offset;
      if(age>=28)break;
      if(age>=0)buckets[Math.floor(age/7)].push(v);
    }
    const sample=buckets.filter(a=>a.length).map(mean);
    return {start:shift(end,-offset-27),end:shift(end,-offset),readings:buckets.flat().length,
      weeks:sample.length,meanKg:sample.length>=2?round(mean(sample)):null};
  };
  const current=period(0),previous=period(28);
  return {latest:all[0]||null,stale:!all.length||all[0][0]<shift(end,-13),current,previous,
    changeKg:current.weeks>=3&&previous.weeks>=3?round(current.meanKg-previous.meanKg):null,
    method:"Mean of measured weekly averages. Compare only with at least three sampled weeks per period.",
    ...(full?{readings:all}:{})};
}

export function recommend(classes,plan,sets,w,now,recent,context=""){
  const event=context.match(/(?:competition|event)[^.]{0,55}?\b(January|February|March|April|May|June|July|August|September|October|November|December) (20\d{2})/i);
  const eventDate=event&&Date.parse("1 "+event[1]+" "+event[2]+" UTC");
  const cycling=/cycl(?:e|ing)|commute/i.test(context);
  const areas=w.rolling.areas;
  const upcoming=[],seen=new Set();
  const completed=recent.flatMap(day=>day.completed||[]);
  const classesDone=completed.filter(x=>x.class||/crossfit|neon/i.test(x.title)).length;
  const slots=Math.max(0,Math.min(3-classesDone,4-completed.length));
  const upper=sets.groups.slice(0,3).some(g=>g.left>0);
  const trainedToday=recent.some(r=>r.date===now&&r.completed.length>0);
  for(const c of classes){
    const saved=plan?.entries.find(e=>e.kind==="neon"&&e.date===c.date);
    if(saved)c.advice={...saved,source:"Agreed"};
    if(c.missing)continue;
    c.description=describe(c);
    if(plan)continue;
    const t=prescription(c.text);
    const team=/team|partner/i.test(t)&&new Date(c.date).getUTCDay()===0;
    const signals=[/back squat|front squat|deadlift/i.test(t),
      /(?:dumbbell|\bdbs?\b)/i.test(t)&&/22[.,]5|heavy|2[5-9]\s*kg/i.test(c.text),
      /wall ?balls?|thruster|lunge|box jump|squats?/i.test(t)&&/amrap|rounds|for time|emom/i.test(t),
      /bar muscle[- ]?up|\bbmu/i.test(t),/clean|jerk|snatch/i.test(t)&&!/dumbbell|\bdbs?\b/i.test(t)];
    const goals=[0,3,4,1,2].filter(i=>signals[i]);
    const best=goals.find(i=>!areas[i].days)||goals[0];
    const key=team?"team":best;
    const title=team?"Sunday team practice":areas[best]?.name;
    const leg=signals[2]||signals[0];
    const fatigue=w.load.demanding.length>=2||w.rolling.demanding>w.rolling.previousDemanding+3;
    const past=c.date<now;
    const covered=!past&&best!=null&&w.development[best]?.status==="Recorded";
    const race=team&&event&&c.date.slice(0,7)<=new Date(eventDate).toISOString().slice(0,7);
    const value=key==null||!t.trim()?0:(team?(race?5:3):[4,3,2,4,3][best]+(!areas[best].days?1:0))-
      (covered?3:0)-(!past&&fatigue&&leg?2:0);
    let reason=past?(title?title+" matched your development goals.":"General conditioning. No specific development gap identified."):title?title+(race?" supports the "+event[1]+" team event.":covered?" already features this week.":
      best!=null&&!areas[best].days?" has no confirmed exposure in the past 28 days.":" fits your current priorities."):
      movements.some(([re])=>re.test(t))?"Useful conditioning if you feel fresh.":"Too little detail to rank this class confidently.";
    const overlap=leg?(cycling?"Allow for cycling and other leg work.":"Allow for other leg work."):upper?"Keep room for your V-taper session.":"";
    const scaling=signals[3]?"Practise controlled singles before fatigue.":signals[1]?"Choose a dumbbell you can control throughout.":
      signals[4]?"Choose a load that keeps your technique consistent.":leg?"Reduce volume if your legs feel heavy.":"";
    upcoming.push({c,key,value,reason,overlap,scaling,covered});
  }
  // Past labels describe relative fit only. Never turn them into invitations
  // to catch up or infer that the class was attended.
  let count=0,ranked=0;
  for(const {c,key,value,reason,overlap,scaling,covered} of upcoming.sort((a,b)=>Number(a.c.date<now)-Number(b.c.date<now)||b.value-a.value)){
    const past=c.date<now;
    const repeat=seen.has(key);
    const pick=!repeat&&value>=3&&ranked<3&&(past||count<slots&&!(trainedToday&&c.date===now));
    if(pick){seen.add(key);ranked++;if(!past)count++}
    const priority=pick?"Prioritise":repeat||covered||!past&&!slots?"Deprioritise":"Optional";
    c.advice={source:past?"Retrospective fit":"Provisional",priority,reason:repeat?"Similar work is already prioritised this week.":
      !past&&!slots?"Your usual training volume is already covered.":reason,overlap,scaling};
  }
}
