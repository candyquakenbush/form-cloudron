// SPDX-License-Identifier: AGPL-3.0-only
// Resolve corrections at read time so a later sync or undo preserves the import.
// Only one exact movement match can be corrected. Ambiguous imports stay intact.
function projectSessions(day,workouts) {
  if(!day.sessions?.length)return {day,workouts};
  let neon=day.neon||[], check=false;
  const sessions=[];
  for(const x of day.sessions){
    const ref=x.import_ref;
    // Enrich a temporary projection only. A load correction must retain completed sets.
    const moves=(x.movements||[]).map(m=>({...m}));
    const remove=parts=>parts.filter(([label,value])=>{
      const match=moves.find(m=>(m.prescribed_name||m.name).toLowerCase()===label.toLowerCase() &&
        (m.sets!=null||m.prescribed_name||m.successful_reps!=null||m.actual_kg||m.failed_attempts!=null));
      if(!match)return true;
      if(parts.filter(([n])=>n.toLowerCase()===label.toLowerCase()).length>1){check=true;return true}
      if(!match.prescribed_name){
        const sets=Array.isArray(value)?value.filter(([,r])=>r>0).length:
          Number(value.match(/^(\d{1,2})\s*[x×]\s*[1-9]/i)?.[1]);
        if(sets&&!match.sets)match.sets=sets;
      }
      return false;
    });
    if(ref?.startsWith("hevy:")){
      const match=workouts.filter(w=>"hevy:"+(w.id||w.title)===ref);
      if(match.length!==1){check=true;continue}
      const w=match[0];
      workouts=workouts.map(h=>h===w?{...h,ex:remove(h.ex)}:h);
    }else if(ref?.startsWith("neon:")){
      const match=neon.filter(([t])=>"neon:"+t===ref);
      if(match.length!==1){check=true;continue}
      neon=neon.map(pair=>pair===match[0]?[pair[0],remove(pair[1])]:pair);
    }else if(ref==="diary"){
      day={...day,note:"",performed:undefined,actual:""};
    }
    sessions.push({...x,movements:moves});
  }
  return {day:{...day,sessions,neon},workouts,check};
}
export function reviewedDay(day, workouts) {
  const legacy=reviewLegacy(day,workouts);
  const result=projectSessions(legacy.day,legacy.workouts);
  if(legacy.check)result.check=true;
  return result;
}
function reviewLegacy(day, workouts) {
  // Ignore exact import replays in projections only. Preserve all raw records.
  if (day.neon?.length>1) {
    const unique=new Map(day.neon.map(session=>[JSON.stringify(session),session]));
    if (unique.size<day.neon.length) day={...day,neon:[...unique.values()]};
  }
  const note = day.note || "";
  if (!/^Correct /mi.test(note)) return {day,workouts};
  let neon = day.neon || [], check = false;
  const lines = [];
  for (const line of note.split("\n")) {
    const m = line.match(/^Correct (Hevy|Neon) (.+?): (.+)$/i);
    if (!m) { lines.push(line); continue; }
    const gym = m[1].toLowerCase()==="hevy";
    const groups = gym ? workouts.map(w=>w.ex) : neon.map(pair=>pair[1]);
    const matches = groups.flat().filter(([name])=>name.toLowerCase()===m[2].toLowerCase());
    if (matches.length!==1) { check=true; continue; }
    const skip = /^skipped$/i.test(m[3]);
    const sets = m[3].split(/,\s*/).map(s=>s.match(/^(\d+(?:\.\d+)?)\s*kg\s*[x×]\s*(\d+)$/i));
    if (gym && !skip && sets.some(s=>!s || +s[2]<1)) { check=true; continue; }
    const replace = parts => parts.flatMap(pair=>pair!==matches[0] ? [pair] : skip ? [] :
      [[pair[0], gym ? sets.map(s=>[+s[1],+s[2]]) : m[3]]]);
    if (gym) workouts=workouts.map(w=>({...w,ex:replace(w.ex)}));
    else neon=neon.map(([title,parts])=>[title,replace(parts)]);
  }
  return {day:{...day,neon,note:lines.join("\n")},workouts,check};
}

export const movements=[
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
export const prescription=s=>String(s||"").replace(/\\n/g,"\n").split(/programming notes|movement goals|kilograms:|score:/i)[0];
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
  if(h.title&&!generic.test(h.title)&&!/^weekend|^(?:morning|evening|afternoon|night|lunch)(?: workout)?$|^[^\p{L}\d]*today['’]s workout$/iu.test(h.title))return h.title;
  const names=h.ex.map(([n])=>n).join(" ");
  const top=/bench|pull.?up|pulldown|fly|lateral raise|chin.?up/i.test(names);
  if(top&&/hip thrust|glute/i.test(names))return "Upper body & glutes";
  return h.ex.slice(0,2).map(([n])=>n.split(" (")[0]).join(" & ")||"Gym";
}
// A chat annotation describes the performance. Its free-text preamble cannot
// establish who provided the class prescription. Keep the saved source intact.
const programmeLead=/^(?:(?:the )?(?:user|athlete)[ -](?:supplied|provided|shared)|(?:supplied|provided) by (?:the )?(?:user|athlete))\s+(?:the\s+)?(?:actual\s+)?(?:program(?:me)?|programming|workout plan)\s*[:–—-]\s*/i;
export function performanceNotes(text="",preview=false){
  if(typeof text!=="string")return "";
  if(!preview)return text.replace(/(^|[.!?]\s+|\n)([^.?!\n]+)/g,(_,start,line)=>start+line.replace(programmeLead,"Programme: "));
  return text.split(/(?<=[.!?])\s+|\n/).map(t=>{
    return programmeLead.test(t.trim())||/^(?:prescribed |actual )?program(?:me)?\s*:/i.test(t.trim())?"":t;
  }).filter(Boolean).join("\n");
}
// Older sessions didn't have per-time confidence. Only use qualifiers tied
// to a finish or matching duration, never uncertainty about reps or loads.
export function estimatedTime(x){
  if(x.elapsed_seconds==null)return false;
  if(typeof x.time_estimated==="boolean")return x.time_estimated;
  const words=[x.notes,x.note].filter(Boolean).join("\n");
  if(/\b(?:approx(?:imate(?:ly)?)?\.?|estimated?|uncertain|rough)\s+(?:finish(?:ing)?(?: time)?|elapsed time|time|duration)\b(?!\s+cap)|\b(?:finish(?:ing)? time|elapsed time|time|duration)\s+(?:was |is )?(?:approx(?:imate(?:ly)?)?|estimated|uncertain)\b/i.test(words))return true;
  for(const hit of words.matchAll(/(?:≈|~|\b(?:about|around|roughly|approximately|approx\.?|maybe|estimated|I think I finished (?:in|at)))\s*(\d+)(?::([0-5]\d)\b|\s*(min(?:ute)?s?|s(?:ec(?:ond)?s?)?)\b)/gi)){
    if(/\b(?:rest|target|cap|planned)\s*(?:of|was|is|:)?\s*$/i.test(words.slice(0,hit.index)))continue;
    const value=hit[3]?.toLowerCase().startsWith("s")?+hit[1]:+hit[1]*60+Number(hit[2]||0);
    if(value===x.elapsed_seconds)return true;
  }
  return false;
}
// Keep the whole running order, including the part after a score line.
// Coaching cues and scaling tables are not performed work.
export function programmeText(text){
  const raw=String(text||"").replace(/\\n/g,"\n").trim();
  const body=raw.split(/^\s*(?:programming notes|movement goals|targets:|kilograms:|coaching notes)/im)[0].trim();
  const weights=raw.split(/^\s*Kilograms:\s*/im)[1];
  const rx=weights?.match(/^\s*Rx:\s*([\d./, \t]+)$/im)?.[1]?.trim();
  return body+(rx?"\nRx: "+rx+" kg":"");
}
const normalName=t=>(t||"").toLowerCase().replace(/[^a-z0-9]/g,"");
function wodPlan(plan,title){
  const lines=programmeText(plan?.text).split("\n").map(t=>t.trim()).filter(Boolean);
  while(lines.length&&(/^(?:crossfit|wod)$/i.test(lines[0])||normalName(lines[0])===normalName(title)))lines.shift();
  const blocks=[];
  let cycles,minutes;
  const block=label=>blocks.push({label,lines:[]});
  for(const [i,line] of lines.entries()){
    const emom=line.match(/^EMOM\s+(\d+)(?:\s*(?:min(?:ute)?s?|:00))?\s*:?$/i);
    const finish=line.match(/^From (\d{1,2}):(\d{2}) to finish\s*:?$/i);
    if(emom){
      let n=0;
      while(Number(lines[i+n+1]?.match(/^(\d+):\s+\S/)?.[1])===n+1)n++;
      minutes=+emom[1];
      cycles=n&&minutes%n===0?minutes/n:0;
      block("EMOM "+minutes+(cycles>1?" · "+cycles+" rounds":""));
    }else if(finish){
      if(minutes&&blocks.length===1&&cycles&&blocks[0].lines.length===minutes/cycles&&+finish[1]>minutes&&finish[2]==="00")
        block("Rest · "+minutes+":00–"+finish[1]+":00");
      block(finish[1]+":"+finish[2]+" · For time");
    }else if(/^on a running clock[. …:]*$/i.test(line)&&/^EMOM\s/i.test(lines[i+1]))continue;
    else if(/^score:\s*time$/i.test(line)&&blocks.at(-1)?.label.endsWith("For time"))continue;
    else if(/^(?:strength|conditioning|metcon|wod|for time|AMRAP\b.*|EMOM\b.*|\d+ rounds? for time)\s*:?$/i.test(line))block(line);
    else{
      if(!blocks.length)block("");
      const station=blocks.at(-1).label.startsWith("EMOM")?line.replace(/^(\d+):\s+/,"Min $1 · "):line;
      blocks.at(-1).lines.push(station.replace(/\bdual dumbbell\b/ig,"Dual DB"));
    }
  }
  return {blocks,cycles:blocks.length&&blocks[0].label.startsWith("EMOM ")&&blocks.at(-1).label.endsWith("For time")?cycles:0};
}
function classPlan(plan,title,kind){
  if(!plan?.text)return;
  if(kind&&plan.type&&!/^(?:-|wod|class)$/i.test(kind)&&normalName(kind)!==normalName(plan.type))return;
  const head=plan.text.trim().split(/\n|\\n/).map(t=>t.trim()).find(t=>t&&!/^(?:crossfit|wod)$/i.test(t));
  // A conflicting named event is stronger evidence than calendar coincidence.
  if(title&&head&&/^[A-Z][A-Z '&-]{3,}$/.test(head)&&!generic.test(head)&&normalName(head)!==normalName(title))return;
  return plan;
}
// Legacy movement notes sometimes contain the only recorded split. Validate
// totals before displaying the split. Never divide a total by scheduled rounds.
function performedMove(m,x,cycles){
  const note=m.notes||"";
  const split=note.match(/^(\d+(?:\s*\/\s*\d+)+) in (?:the )?EMOM and (\d+) in (?:the )?final section[.;]?/i);
  const claimed=note.match(/\bfirst (\d+|one|two|three|four|five|six) rounds? inferred\b/i);
  const inferred=claimed&&(+claimed[1]||["","one","two","three","four","five","six"].indexOf(claimed[1].toLowerCase()));
  if(split&&m.name&&m.successful_reps!=null&&!m.sets&&!m.reps){
    const counts=split[1].split("/").map(Number);
    if((!cycles||counts.length===cycles)&&counts.reduce((s,n)=>s+n,+split[2])===m.successful_reps){
      const reps=counts.map((n,i)=>(i<inferred?"≈":"")+n).join(" / ");
      const label=movement({...m,notes:note.slice(split[0].length).replace(/\s*first \w+ rounds? inferred[^.]*\.?/i,""),successful_reps:undefined});
      return label+" · EMOM "+reps+" · Finish "+split[2];
    }
  }
  const row=movement(m);
  // Preserve explicit phase notes on new structured entries.
  if(/^(?:EMOM|AMRAP|For time|Finish|Round \d+|Block \w+|Part \w+)\b/i.test(note)&&!row.includes(note))
    return row+" · "+briefNote(note,130);
  if(!cycles)return row;
  const change=x.movements.find(p=>p.prescribed_name===m.name&&p.name!==m.name);
  if(inferred===cycles&&!split&&change)return row+" · EMOM total";
  const original=x.movements.find(p=>p.name&&p.name===m.prescribed_name);
  if(original&&/^dual dumbbell\b/i.test(original.name)&&
     /^single dumbbell\b/i.test(m.name)&&
     new RegExp("\\b(?:round "+(cycles+1)+"|final (?:section|round)) I (?:dropped (?:a|one) dumbbell|switched to one dumbbell)\\b","i").test(x.note||""))
    return movement({...m,prescribed_name:undefined})+" · Finish, one DB instead of two";
  return row;
}
function structured(x){
  const moves=(x.movements||[]).map(m=>[m.name||m.prescribed_name,
    m.actual_kg?.length&&m.actual_kg.join(", ")+" kg",m.sets&&m.sets+(m.reps?" × "+m.reps:" sets"),
    m.successful_reps!=null&&m.successful_reps+" successful",m.failed_attempts&&m.failed_attempts+" failed",
    m.largest_unbroken&&m.largest_unbroken+" unbroken",m.linked_reps&&m.linked_reps+" linked",m.notes].filter(Boolean).join(" · "));
  return [x.standard&&x.standard!=="unknown"&&(x.standard==="rx"?"Rx":first(x.standard)),
    x.rounds!=null&&formatScore(x.rounds+" + "+(x.additional_reps??0)),
    x.elapsed_seconds!=null&&(estimatedTime(x)?"≈":"")+x.elapsed_seconds+" s",...moves,performanceNotes(x.notes),x.note].filter(Boolean);
}
// Expand independent sessions. Linked corrections, wearable evidence and the
// legacy class note annotate the result they describe, never a second workout.
export function completed(day,hevy,report,programme,resolve){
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
      summary:[...h.ex.map(gymSets),...sessionLines(x)],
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
    const plan=classPlan(x?.neon_date&&resolve?resolve(x.neon_date):day.performed?.text?day.performed:programme,x?.benchmark,type);
    const wod=wodPlan(plan,x?.benchmark);
    const text=plan?.text||rows.map(([m])=>m).join(" ");
    const label=x?.benchmark||describe({title:original,text,type});
    const name=type==="-"?"CrossFit":type;
    const results=rows.map(([m,v])=>{
      if(override&&/correct|actually/i.test(source))v=v.replace(/\s*[-–]\s*[\d.]+\s*kg$/i,"");
      if(explicit&&/^\d+\s*\+/.test(v))return v.match(/[-–]\s*([\d.]+)\s*kg$/i)?.[1]?
        "Reported load · "+v.match(/[-–]\s*([\d.]+)\s*kg$/i)[1]+" kg":"";
      return (m==="WOD"?"Score":m)+" · "+formatScore(v);
    });
    sessions.push({title:name+(label!==name?" · "+label:""),original,
      wod:wod.blocks,summary:uniq([...sessionLines(x,wod.cycles),...results.map(boardLine),clean&&briefNote(clean)]),
      results:[...structured(x||{}),...results,clean].filter(Boolean),class:true});
  }
  if(confirmed&&!classLog&&diary?.attendance!=="absent"&&(!sessions.length||diary||day.actual&&
      !/^(?:wurq|hevy|neon|crossfit|wod|supplement)$/i.test(day.actual)&&!hevy.some(h=>h.title===day.actual))){
    sessions.push({title:diary?.benchmark||diary?.type||d.actual||"Training",original:day.actual,
      summary:uniq([...sessionLines(diary),primary&&briefNote(primary)]),
      results:[primary,...structured(diary||{})].filter(Boolean)});
  }else if(!classLog&&primary&&confirmed&&sessions.length){
    sessions[0].results.push(primary);
    sessions[0].summary.push(briefNote(primary));
  }
  if(confirmed)for(const part of extra)if(part.trim())sessions.push({title:part.trim().split("\n")[0].slice(0,70),results:[part]});
  for(const x of d.sessions||[])if(!x.import_ref&&x.attendance==="confirmed"){
    const isClass=x.neon_date||/^(?:CrossFit|WOD)$/i.test(x.type);
    const candidate=x.neon_date&&resolve?resolve(x.neon_date):programme;
    const plan=isClass&&classPlan(candidate,x.benchmark,x.neon_date?null:x.type);
    const wod=isClass&&wodPlan(plan,x.benchmark);
    sessions.push({title:x.benchmark||x.type||x.movements?.[0]?.name||"Training",
      ...(isClass?{wod:wod.blocks}:{}),summary:sessionLines(x,wod?.cycles),results:structured(x)});
  }
  const wearable=linked("wurq");
  if(report&&wearable?.attendance!=="absent"){
    if(!sessions.length)sessions.push({title:wearable?.type||"WurQ",summary:sessionLines(wearable),results:structured(wearable||{})});
    (sessions.find(x=>x.class)||sessions[0]).wearable=true;
  }
  for(const s of sessions){
    const lines=s.summary??s.results.map(line=>briefNote(line));
    delete s.summary;
    if(s.results.length&&lines.join("\n")!==s.results.join("\n"))s.details=s.results;
    s.results=lines;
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

// Compact unambiguous text at entry. Keep negation, correction syntax and
// separate lines intact. The user's original message stays in chat.
export function logText(text=""){
  return text.trim().split("\n").map(line=>/^\s*(?:Correct (?:Hevy|Neon)|Separate session:)/i.test(line)?line:line.trim()
    .replace(/^(?:please\s+)?(?:log|record|add) (?:my |this |the )?(?:completed )?workout\s*[:–-]\s*/i,"")
    .replace(/^(?:I (?:just )?(?:completed|finished|did) (?:a |an )?)(?=\S)/i,"")
    .replace(/^(?:in (?:today's|this) (?:workout|session),? )(?=\S)/i,"")
    .replace(/([.!?]\s+)I (?:did|completed) (?=\d+ sets? of )/gi,"$1")
    .replace(/\b(\d+) sets? of (\d+) (?:reps?|repetitions?)\b/gi,"$1 × $2")
    .replace(/\b(\d+(?:\.\d+)?)\s*kilograms?\b/gi,"$1 kg")
    .replace(/(\d+ × \d+) (?:at|with) (\d+(?:\.\d+)?\s*kg)\b/gi,"$1 @ $2"))
    .join("\n").trim()||text;
}
const uniq=xs=>[...new Set(xs.filter(Boolean))];
const join=xs=>uniq(xs).join(" · ");
const caution=/\b(?:unknown|unclear|at least|unsure|not sure|possibly|roughly|inferred|estimated|approx|unconfirmed|up to|at most|minimum|partial)\b/i;
const noteworthy=/\b(?:failed?|missed|unbroken|substitut\w*|scaled|instead|modified|stopped|pain|injur\w*|RPE|RIR|PR|PB|personal best|failure|technique|strict|kipping|butterfly|cap|capped|reached|paused|correct\w*)\b/i;
function clip(t,n){
  if(t.length<=n)return t;
  return t.slice(0,n-1).replace(/\s+\S*$/,"").trimEnd()+"…";
}
// A preview only. Never infer missing reps from total reps divided by sets.
export function briefNote(raw="",max=200){
  const lines=uniq(logText(raw).split(/(?:\n|\s+·\s+|(?<=[.!?])\s+)/)
    .map(t=>t.trim().replace(/^(?:user reports? |the athlete reports? )/i,"")));
  const all=join(lines);
  if(all.length<=max)return all;
  const facts=lines.filter(t=>/\d/.test(t)||noteworthy.test(t)||caution.test(t));
  const text=join(facts)||all;
  const head=clip(text,max);
  return caution.test(all)&&!caution.test(head)?"Some details uncertain · "+head:head;
}
function groups(values,render){
  const parts=[];
  for(let i=0,j;i<values.length;i=j){
    for(j=i+1;j<values.length&&values[j]===values[i];j++);
    parts.push(render(values[i],j-i));
  }
  return parts.join(", ");
}
function gymSets([name,sets]){
  if(sets.length>1 && sets[0][0]!=null && sets.every(([kg,n])=>kg===sets[0][0]&&n!=null)
      && sets.some(([,n])=>n!==sets[0][1])){
    return join([name,sets.map(([,n])=>n).join(" / ")+" reps @ "+sets[0][0]+" kg"]);
  }
  const values=sets.map(([kg,reps])=>(reps??"–")+(kg!=null?" @ "+kg+" kg":" reps"));
  return join([name,groups(values,(s,n)=>n===1?s:n+" × "+s)]);
}
function boardLine(line){
  return line.replace(/\b(\d+)\s*[x×]\s*(\d+)\s*@\s*((?:\d+(?:\.\d+)?\s*,\s*)+\d+(?:\.\d+)?)\s*kg\b/gi,
    (full,n,r,loads)=>{
      const values=loads.split(",").map(Number);
      if(values.length!==+n)return full;
      return n+" × "+r+" @ "+(new Set(values).size===1?values[0]:values.join(" / "))+" kg";
    });
}
function movement(m){
  if(!m.name)return m.prescribed_name+" · prescribed only";
  const notes=m.notes||"", loads=m.actual_kg||[];
  const pair=notes.match(/(?:^|\s)(\d+)\s*[×x]\s*(\d+)(?![.\d]|\s*kg)/i);
  const uniform=loads.length&&loads.every(v=>v===loads[0]);
  const explicit=pair&&+pair[1]===m.sets&&m.successful_reps===m.sets*+pair[2]&&
    !/\b(?:planned|prescribed|attempted|instead|target|not|failed|seconds?)\b/i.test(notes)&&!caution.test(notes.split(/[.;]/)[0]);
  const reps=m.reps??(explicit?+pair[2]:null);
  const distance=notes.match(/\b(\d+)\s*[×x]\s*(\d+(?:\.\d+)?)\s*m\b/i);
  const conditional=/\b(?:if|assuming|inferred|estimates?|estimated|roughly|approx(?:imate(?:ly)?)?)\b/i.test(notes);
  const units=qty=>new RegExp("\\bat least\\s+"+qty+"\\b","i").test(notes)?"≥"+qty:(conditional?"≈":"")+qty;
  const unit=qty=>/\bcal(?:ories?)?\b/i.test(m.name)||new RegExp("\\b"+qty+"\\s*cal(?:ories?)?\\b","i").test(notes)?" cal":" reps";
  const count=m.sets!=null?m.sets+(reps!=null?" × "+units(reps):
    distance&&+distance[1]===m.sets?" × "+distance[2]+" m":" sets"):reps!=null?units(reps)+unit(reps):m.successful_reps!=null?units(m.successful_reps)+unit(m.successful_reps):"";
  const load=loads.length?(uniform?loads[0]:loads.join(" / "))+" kg"+
    (/\b(?:per (?:dumbbell|kettlebell|hand|DB|KB)|each hand)\b/i.test(notes)?" each":""):"";
  const extra=[];
  if(m.successful_reps!=null&&(m.sets||reps!=null)&&!(m.sets&&reps!=null&&m.sets*reps===m.successful_reps)){
    const qty=m.successful_reps;
    extra.push(units(qty)+(count?" total":"")+unit(qty));
  }
  if(m.failed_attempts)extra.push(m.failed_attempts+" failed");
  if(m.largest_unbroken)extra.push(m.largest_unbroken+" unbroken");
  if(m.linked_reps)extra.push(m.linked_reps+" linked");
  if(m.prescribed_name&&m.prescribed_name!==m.name)extra.push("instead of "+m.prescribed_name);
  if(m.practice)extra.push("practice");
  if(m.confidence&&m.confidence!=="confirmed"&&!(m.confidence==="likely"&&[count,...extra].some(t=>String(t).includes("≈"))))extra.push(m.confidence==="likely"?"likely":"unconfirmed");
  const intervals=notes.match(/(\d+) (?:intervals|rounds) of (\d+) seconds?/i);
  if(intervals)extra.push(intervals[1]+" × "+intervals[2]+" s");
  if(/\b(?:close to|near) failure\b/i.test(notes)&&!/\b(?:not|never|wasn't)\b/i.test(notes))extra.push("near failure");
  else if((noteworthy.test(notes)&&!(/^At least \d+; reached\b/i.test(notes)&&String(count).includes("≥")))||
      (!count&&!load&&!extra.length))extra.push(briefNote(notes,86));
  if(caution.test(notes)&&!/[≥≈]/.test(String(count))&&!extra.some(t=>caution.test(t)||/^[≥≈]/.test(t))){
    if(!(/\bRIR\b/i.test(notes)&&extra.includes("near failure")))extra.push("details uncertain");
  }
  return join([m.name,[count,load].filter(Boolean).join(" @ "),...extra]);
}
function sessionLines(x={},cycles){
  const {rounds,additional_reps,elapsed_seconds:seconds}=x;
  const score=join([x.standard&&x.standard!=="unknown"&&(x.standard==="rx"?"Rx":first(x.standard)),
    rounds!=null&&rounds+(rounds===1?" round":" rounds")+(additional_reps?" + "+additional_reps+" reps":""),
    seconds!=null&&(estimatedTime(x)?"≈":"")+Math.floor(seconds/60)+":"+String(seconds%60).padStart(2,"0"),
    x.rpe!=null&&"RPE "+x.rpe,x.effort,x.confidence==="likely"&&"likely",x.confidence==="unknown"&&"details uncertain"]);
  const moves=(x.movements||[]).map(m=>performedMove(m,x,cycles));
  const notes=performanceNotes(x.notes||x.note,true);
  const extra=notes.split(/(?<=[.!?])\s+|\n/).flatMap(t=>{
    const ladder=t.match(/^\d+(?:-\d+){2,}(?=[;:.\s]|$)/);
    if(ladder&&!caution.test(t)&&!noteworthy.test(t))return [ladder[0]];
    if(/\border (?:was )?inferred\b/i.test(t))return ["Movement order inferred"];
    if(/\b(?:exact )?(?:\w+ ){0,3}rep counts? unknown\b/i.test(t)&&t.length<55)return ["Reps unknown"];
    if(/^intermediate weights\b/i.test(t))return ["Intermediate loads"];
    if(!moves.length||noteworthy.test(t)||caution.test(t))return [t];
    const block=t.match(/\b\d+[- ]?min(?:ute)?s?\s+(?:core\s+)?(?:EMOM|AMRAP)\b/i);
    if(block)return [block[0]];
    return /EMOM|AMRAP/i.test(t)?[t]:[];
  });
  return uniq([score,...moves,extra.length&&briefNote(join(extra),160)]);
}
