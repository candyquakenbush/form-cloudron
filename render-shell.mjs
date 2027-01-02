// SPDX-License-Identifier: AGPL-3.0-only
import {readFileSync} from "node:fs";
// Keep the editor self-contained for offline use. Inline the same dependency-free
// workout projection that the Worker uses, scoped away from legacy editor code.
export function editorHTML(){
  const read=file=>readFileSync(new URL(file,import.meta.url),"utf8");
  const source=read("./workouts.mjs").replace(/^export /gm,"");
  if(/<\/script/i.test(source))throw Error("Unsafe inline script");
  return read("./public/index.html").replace("/* workout projection */",()=>
    "const workoutView=(()=>{\n"+source+"\nreturn {completed,briefNote,logText};})();");
}
