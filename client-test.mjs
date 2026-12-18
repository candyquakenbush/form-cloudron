// SPDX-License-Identifier: AGPL-3.0-only
import vm from "node:vm";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const html = readFileSync(
  new URL("./public/index.html", import.meta.url),
  "utf8",
);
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
function device() {
  const els = {},
    mem = new Map();
  const ctx = vm.createContext({
    document: {
      getElementById: (id) =>
        (els[id] ??= {
          style: {},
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
    location: { protocol: "https:" },
    fetch,
    AbortSignal,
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
