// SPDX-License-Identifier: AGPL-3.0-only
import {describe, prescription, movements} from "./workouts.mjs";
export {describe,completed} from "./workouts.mjs";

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
