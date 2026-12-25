// SPDX-License-Identifier: AGPL-3.0-only
import {createHash} from "node:crypto";

// Plans live in a separate branch of the encrypted diary, keyed by UK Sunday.
// Only explicit edits to a class can acknowledge a changed prescription.
export const planSchema = (() => {
  const str=maxLength=>({type:"string",minLength:1,maxLength});
  const choice=(...values)=>({type:"string",enum:values});
  const id={...str(48),pattern:"^[a-zA-Z0-9_-]+$"};
  const date={...str(10),pattern:"^20[0-9]{2}-[0-9]{2}-[0-9]{2}$"};
  const list=items=>({type:"array",items,minItems:1,maxItems:28});
  return {date,revision:str(128),agreed:{type:"boolean",enum:[true]},
    action:choice("save","archive","restore"),summary:str(600),remove:list(id),
    entries:list({type:"object",additionalProperties:false,required:["id"],properties:{
      id,date,kind:choice("neon","solo","rest","skill","accessory"),title:str(100),
      priority:choice("Prioritise","Optional","Deprioritise"),reason:str(400),
      scaling:str(500),overlap:str(300),accessory:str(300),details:str(750),
      minutes:{type:"integer",minimum:1,maximum:600},reviewed:{type:"boolean"}
    }})};
})();

function fingerprint(c){
  return c && !c.missing ? createHash("sha256").update([c.type,c.title,c.text]
    .join(" ").replace(/\s+/g," ").trim()).digest("hex") : null;
}
export function readPlan(db,classes,includeArchived=false){
  const start=classes[0].date, saved=db.trainingPlans?.[start];
  if(!saved || saved.archived&&!includeArchived)return null;
  return {...saved,start,entries:saved.entries.map(({snapshot,...e})=>
    e.kind==="neon"?{...e,programmeChanged:snapshot!==fingerprint(classes.find(c=>c.date===e.date))}:e)};
}
export function editPlan(db,classes,args,validate,fail){
  if(!validate(args,{type:"object",properties:planSchema})||args.agreed!==true||!args.action||!args.date)fail();
  const start=classes[0].date, plans=db.trainingPlans??={}, old=plans[start];
  if(args.action!=="save"){
    if(!old||args.entries||args.summary||args.remove)fail();
    old.archived=args.action==="archive";
    return;
  }
  if(old?.archived)fail(409);
  const entries=new Map((old?.entries||[]).map(e=>[e.id,e]));
  const changed=new Set(args.remove);
  for(const id of changed)if(!entries.delete(id))fail(409);
  for(const {reviewed,...patch} of args.entries||[]){
    const {id}=patch;
    if(!id||changed.has(id))fail();
    changed.add(id);
    const prior=entries.get(id), e={...prior,...patch};
    const c=classes.find(c=>c.date===e.date);
    if(!c||!e.kind||!e.title||prior&&prior.kind!==e.kind)fail();
    if(e.kind==="neon"&&(!prior||reviewed||e.date!==prior.date))e.snapshot=fingerprint(c);
    entries.set(id,e);
  }
  const sorted=[...entries.values()].sort((a,b)=>a.date.localeCompare(b.date));
  if(!sorted.length||sorted.length>28||(!changed.size&&!args.summary))fail();
  const keys=sorted.map(e=>[e.date,e.kind,e.kind==="neon"?"":e.title.trim().toLowerCase()].join("|"));
  if(new Set(keys).size!==keys.length)fail(409);
  const next={summary:args.summary??old?.summary,entries:sorted,archived:false};
  if(JSON.stringify(next).length>20000)fail();
  plans[start]=next;
}
