// SPDX-License-Identifier: AGPL-3.0-only
// Read-only demand estimates. No access to the schedule, nutritional targets or chat.
const muscles = [
  [
    "Quads & glutes",
    /squat|thruster|lunge|wall ?ball|step ?up|leg (press|extension)|hip thrust|box jump|karen/,
  ],
  [
    "Hamstrings & posterior chain",
    /deadlift|\brdl\b|leg curl|hamstring|hip thrust|back extension|kettlebell swing|kb swing|good morning|\bcleans?\b|snatch/,
  ],
  [
    "Chest & shoulders",
    /bench|pec deck|chest (fly|press)|lateral raise|delt|shoulder press|overhead|push ?up|hspu|\bdips?\b|jerk|thruster|wall ?ball|snatch|push press|devil.?s? press|karen/,
  ],
  [
    "Back & pulling",
    /pull ?up|chin ?up|pull ?down|lat pullover|face pull|muscle ?up|\bbmus?\b|(?:pendlay|barbell|dumbbell|cable|lateral|supported|bent over|seated|ring|db|inverted|machine) rows?\b|rows? \((?:barbell|cable|dumbbell|machine)/,
  ],
  [
    "Core",
    /plank|sit ?up|toes? to bar|\bttb\b|\bt2b\b|hollow|v ?up|ab wheel|knee raise|leg raise|russian twist|dead bug|pallof/,
  ],
];
const areas = [
  "Lower-body strength",
  "Dumbbell work",
  "Leg-heavy conditioning",
  "Bar muscle-ups",
  "Olympic lifting",
];
const modes = ["Aerobic", "Mixed conditioning", "High-intensity"];
const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const normal = (s) =>
  String(s || "")
    .toLowerCase()
    .replace(/[-–‑]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const short = (s) => s.replace(/\s+/g, " ").trim().slice(0, 120);
const bmu = /bar muscle ?ups?|\bbmus?\b/;
const dbMove = /\b(?:dbs?|dumbbells?)\b/;
const legWod = /wall ?balls?|thrusters?|burpees?|\brun(?:ning|s)?\b|loaded lunges?|\bkaren\b/;
const lower = /\b(?:front squat|back squat|deadlift)s?\b|^squat \(barbell\)/;
const oly = /\b(?:cleans?|jerks?|snatch(?:es)?)\b/;
const engine =
  /\b(amrap|emom|metcon|circuit|intervals?|for time|rounds? for time|wod|crossfit|sprints?)\b/;
const excluded =
  /\b(?:skipped|skip|plan(?:ned)?|tomorrow|target|prescribed|instead of|didn.t|did not|no|not|couldn.t|warm ?up|will do|want to|rest day|scaled from|substituted|avoided)\b/i;
const hard =
  /\brpe\s*[:=]?\s*(?:[89]|10)(?:\.\d+)?\b|\ball out\b|\bmaximal effort\b|\bvery hard\b/;
const empty = () => [0, 0, 0, 0, 0];
// Dumbbell loads must be next to the movement, never a barbell load elsewhere
// in a mixed session. Preserve the load context in the evidence line.
function dumbbell(t) {
  for (const part of t.split(/[,;]|\band\b|\bthen\b/)) {
    if (!dbMove.test(part) || !/snatch|clean|front squat|thruster|devil|lunge|push press|maker|cluster|hang to overhead/.test(part)) continue;
    if (/barbell|incline|curl|lateral raise|bench|failed|instead|prescribed|target|\brx\s*:/.test(part)) continue;
    const kg = [...part.matchAll(/\b(\d+(?:\.\d+)?)\s*kg\b/g)];
    if (kg.length !== 1 || /combined|total weight|pair weighing/.test(part)) return "Unknown load";
    return +kg[0][1] >= 22.5 ? "Heavy" : "Lighter";
  }
}
function mode(text) {
  if (
    /\b(?:easy|steady|zone ?2|z2|conversational)\b/.test(text) &&
    /run|cycl|bike|row|swim|jog|ride|aerobic|cardio|ski|erg/.test(text) &&
    !engine.test(text)
  )
    return 0;
  if (
    hard.test(text) &&
    /sprint|short intervals?|hiit|tabata|\b\d{1,2}\s*(?:sec|s\b)/.test(text)
  )
    return 2;
  if (
    /amrap|emom|metcon|circuit|intervals?|hiit|for time|\b(?:karen|helen|fran|grace)\b/.test(
      text,
    )
  )
    return 1;
  return -1;
}
function duration(text) {
  // Only timed work blocks. Do not use class lengths, splits, transitions or rests.
  const clock = text.match(
    /(?:amrap|metcon|conditioning|active(?: time)?|elapsed|duration)\s*[·:–-]?\s*(\d{1,2}):([0-5]\d)\b/i,
  );
  if (clock) return +clock[1] + clock[2] / 60;
  const block = text.match(/\b(?:amrap|emom)\s*(\d{1,2})(?![\d:.])/i);
  if (
    block &&
    !/\b(?:amrap|emom)\s*\d+\s*(?:s\b|seconds?|sec|rounds?|reps?|x\b)/i.test(
      text,
    )
  )
    return +block[1];
  if (/class|rest|transition|cap\b|every\b|\d\s*[x×]\s*\d/i.test(text))
    return null;
  const m = text.match(/\b(\d{1,3})\s*(?:minutes?|mins?\b)/i);
  return m ? +m[1] : null;
}
function timing(text, source) {
  if (/\bactive(?: time)?\b/i.test(text)) return source + " · active time";
  if (/\belapsed\b/i.test(text)) return source + " · elapsed time";
  return source;
}
function lift(name, score) {
  const m = score.match(
    /^(\d+)\s*[x×]\s*(\d+)\s*@\s*(\d+(?:\.\d+)?(?:,\s*\d+(?:\.\d+)?)*)\s*kg$/i,
  );
  if (!m || (!lower.test(normal(name)) && !oly.test(normal(name)))) return;
  const loads = m[3].split(",").map(Number);
  if (
    !+m[1] ||
    !+m[2] ||
    !loads.every((x) => x > 0) ||
    ![1, +m[1]].includes(loads.length)
  )
    return;
  return {
    key: "board:" + normal(name) + ":" + m[1] + "x" + m[2],
    value: Math.max(...loads),
    unit: "kg",
  };
}
function gymLift(name, sets) {
  if (!sets.length || !sets.every(([kg, reps]) => kg > 0 && reps > 0)) return;
  if (
    dbMove.test(normal(name)) &&
    sets.every(([kg]) => kg === sets[0][0]) &&
    sets[0][0] >= 22.5
  )
    return {
      key: "db:" + normal(name) + ":" + sets.length + "@" + sets[0][0],
      value: sets.reduce((n, row) => n + row[1], 0),
      unit: "reps",
    };
  if (!/squat|deadlift|clean|jerk|snatch/.test(normal(name))) return;
  return {
    key: "hevy:" + normal(name) + ":" + sets.map((s) => s[1]).join(","),
    value: Math.max(...sets.map((s) => s[0])),
    unit: "kg",
  };
}
function benchmark(name, score) {
  // Named benchmarks only, unqualified Rx and a complete time. No generic WOD scores.
  if (!/^(karen|helen|fran|grace|isabel|diane|elizabeth)$/i.test(name)) return;
  const m = score.match(/^(\d{1,2}):([0-5]\d)\s+rx$/i);
  if (m)
    return { key: "rx:" + normal(name), value: 60 * +m[1] + +m[2], unit: "s" };
}
// Only compare explicitly reported linked runs. Total reps and attempts
// don't tell us how many were linked.
function linkedRun(text) {
  const t = normal(text);
  if (
    !bmu.test(t) ||
    excluded.test(t) ||
    /attempt|fail|miss|assisted|banded|jumping|ring muscle|strict|goal|aim|try|trying/.test(
      t,
    )
  )
    return;
  const match = t.match(
    /\b(\d{1,2})\s+(?:linked|consecutive|unbroken)\s+(?:bar muscle ?ups?|bmus?)\b|\b(\d{1,2})\s+(?:bar muscle ?ups?|bmus?)\s+(?:in a row|unbroken|linked|consecutive)\b|^(?:bar muscle ?ups?|bmus?)\s*[·:]\s*(\d{1,2})\s+(?:linked|consecutive|unbroken)$/,
  );
  const value = Number(match?.[1] || match?.[2] || match?.[3]);
  if (value >= 2) return { key: "linked-bmu", value, unit: "linked" };
}
function bmuStats(text, context) {
  const t = normal(text);
  if (!bmu.test(t) || excluded.test(t)) return {};
  const attempts = Number(
    t.match(/\b(\d+) (?:failed )?(?:(?:bar muscle ?ups?|bmus?) )?attempts?/)?.[1],
  );
  if (/attempt|fail|miss|assisted|banded|jumping/.test(t))
    return attempts ? { attempts } : {};
  const linked = Number(
    t.match(/\b(?:including|with|and)\s+(\d+)\s+(?:linked|consecutive|unbroken)\b/)?.[1],
  );
  const run = linkedRun(t) ||
    (linked >= 2 ? { key: "linked-bmu", value: linked, unit: "linked" } : undefined);
  const singles = Number(
    t.match(/\b(\d+) (?:(?:bar muscle ?ups?|bmus?) )?singles?/)?.[1],
  );
  const explicit = Number(
    t.match(/\b(\d+) successful (?:bar muscle ?ups?|bmus?)\b/)?.[1],
  );
  const repeated = t.match(
    /\b(\d+) sets? of (\d+) (?:linked|consecutive|unbroken) (?:bar muscle ?ups?|bmus?)\b/,
  );
  const generic = Number(
    t.match(/\b(\d+) (?:bar muscle ?ups?|bmus?)\b/)?.[1],
  );
  const best = repeated ? +repeated[2] : run?.value || (singles ? 1 : 0);
  const successes = explicit ||
    (repeated ? +repeated[1] * +repeated[2] : (singles || 0) + (run?.value || 0)) ||
    generic;
  return {
    ...(attempts ? { attempts } : {}),
    ...(successes ? { successes } : {}),
    ...(singles ? { singles } : {}),
    ...(best ? { best } : {}),
    ...(context && successes ? { inConditioning: true } : {}),
    run,
  };
}
// Only attach splits to a single matching, explicitly Rx benchmark.
function pacing(report, name) {
  if (!normal(report).includes(normal(name))) return;
  const match=report.match(/(?:round )?splits?\s*[:=]\s*((?:\d{1,2}:[0-5]\d\s*[,/]\s*)+\d{1,2}:[0-5]\d)/i);
  if (!match) return;
  const seconds=match[1].split(/[,/]/).map(t=>{const [m,s]=t.split(":").map(Number);return m*60+s;});
  if(seconds.some(t=>t<=0))return;
  return {count:seconds.length,spread:Math.max(...seconds)-Math.min(...seconds)};
}
function compare(now, prev) {
  if (!prev || prev.ambiguous) return "";
  const delta = +(now.value - prev.value).toFixed(2);
  if (now.unit === "linked")
    return " · " + now.value + " linked vs " + prev.value + " on " + prev.date;
  if (now.unit === "reps")
    return (
      " · " +
      now.value +
      " total reps vs " +
      prev.value +
      " on " +
      prev.date +
      " at the same weight and set count"
    );
  const change = !delta
    ? "unchanged"
    : now.unit === "s"
      ? Math.abs(delta) + " s " + (delta < 0 ? "faster" : "slower")
      : (delta > 0 ? "+" : "") + delta + " kg";
  return (
    " · " +
    (now.unit === "kg" ? "top load " : "Rx time ") +
    change +
    " vs " +
    prev.date +
    " (" +
    (prev.unit === "kg" ? prev.value + " kg" : prev.value + " s") +
    ")" + (now.pace && prev.pace?.count===now.pace.count ?
      " · split range "+now.pace.spread+" s vs "+prev.pace.spread+" s" : "")
  );
}

// Resolve corrections at read time so a later sync or undo preserves the import.
// Only one exact movement match can be corrected. Ambiguous imports stay intact.
export function reviewedDay(day, workouts) {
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

function analyseWeek(db, dates, today, index, state) {
  const { prior, records } = state;
  const totals = empty(),
    evidence = muscles.map(() => new Set()),
    rx = areas.map(() => []),
    blocks = modes.map(() => []);
  const trained = [],
    rest = [],
    unknown = [],
    demanding = [],
    clashes = [],
    incomplete = new Set();
  let streak = state.streak,
    longest = 0,
    previous = state.previous,
    dbConditioning = false;
  for (const [i, k] of dates.entries()) {
    if (k > today) break;
    const {day:d,workouts,check} = reviewedDay(db.days[k]||{},index.hevy.get(k)||[]),
      day = weekdays[i],
      report = index.wurq.get(k)?.text || "";
    const row = {date:k, areas:areas.map(()=>[]), modes:[], types:[], v:0};
    if(check) row.check="Check the movement name and corrected sets against the import.";
    records.push(row);
    const sessions = [],
      seen = new Set(),
      byMode = new Map();
    const board = (d.neon || []).filter(([, p]) =>
      p.some(([, s]) => s && !/^(?:\(Deleted workout\)|dns|did not start)$/i.test(s)),
    );
    const scaled = /\bscaled\b|not rx/i.test(d.note || "");
    const logged = d.status === "Done" || d.classLogged === true;
    const notes = logged
      ? [!d.performed && !d.classLogged && !board.length && !report && d.actual, d.note]
          .filter(Boolean)
          .join("\n")
      : "";
    const classPlan = logged ? d.performed?.text : "";
    const programme =
      logged && !scaled && d.performed?.text
        ? d.performed.text.split(
            /programming notes|movement goals|scaling options|kilograms:|\brx\s*:/i,
          )[0]
        : "";
    const addBlock = (m, min, why, estimate = false) => {
      if (m < 0) return;
      const old = byMode.get(m);
      if (why==="WurQ" && old && min && old.why!=="Diary") {
        byMode.set(m,{day,min,why,estimate});
        return;
      }
      if (
        !old ||
        (!estimate && old.estimate) ||
        (!old.min && min && (old.estimate || !estimate))
      )
        byMode.set(m, { day, min, why, estimate });
    };
    function session(type) {
      const volume = empty(),
        labels = muscles.map(() => new Set());
      const s = { type, volume, labels, effort: false, heavy: false, work: 0 };
      sessions.push(s);
      s.move = (name, n, example, est = false) => {
        const t = normal(name);
        muscles.forEach(([, rule], j) => {
          if (!rule.test(t)) return;
          volume[j] += n * (j === 2 && /wall ?ball|snatch/.test(t) ? 0.5 : 1);
          labels[j].add((est ? "≈ " : "") + short(example));
        });
      };
      return s;
    }
    function exposure(n, detail, result, est = false) {
      const line = day + " · " + (est ? "Class format · " : "") + short(detail);
      if (rx[n].some(x => x.line === line)) return;
      const delta = result ? compare(result, prior.get(result.key)) : "";
      rx[n].push({ line:line + delta, result, est });
      if (!est) row.areas[n].push({detail:short(detail),result,delta});
    }
    function classify(name, detail, result, context = false, est = false) {
      const t = normal(name);
      if (lower.test(t) && !dbMove.test(t) && !context && !/attempt|missed|failed/.test(t))
        exposure(0, detail, result, est);
      const load = !est && !/attempt|missed|failed/.test(t) && dumbbell(t);
      if (load) {
        dbConditioning ||= context && load === "Heavy";
        exposure(1, load + (context ? " conditioning · " : " practice · ") + detail, result);
      }
      if (legWod.test(t) && context) exposure(2, detail, result, est);
      if (bmu.test(t)) {
        const stats = !est ? bmuStats(t, context) : {};
        const run = stats.run;
        if (!est) {
          const gym = row.gym ??= {};
          for (const key of ["attempts", "successes", "singles", "best"])
            if (stats[key]) gym[key] = Math.max(gym[key] || 0, stats[key]);
          if (stats.inConditioning) gym.inConditioning = true;
        }
        const kind = /attempt|miss|failed/.test(t) ? "Attempts" : run ? run.value + " linked" :
          /single/.test(t) ? "Singles" : /technique|drill|practice/.test(t) ? "Technique" : "";
        exposure(3, (kind ? kind+" · " : "") + detail + (context ? " · conditioning" : ""), run, est);

      }
      if (
        oly.test(t) &&
        !/\bclean (?:singles? on the bar|reps?|form)\b/.test(t) &&
        !dbMove.test(t) &&
        !/devil|kettlebell|\bkb\b|dumbbell/.test(t)
      )
        exposure(4, (context ? "Conditioning" : /technique|drill/.test(t) ? "Technique" :
          /single|× 1\b|x 1\b/.test(t) ? "Singles" : "Lifting") + " · " + detail, result, est);
    }
    for (const h of workouts) {
      const id = h.id || JSON.stringify([h.title, h.ex]);
      if (seen.has(id)) continue;
      seen.add(id);
      const s = session("Hevy");
      if (/v[ -]?taper/i.test(h.title)) row.v++;
      for (const [name, all] of h.ex) {
        const rows = all.filter(([, r]) => r > 0),
          n = rows.length;
        const weights = rows.map((r) => r[0]).filter((x) => x > 0);
        const kg = weights.length ? Math.max(...weights) : null;
        const stat =
          name +
          " · " +
          (n
            ? n +
              (n === 1 ? " set" : " sets") +
              (kg
                ? (/assisted/i.test(name)
                    ? " · assistance up to "
                    : " · top ") +
                  kg +
                  " kg"
                : "")
            : "duration or reps unknown");
        if (
          !n &&
          (!all.length || !/plank|hold|run|bike|cycling|swim/i.test(name))
        )
          continue;
        const loaded =
          n >= 4 &&
          kg &&
          lower.test(normal(name)) &&
          rows.every((r) => r[0] > 0 && r[1] >= 3);
        s.move(name, (n || 0.5) + (loaded ? 1 : 0), stat);
        s.work += n;
        if (loaded) s.heavy = true;
        const detail =
          n && n <= 10
            ? name +
              " · " +
              rows
                .map(([w, r]) => (w > 0 ? w + " kg × " + r : r + " reps"))
                .join(", ")
            : stat;
        classify(
          name + (kg ? " " + kg + " kg" : ""),
          detail,
          gymLift(name, rows),
        );
      }
      const mt = mode(normal(h.title));
      if (mt >= 0)
        addBlock(mt, duration(h.title), timing(h.title, "Hevy title"), true);
      if (!s.work) incomplete.add(day);
    }
    const classType =
      board.length || d.classLogged || programme
        ? "CrossFit"
        : report
          ? "WurQ"
          : "Diary";
    const extra = board.length || logged || report;
    // Do not label a wearable or a supplement as another lifting session.
    const supporting = seen.size && !board.length && !programme && !d.classLogged && (report || d.actual==="Supplement");
    if (extra) {
      let s = session(classType);
      const movements = new Set();
      for (const [b, [, pairs]] of board.entries()) {
        if (b > 0) s = session(classType);
        for (const [name, score] of pairs) {
          if (!score || score === "(Deleted workout)") continue;
          const text = name + " · " + score,
            t = normal(name),
            result = lift(name, score) || (!scaled && benchmark(name, score));
          if(result?.unit==="s" && board.length===1) result.pace=pacing(report,name);
          const n = score.match(/^(\d{1,2})\s*[x×]\s*([1-9]\d*)\b/i);
          if (/^(?:dnf|failed|dns|0 reps?)$/i.test(score)) continue;
          const wod = /\bwod\b/.test(t);
          // A score against a class title cannot verify its listed movements or loads.
          if ((wod || engine.test(t)) && !benchmark(name,score)) {
            incomplete.add(day);
            addBlock(1,null,"Scored class · format only",true);
            if (!scaled) classify(t,"Programme only",undefined,true,true);
            continue;
          }
          if (wod && !programme) incomplete.add(day);
          movements.add(t);
          const loaded =
            result?.unit === "kg" &&
            n &&
            +n[1] >= 4 &&
            +n[2] >= 3 &&
            lower.test(t);
          s.move(name, n ? Math.min(20, +n[1]) + (loaded ? 1 : 0) : 1, text);
          if (loaded) s.heavy = true;
          if (!excluded.test(score) && hard.test(normal(score)))
            s.effort = true;
          const actual = dbMove.test(t) ? t.replace(/\d+(?:\.\d+)?\s*kg/g,"")+" "+normal(score) : text;
          classify(actual, text, result, wod || engine.test(t) || !!benchmark(name, score));
          const m = result?.unit==="s" ? 1 : mode(t);
          if (m === 2) s.effort = true;
          if (m >= 0 || (wod && /^\d+\s*\+\s*\d+/.test(score))) {
            const time = score.match(/^(\d+):([0-5]\d)(?:\s|$)/);
            addBlock(
              m >= 0 ? m : 1,
              time ? +time[1] + +time[2] / 60 : null,
              short(text),
              m < 0,
            );
          }
        }
      }
      const observed = notes + "\n" + report;
      const lines = [
        ...new Set(
          observed
            .split(/[\n;]|\.\s+/)
            .filter((x) => x.trim() && !excluded.test(x)),
        ),
      ];
      const hasMetcon = !!programme && engine.test(normal(programme));
      for (const line of lines) {
        const t = normal(line),
          m = mode(t);
        if (/\brx\s*:|\b(?:goal|aim|intended|aiming for)\b/.test(t)) continue;
        if (report.includes(line) && notes.trim() && dumbbell(normal(notes)) && dumbbell(t)) continue;
        if (m >= 0) {
          const source = report.includes(line) ? "WurQ" : "Diary";
          addBlock(m, duration(line), timing(line, source));
        }
        if (m === 2 || hard.test(t)) s.effort = true;
        if (/splits?|transitions?|mandatory rest|pacing/.test(t) && report.includes(line))
          row.metrics=short(line);
        const n = t.match(/\b(\d{1,2})\s*(?:sets?\b|[x×]\s*\d+)/);
        const overlap = [...movements].some((x) => t.includes(x));
        if (
          !overlap &&
          !(report.includes(line) && (notes.trim() || board.length))
        ) {
          const effort =
            hard.test(t) ||
            (legWod.test(t) &&
              /\b(?:[3-9]\d|1\d\d) (?:wall ?balls?|thrusters?)/.test(t));
          const reps = Number(t.match(/\b(\d{1,3}) (?:air squats?|wall balls?|burpees?|thrusters?|lunges?|push ups?)/)?.[1]);
          s.move(line, n ? Math.min(20, +n[1]) + Number(hard.test(t)) : reps >= 30 ? Math.min(6,reps/20) : effort ? 3 : 0.5, line);
        }
        classify(
          t,
          line,
          undefined,
          engine.test(t) ||
            /under fatigue|under time|rounds|pacing/.test(t) || /conditioning/.test(t),
        );
      }
      if (scaled && classPlan) {
        incomplete.add(day);
        if (!byMode.size && mode(normal(classPlan.split(/programming notes|movement goals/i)[0]))===1)
          addBlock(1,null,"Scaled class · format only",true);
      }
      if (programme) {
        const t = normal(programme),
          m = Math.min(1, mode(t));
        if (
          m >= 0 &&
          (!byMode.size || (byMode.get(m)?.estimate && !byMode.get(m)?.min))
        )
          addBlock(m, null, "Class format only", true);
        for (const line of programme.split("\n")) {
          const token = normal(line);
          if (
            !token ||
            excluded.test(token) ||
            /\b(?:rx|beg|int|sc)\b|\bkg\b/i.test(token)
          )
            continue;
          if ([...movements].some((x) => token.includes(x))) continue;
          s.move(line, 0.5, line, true);
          classify(token, line, undefined, hasMetcon, true);
        }
        incomplete.add(day);
      }
      if (
        !board.length &&
        !programme &&
        (!lines.length || (!s.volume.some(Boolean) && !byMode.size))
      )
        incomplete.add(day);
    }
    if (!sessions.length) {
      (d.status === "Rest" || d.rest === true ? rest : unknown).push(day);
      streak = 0;
      previous = [];
      continue;
    }
    if (byMode.has(2) && byMode.has(1) && byMode.get(1).estimate) byMode.delete(1);
    if (byMode.has(2) && byMode.has(1) && report && byMode.get(1).why==="WurQ") {
      const high=byMode.get(2);
      high.min ??= byMode.get(1).min;
      high.why += " · WurQ block";
      byMode.delete(1);
    }
    row.trained = true;
    row.scaled = scaled;
    if (seen.size && (board.length || notes.trim()) && sessions.filter(x=>x.volume.some(Boolean)).length>1) {
      const gym=sessions.filter(x=>x.type==="Hevy");
      const other=sessions.filter(x=>x.type!=="Hevy");
      if(gym.some(g=>other.some(o=>o.volume.some((v,j)=>v>=2 && g.volume[j]>=2)))) {
        row.check="Check whether the gym and diary entries overlap.";
        incomplete.add(day);
      }
    }
    row.modes = [...byMode].filter(([,b])=>!b.estimate).map(([m])=>m);
    trained.push(day);
    longest = Math.max(longest, ++streak);
    // Sum independently identified sessions from one source, then take the
    // strongest source total so diary/WurQ supplements cannot duplicate imports.
    const sourceTotals = new Map();
    for (const s of sessions) {
      const source = sourceTotals.get(s.type) || empty();
      s.volume.forEach((value, j) => (source[j] += value));
      sourceTotals.set(s.type, source);
    }
    for (let j = 0; j < muscles.length; j++) {
      totals[j] += Math.max(...[...sourceTotals.values()].map((x) => x[j]));
      for (const s of sessions)
        for (const label of s.labels[j]) evidence[j].add(day + " · " + label);
    }
    for (const [m, b] of byMode) blocks[m].push(b);
    const current = [];
    for (const s of sessions) {
      const reason = s.effort
        ? "reported hard effort"
        : s.heavy
          ? "loaded lower-body work"
          : s.work >= 15
            ? "high-volume lifting"
            : null;
      if (!(supporting && s.type!=="Hevy")) row.types.push(reason || (s.type==="Hevy" ? (s.work <= 5 ? "Short lifting" : "Lifting") :
        row.modes.length ? modes[row.modes[0]] : row.areas[3].length ? "Gymnastics" : s.type));
      if (!reason) continue;
      const item = { day, type: s.type, reason, volume: s.volume, conditioning:row.modes.length>0 };
      // A manual description or WurQ report alone cannot establish a second session.
      if (current.length && !board.length && !d.classLogged && !programme)
        continue;
      for (const p of [...previous, ...current]) {
        const overlap = muscles.findIndex(
          (_, j) => s.volume[j] >= 3 && p.volume[j] >= 3,
        );
        if (p.reason==="reported hard effort" && reason===p.reason && p.day!==day && p.conditioning && row.modes.length)
          clashes.push(p.day+" and "+day+" both included demanding conditioning.");
        else if (overlap >= 0)
          clashes.push(
            p.day +
              " " +
              p.type +
              " and " +
              day +
              " " +
              s.type +
              " both loaded " +
              muscles[overlap][0].toLowerCase() +
              ". Check recovery before repeating.",
          );
      }
      current.push(item);
      demanding.push(day + " · " + s.type + " · " + reason);
    }
    row.demand = current.length;
    row.clashes = clashes.filter(x=>x.includes("and "+day+" "));
    previous = current;
  }
  state.previous = previous.map(p=>({...p, day:"Previous "+p.day}));
  state.streak = streak;
  for (const row of records.slice(-7).filter(r=>r.date>=dates[0])) {
    for (const {result:r} of row.areas.flat()) {
      if (!r) continue;
      const old = prior.get(r.key);
      if (old?.date === row.date && old.value !== r.value) old.ambiguous = true;
      else if (old?.date !== row.date) prior.set(r.key,{...r,date:row.date});
    }
  }
  if(dates[6]<state.start)return;
  const development = rx.map((items, i) => ({
    name: areas[i],
    status:
      i === 1 && items.length
        ? dbConditioning
          ? "In conditioning"
          : items.find(x=>x.line.includes(" conditioning · "))?.line.split(" · ")[1] || "Practice"
        : items.some((x) => !x.est)
          ? "Recorded"
          : items.length
            ? "Class format"
            : "No record",
    detail: items
      .map(
        (x) =>
          x.line,
      )
      .join("\n"),
  }));
  const coverage = muscles.map(([name], i) => ({
    name,
    status:
      totals[i] >= 6
        ? "Hard"
        : totals[i] >= 3
          ? "Moderate"
          : totals[i]
            ? "Light"
            : "No record",
    detail: [...evidence[i]].slice(0, 6).join("\n"),
  }));
  const conditioning = blocks.map((items, i) => {
    const known = items.filter((x) => !x.estimate && x.min > 0),
      minutes = Math.round(known.reduce((total, x) => total + x.min, 0));
    return {
      name: modes[i],
      status: items.length && items.every(x=>x.estimate)
        ? "Estimated · "+items.length+(items.length===1?" day":" days")
        : items.length
        ? items.length +
          (items.length === 1 ? " day" : " days") +
          (minutes
            ? " · ≈" +
              minutes +
              " min" +
              (known.length < items.length ? " · " + (items.length-known.length) + " unknown" : "")
            : "")
        : "No record",
      detail: items
        .map(
          (x) =>
            x.day +
            " · " +
            x.why +
            " · " +
            (x.min ? "≈" + Math.round(x.min) + " min" : "time unknown") +
            (x.estimate ? " (estimated)" : ""),
        )
        .join("\n"),
    };
  });
  return {
    coverage,
    conditioning,
    development,
    load: {
      trained,
      rest,
      unknown,
      longest,
      demanding,
      clashes,
      incomplete: [...incomplete],
    },
    measurements:records.filter(r=>r.date>=dates[0] && r.metrics).map(r=>[r.date,r.metrics]),
    checks:records.filter(r=>r.date>=dates[0] && r.check).map(r=>r.date+" · "+r.check),
    gymnastics:records.filter(r=>r.date>=dates[0] && r.gym).map(r=>({date:r.date,...r.gym})),
    sessions:records.filter(r=>r.date>=dates[0] && r.trained).map(r=>[r.date,r.types,r.scaled?"Scaled":null]),
  };
}

// The Durable Object replaces its decoded view whenever the diary revision
// changes. Keep only sparse past exposure summaries on that immutable view.
const archived = new WeakMap();
function previousExposures(db,index,before,revision) {
  let cache = revision && archived.get(db);
  if (!cache || cache.revision!==revision) {
    const dates=new Set([...index.hevy.keys(),...index.wurq.keys()]);
    for(const [date,d] of Object.entries(db.days))
      if(d?.status==="Done" || d?.classLogged || d?.neon?.length) dates.add(date);
    cache={dates:[...dates].sort().reverse(),rows:new Map(),revision};
    if(revision) archived.set(db,cache);
  }
  const latest=areas.map(()=>null);
  let lastHeavy;
  for(const date of cache.dates) {
    if(date>=before) continue;
    if(!cache.rows.has(date)) {
      const state={start:before,records:[],prior:new Map(),previous:[],streak:0};
      analyseWeek(db,[date],date,index,state);
      const row=state.records[0];
      cache.rows.set(date,row.areas.map(items=>items.map(x=>x.detail)));
    }
    const details=cache.rows.get(date);
    details.forEach((items,i)=>{
      if(items.length && !latest[i]) latest[i]={date,detail:items.join(" · ")};
    });
    if(!lastHeavy && details[1].some(x=>x.startsWith("Heavy conditioning"))) lastHeavy=date;
    if(lastHeavy && latest.every(Boolean)) break;
  }
  return {latest,lastHeavy};
}

export function weeklyOverview(db, dates, today, sets, index, end, shift, snapshot, revision) {
  const state = {start:dates[0],records:[],prior:new Map(),previous:[],streak:0};
  let view;
  for(let offset=-84;offset<=0;offset+=7) {
    view = analyseWeek(db,dates.map(d=>shift(d,offset)),today,index,state);
  }
  const start = shift(end,-27);
  const history = state.records.filter(r=>r.date<=end);
  const recent = history.filter(r=>r.date>=start);
  const older = history.filter(r=>r.date<start && r.date>=shift(start,-28));
  const count = (rows,fn)=>rows.filter(fn).length;
  const archive = previousExposures(db,index,shift(dates[0],-84),revision);
  const areas28 = areas.map((name,i)=>{
    const hits = r=>r.areas[i].length;
    const last = history.findLast(hits);
    const comparison = recent.flatMap(r=>r.areas[i]).findLast(x=>x.delta);
    return {name,days:count(recent,hits),previousDays:count(older,hits),
      last:last?.date ?? archive.latest[i]?.date, evidence:last?.areas[i].map(x=>x.detail).join(" · ") ?? archive.latest[i]?.detail,
      comparison:comparison ? comparison.detail+comparison.delta : null};
  });
  const lastSaturday = shift(end,-((new Date(end).getUTCDay()+1)%7));
  const weeks = Array.from({length:4},(_,i)=>{
    const k=shift(lastSaturday,-7*i);
    const w=snapshot(k);
    const days=history.filter(r=>r.date>=w.start && r.date<=k);
    return {start:w.start,done:w.groups.slice(0,3).map(g=>g.done),
      unknown:count(days,r=>!r.trained && db.days[r.date]?.status!=="Rest" && !db.days[r.date]?.rest)};
  });
  const targets = sets.groups.slice(0,3).map(({name,min},i)=>({name,min,
    reached:count(weeks,w=>w.done[i]>=min),
    uncertain:count(weeks,w=>w.done[i]<min && w.unknown>0)}));
  const heavy=r=>r.areas[1].some(x=>x.detail.startsWith("Heavy conditioning"));
  const rolling={start,end,weeks,targets,areas:areas28,
    vTaper:recent.reduce((n,r)=>n+r.v,0),heavyDays:count(recent,heavy),
    lastHeavy:history.findLast(heavy)?.date ?? archive.lastHeavy,mixedDays:count(recent,r=>r.modes.includes(1)),
    demanding:recent.reduce((n,r)=>n+(r.demand||0),0),previousDemanding:older.reduce((n,r)=>n+(r.demand||0),0),
    trainingDays:count(recent,r=>r.trained),previousDays:count(older,r=>r.trained),
    unknown:count(recent,r=>!r.trained && db.days[r.date]?.status!=="Rest" && !db.days[r.date]?.rest),
    overlaps:recent.flatMap(r=>r.clashes||[]).length};
  const best=targets.slice().sort((a,b)=>b.reached-a.reached)[0];
  rolling.highlights=[rolling.vTaper+" V-taper sessions logged in 28 days."];
  if(best.reached) rolling.highlights.push(best.name+" reached the minimum in "+best.reached+" of 4 completed weeks.");
  const change=areas28.find(a=>a.comparison);
  const loadChange=rolling.demanding-rolling.previousDemanding;
  const skill=areas28.slice(3).find(a=>Math.abs(a.days-a.previousDays)>=3);
  if(change) rolling.highlights.push(change.comparison);
  else if(targets.some(t=>4-t.uncertain-t.reached>=2)) rolling.highlights.push(targets.find(t=>4-t.uncertain-t.reached>=2).name+" fell short in at least two fully logged weeks.");
  else if(rolling.overlaps>=2) rolling.highlights.push(rolling.overlaps+" possible overlaps to review.");
  else if(skill) rolling.highlights.push(skill.name+" logged on "+skill.days+" days vs "+skill.previousDays+" in the previous 28 days.");
  else if(Math.abs(loadChange)>=4) rolling.highlights.push(rolling.demanding+" demanding sessions logged vs "+rolling.previousDemanding+" in the previous 28 days.");
  else if(rolling.trainingDays && !rolling.heavyDays) rolling.highlights.push("No heavy dumbbell conditioning confirmed.");
  const met=sets.groups.slice(0,3).filter(g=>!g.left).map(g=>g.name.toLowerCase());
  const gaps=sets.groups.slice(0,4).filter(g=>g.left);
  const summary=[met.length ? "Minimum reached for "+met.join(" and ")+"." :
    view.load.trained.length ? view.load.trained.length+" training days logged." : "No training recorded this week."];
  const priorities=[];
  const warning=recent.slice(-2).filter(r=>r.date>=dates[0]).flatMap(r=>r.clashes||[]).at(-1);
  if(warning) summary.push(warning);
  else if(view.load.trained.length && gaps.length) {
    if(gaps[0].left>4) priorities.push("If fresh, prioritise "+gaps[0].exercise.toLowerCase()+" work in your next session.");
    else priorities.push("If fresh, try "+gaps.filter(g=>g.left<=4).slice(0,2).map(g=>g.left+" "+g.exercise.toLowerCase()+" set"+(g.left===1?"":"s")).join(" and ")+".");
  } else if(rolling.trainingDays && !areas28[3].days && view.load.trained.length)
    priorities.push("Bar muscle-ups haven’t appeared in 28 days. Consider a short technique block when fresh.");
  return {...view,summary,priorities,rolling};
}
