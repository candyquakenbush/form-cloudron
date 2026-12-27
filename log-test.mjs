// SPDX-License-Identifier: AGPL-3.0-only
import vm from "node:vm";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const page=readFileSync(new URL("./public/log/index.html",import.meta.url),"utf8");
const elements={},requests=[];
const storage={getItem(){},removeItem(){}};
const env=vm.createContext({
  document:{addEventListener(){},createElement(){return {}},getElementById:id=>elements[id]??={value:"",replaceChildren(){},append(){}}},
  URL,window:{addEventListener(){}},location:{hash:"#draft="+encodeURIComponent("Lunch, 620 calories and 40 grams of protein.")},
  history:{replaceState(a,b,url){assert.equal(url,"/log/")}},sessionStorage:storage,localStorage:storage,
  fetch:async (path,options)=>{
    requests.push([path,options.body&&JSON.parse(options.body)]);
    const estimate={title:"Toast",cal:220,pro:5,source:{verified:true,url:"https://www.tesco.com/products/sample",basis:"2 slices"}};
    const state={date:"2025-05-11",openrouter:true,meals:[],revision:"revision",total:{kcal:0,protein_g:0},target:{kcal:2400,protein_g:120}};
    if(path==="/coach")return Response.json({meal:estimate,mealAction:"add"});
    if(options.body&&JSON.parse(options.body).action==="add")state.meals.push(JSON.parse(options.body).meal);
    return Response.json(state);
  }
});
vm.runInContext(page.split("<script>")[1].split("</script>")[0],env);
await new Promise(r=>setImmediate(r));
const parse=s=>JSON.parse(JSON.stringify(env.exactMeal(s)??null));
assert.deepEqual(parse(elements.food.value),{title:"Lunch",cal:620,pro:40});
assert.deepEqual(parse("Shake 225/28.5"),{title:"Shake",cal:225,pro:28.5});
assert.deepEqual(parse("440kcal 30p 40c 18f"),{title:"Meal",cal:440,pro:30,carbs:40,fat:18});
for(const text of ["I had toast","300 calories","200g chicken 40g protein","actually 300 kcal 20g protein","300 kcal 30p 500 kcal 40p","yesterday 320/30","300/30?","-20 kcal 3g protein","2 eggs 300 kcal 20g protein","100 cal and 10p each"])assert.equal(parse(text),null,text);
assert.deepEqual(requests,[["/quick-meal",undefined]]);
const send=()=>elements.form.onsubmit({preventDefault(){}});
await Promise.all([send(),send()]);
assert.equal(requests.length,2);
assert.equal(requests[1][1].meal.cal,620);
assert.equal(requests[1][1].estimate,false);
elements.food.value="two slices of toast";elements.food.oninput();
await send();
assert.equal(requests.length,3);
assert.equal(requests[2][0],"/coach");
assert.equal(requests[2][1].provider,"openrouter");
assert(!JSON.stringify(requests[2]).includes("Lunch"));
assert.match(elements.preview.textContent,/220 kcal/);
assert.match(elements.preview.textContent,/Verified/);
assert.equal(elements.credit.textContent,"2 slices");
assert.equal(elements.credit.hidden,false);
await send();
assert.equal(requests[3][1].estimate,true);
elements.food.value="Toast 220/5";elements.food.oninput();
await send();
assert.equal(requests.length,4);
assert.equal(elements.send.textContent,"Confirm another meal");
await send();
assert.equal(requests[4][1].repeat,true);
await elements.undo.onclick();
assert.equal(requests[5][1].action,"undo");
console.log("Dictated drafts, exact amounts and explicit OpenRouter estimate review passed");
