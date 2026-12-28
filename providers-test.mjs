// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import { configured } from "./providers.mjs";
process.env.FORM_ORIGIN = "https://form.example.invalid";
const { handler } = await import("./api.mjs");
const env = {
  OPENAI_API_KEY: "key-open",
  ANTHROPIC_API_KEY: "key-claude",
  GEMINI_API_KEY: "key-google",
  OPENROUTER_API_KEY: "key-router",
  OPENROUTER_MODEL: "test/test",
  COMPATIBLE_API_KEY: "key-compatible",
  COMPATIBLE_MODEL: "sandbox",
  COMPATIBLE_URL: "https://custom.example.invalid/v1/chat/completions",
};
let calls = [],
  response = "ok";
async function mock(url, options) {
  const body = JSON.parse(options.body);
  calls.push({ url, ...options, body });
  if (response === "rate")
    return Response.json(
      { error: { message: "key-sensitive" } },
      { status: 429 },
    );
  const text =
    response === "invalid"
      ? "bad"
      : JSON.stringify({
          reply: "Reply",
          meal: { title: "Toast", cal: 110, pro: 4 },
          log: "sample",
          wurq: "test",
          unexpected: true,
        });
  const result = url.includes("anthropic")
    ? { content: [{ type: "text", text }], stop_reason: "end_turn" }
    : url.includes("openai.com")
      ? {
          output: [
            { type: "message", content: [{ type: "output_text", text }] },
          ],
        }
      : {
          choices: [
            {
              finish_reason: response === "cut" ? "length" : "stop",
              message: { content: text },
            },
          ],
        };
  return Response.json(result);
}
const serve = handler(env, mock);
async function run(provider, extra = {}, fn = serve) {
  let status, value;
  await fn(
    {
      url: provider ? "/coach" : "/capabilities",
      method: provider ? "POST" : "GET",
      headers: {
        origin: process.env.FORM_ORIGIN,
        "content-type": "application/json",
      },
      setEncoding() {},
      async *[Symbol.asyncIterator]() {
        yield JSON.stringify({
          text: "test",
          summary: { day: "today" },
          provider,
          ...extra,
        });
      },
    },
    {
      writeHead(s) {
        status = s;
      },
      end(v) {
        value = JSON.parse(v);
      },
    },
  );
  return { status, value };
}
assert.deepEqual(configured({}), []);
const options = (await run()).value;
assert.equal(options.providers.length, 5);
assert(!JSON.stringify(options).includes("key-"));
assert(!JSON.stringify(options).includes("/chat/completions"));
const image = "data:image/jpeg;base64,AABB";
for (const [id, host, key] of [
  ["api", "api.openai.com", "key-open"],
  ["anthropic", "api.anthropic.com", "key-claude"],
  ["gemini", "generativelanguage.googleapis.com", "key-google"],
  ["openrouter", "openrouter.ai", "key-router"],
  ["compatible", "custom.example.invalid", "key-compatible"],
]) {
  const p = options.providers.find((x) => x.id === id);
  const result = await run(id, {
    model: p.model,
    url: "https://wrong.invalid",
    image: p.images ? image : null,
  });
  assert.equal(result.status, 200);
  assert.equal(result.value.meal.pro, 4);
  assert.equal(result.value.wurq, "test");
  assert(!result.value.unexpected);
  const c = calls.at(-1);
  assert.equal(new URL(c.url).hostname, host);
  assert.equal(c.redirect, "error");
  assert.equal(c.body.model, p.model);
  assert.equal(
    c.headers["x-api-key"] || c.headers.Authorization.replace("Bearer ", ""),
    key,
  );
  assert.equal(JSON.stringify(c.body).includes("AABB"), p.images);
  assert(!JSON.stringify(c.body).includes("key-"));
}
assert.equal((await run("compatible", { image })).status, 400);
assert.equal((await run("anthropic", { model: "different" })).status, 400);
assert.equal((await run("wrong")).status, 400);
assert.equal(
  (await run("api", {}, handler({ GEMINI_API_KEY: "sample" }, mock))).status,
  400,
);
assert.equal(calls.length, 5);
response = "rate";
const failed = await run("gemini");
assert.equal(failed.status, 429);
assert(!JSON.stringify(failed).includes("key-sensitive"));
assert.equal(calls.length, 6);
response = "invalid";
assert.equal((await run("anthropic")).status, 502);
response = "cut";
assert.equal((await run("compatible")).status, 502);
for (const url of [
  "http://custom.invalid/chat/completions",
  "https://x:y@custom.invalid/chat/completions",
  "https://custom.invalid/chat/completions?key=a",
])
  assert.throws(() => configured({ ...env, COMPATIBLE_URL: url }));
console.log(
  "Five provider routes, model checks, photos, no fallback and error redaction passed",
);
response = "ok";
calls.length = 0;
const routerOnly = handler(
  {
    OPENROUTER_API_KEY: "test-only",
    OPENROUTER_MODEL: "example/vision",
    OPENROUTER_IMAGES: "true",
  },
  mock,
);
const available = (await run(null, {}, routerOnly)).value;
assert.deepEqual(
  available.providers.map((p) => p.id),
  ["openrouter"],
);
assert.equal((await run("api", {}, routerOnly)).status, 400);
for (const attachment of [null, image]) {
  const answer = await run("openrouter", { image: attachment }, routerOnly);
  assert.equal(answer.status, 200);
  assert.equal(answer.value.meal.title, "Toast");
  assert.equal(answer.value.wurq, "test");
}
assert.equal(calls.length, 2);
assert(
  calls.every(
    (c) =>
      c.url === "https://openrouter.ai/api/v1/chat/completions" &&
      c.body.model === "example/vision",
  ),
);
assert.equal(calls[1].body.messages[1].content[1].image_url.url, image);
console.log("OpenRouter alone, text and image requests passed");
assert.equal(calls[0].body.reasoning, undefined);
assert.equal(calls[0].body.response_format, undefined);
const flash = handler(
  { ...env, OPENROUTER_MODEL: "qwen/qwen3.5-flash-02-23", OPENROUTER_IMAGES: "true" },
  mock,
);
for (const attachment of [null, image]) {
  const answer = await run("openrouter", { image: attachment }, flash);
  assert.equal(answer.status, 200);
  const { body } = calls.at(-1);
  assert.deepEqual(body.reasoning, { enabled: false });
  assert.deepEqual(body.response_format, { type: "json_object" });
  assert.deepEqual(body.plugins, [{ id: "response-healing" }]);
}
response = "invalid";
assert.equal((await run("openrouter", {}, flash)).status, 502);
console.log("Qwen Flash structured requests and invalid reply handling passed");
const route = "qwen/qwen3.7-flash+google/gemini-2.5-flash-lite";
const ingredients = [
  { name: "estimate", protein_g: 13.5, carbs_g: 20, fat_g: 4, stated_kcal: null },
  { name: "label", protein_g: 6.7, carbs_g: null, fat_g: null, stated_kcal: 122 },
];
let modelUsed = "qwen/qwen3.7-flash";
const routed = handler(
  { ...env, OPENROUTER_MODEL: route, OPENROUTER_IMAGES: "true" },
  async (url, options) => {
    const body = JSON.parse(options.body);
    assert.deepEqual(body.models, route.split("+"));
    assert.equal(body.model, undefined);
    assert.equal(body.response_format.type, "json_schema");
    assert.equal(body.response_format.json_schema.strict, true);
    assert(body.response_format.json_schema.schema.properties.meal.anyOf[0].properties.ingredients);
    const content = JSON.stringify({
      reply: "Review", meal: { title: "Mixed", ingredients, cal: 9999, pro: 0 },
    });
    return Response.json({ model: modelUsed, choices: [{ finish_reason: "stop", message: { content } }] });
  },
);
for (const attachment of [null, image]) {
  const answer = await run("openrouter", { image: attachment, model: route }, routed);
  assert.equal(answer.status, 200);
  assert.deepEqual(answer.value.meal, { title: "Mixed", cal: 292, pro: 20.2, ingredients });
  assert.equal(answer.value.servedBy, modelUsed);
  modelUsed = "google/gemini-2.5-flash-lite";
}
for (const carbs of [null, -1, "5"]) {
  ingredients[0].carbs_g = carbs;
  assert.equal((await run("openrouter", {}, routed)).status, 502);
}
ingredients.length = 0;
assert.equal((await run("openrouter", {}, routed)).status, 502);
console.log("Flash routing, label calories, ingredient maths and invalid meals passed");
const oats={ name:"Oats",stated_kcal:null,protein_g:5,carbs_g:30,fat_g:4 };
const topping={ name:"Topping",stated_kcal:160,protein_g:3,carbs_g:19,fat_g:8 };
const sample={ title:"Breakfast",ingredients:[oats,topping] };
let action="replace";
const correctionHandler=handler({...env,OPENROUTER_MODEL:route},async(url,opts)=>{
  const body=JSON.parse(opts.body);
  assert(body.response_format.json_schema.schema.properties.mealAction);
  const content=JSON.stringify({reply:"OK",mealAction:action,mealNumber:1,ingredientNumber:2,
    meal:{title:"Topping only",ingredients:[{...topping,stated_kcal:69}]}});
  return Response.json({choices:[{finish_reason:"stop", message:{content}}]});
});
const adjust=async text=>(await run("openrouter",{text,summary:{savedMeals:[sample]}},correctionHandler)).value;
const corrected=await adjust("The topping was closer to 60 cals. Can you fix that?");
assert.equal(corrected.meal.cal,236);
assert.deepEqual(corrected.meal.ingredients[0],oats);
assert.equal(corrected.meal.ingredients[1].stated_kcal,60);
assert.equal((await adjust("It was a small sprinkling")).mealAction,"clarify");
action="remove";
assert.equal((await adjust("Remove it")).meal,undefined);
console.log("Explicit calories, retained ingredients and removal without re-logging passed");

// Exercise both callers through /coach. The search sees no private context.
const lookup={product:"Tesco Sample Lasagne 400g",brand:"Tesco",portion:"400g",ingredient:1};
const item={name:lookup.product,protein_g:25,carbs_g:60,fat_g:20,stated_kcal:null};
const base={mealAction:"add",meal:{title:item.name,ingredients:[item]},reply:"A serving",lookup};
const reference={name:lookup.product,url:"https://www.tesco.com/products/sample",basis:"One 400g pack",
  grams:400,kcal:584,protein:29.2,fat:20,carbs:56,multiplier:1};
const citation={url:reference.url,title:reference.name,content:"Per 100g | Per pack 400g | Energy 146kcal | 584kcal | Protein | 7.3g | 29.2g"};
let coach=base,ref=reference,providerCitation=citation,nSearch=0,nCoach=0,mode="";
const webHandler=handler({...env,OPENROUTER_MODEL:route,OPENROUTER_IMAGES:"true"},async(url,opts)=>{
  const body=JSON.parse(opts.body);
  const respond=message=>Response.json({choices:[{finish_reason:"stop",message}]});
  if(!body.plugins?.some(p=>p.id==="web")){nCoach++;return respond({content:JSON.stringify(coach)})}
  nSearch++;
  assert(!opts.body.includes("PRIVATE"));
  assert.equal(url,"https://openrouter.ai/api/v1/chat/completions");
  assert.deepEqual(body.plugins,[{id:"web",engine:"exa",max_results:3,include_domains:["tesco.com"]}]);
  if(mode==="network")throw Error("private credentials");
  if(mode==="limit")return new Response("",{status:429});
  if(mode==="invalid")return respond({content:"Sorry."});
  return respond({content:JSON.stringify(ref),annotations:providerCitation?[{type:"url_citation",url_citation:providerCitation}]:[]});
});
const webMeal=async(text="Log "+item.name,extra={})=>(await run("openrouter",{text,summary:{profile:"PRIVATE",savedMeals:[{title:"PRIVATE"}]},...extra},webHandler)).value;
for(const prefix of ["Log ","Estimate this single new meal for review. "]){
  const a=await webMeal(prefix+item.name);
  assert.equal(a.meal.cal,584);assert.equal(a.meal.pro,29.2);
  assert(a.source.verified);assert.equal(a.meal.est,false);assert.equal(a.source.url,citation.url);
}
assert.equal(nSearch,2);
// The matching nutrition table can be on a different cited product URL.
const {lookupNutrition,lookupTarget}=await import("./nutrition.mjs");
for(const conjunction of ["and","&"]){
  const target=lookupTarget("Pret Chicken Caesar "+conjunction+" Bacon Baguette",null,base);
  const url="https://www.pret.co.uk/products/sample",title="Chicken Caesar and Bacon Baguette";
  const checked=await lookupNutrition(async(_,opts)=>{
    const request=JSON.parse(opts.body);
    assert.match(request.messages[1].content,/Pret Chicken Caesar Bacon Baguette UK/);
    assert.deepEqual(request.plugins[0].include_domains,["pret.co.uk"]);
    const annotations=["",citation.content].map((content,i)=>({type:"url_citation",url_citation:{url:url+i,title,content}}));
    return Response.json({choices:[{message:{content:JSON.stringify({...reference,name:title,url:url+"0"}),annotations}}]});
  },{model:route,key:"fixture"},target);
  assert.equal(checked.source.url,url+"1");
  assert(checked.source.verified);
}
providerCitation={...citation,url:"https://www.tesco.com/shop/products/sample",uncited:true};
coach={...base,lookup:{...lookup,portion:"half"}};
assert.equal((await webMeal("I ate half a "+item.name)).meal.cal,292);
providerCitation=citation;
coach={...base,mealAction:"none",meal:null};
let answer=await webMeal("How many calories in "+item.name+"?");
assert(answer.source.verified&&!answer.meal&&answer.reply.includes("584 kcal"));
coach={...base,meal:{...base.meal,ingredients:[item,oats]}};
answer=await webMeal("Log "+item.name+" plus oats");
assert(answer.source.partial&&answer.meal.est&&answer.meal.cal===760);
coach={...coach,lookup:null};
answer=await webMeal("Estimate this single new meal for review. "+item.name);
assert(answer.source.verified&&!answer.source.partial&&answer.meal.cal===584);
coach=base;
for(const test of [null,{...citation,url:"https://www.tesco.com.evil.example/p"},{...citation,title:"Tesco Sample Pasta 400g"},{...citation,uncited:true,content:""}]){
  providerCitation=test;answer=await webMeal();assert(answer.lookupFailed&&!answer.source);
  assert.equal(answer.meal.cal,520);
}
for(const content of ["","Energy 584kcal Protein 5g","100g 400g 146kcal | 584kcal Protein 29.2g 7.3g"]){
  providerCitation={...citation,content};
  answer=await webMeal();assert(answer.source&&!answer.source.verified&&answer.meal.est);
}
providerCitation=citation;
for(mode of ["network","limit","invalid"]){
  answer=await webMeal();assert(answer.lookupFailed&&!answer.source&&answer.meal.cal===520);
}
mode="";
for(const url of ["javascript:alert(1)","https://tesco.com.evil.example/item","https://evil@tesco.com/product"]){
  ref={...reference,url};providerCitation={...citation,url};assert((await webMeal()).lookupFailed);
}
ref=reference;providerCitation=citation;
const count=nSearch;
for(const text of ["two boiled eggs","150g chicken breast",item.name+" label",item.name+" 620 kcal","Don't search, "+item.name])
  await webMeal(text);
await webMeal(item.name,{image});
coach={...base,mealAction:"replace"};await webMeal();
coach={...base,lookup:null,meal:{title:"Eggs",ingredients:[{...item,name:"Two boiled eggs"}]}};
await webMeal("Two boiled eggs");
assert.equal(nSearch,count);
const modelCount=nCoach;
for(const text of ["Lunch 620/40","620 calories, 40g protein","Log lunch 620 kcal and 40 grams of protein"]){
  answer=await webMeal(text);assert.equal(answer.meal.cal,620);assert.equal(answer.meal.pro,40);assert.equal(answer.meal.est,false);
}
assert.equal(nCoach,modelCount);
console.log("Selective product searches, private context isolation, evidence, portions, failures and exact figures passed");
