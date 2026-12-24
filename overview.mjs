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
  "Heavy dumbbells",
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
    (hard.test(text) || /\bhiit\b/.test(text)) &&
    /sprint|short intervals?|hiit|tabata|\b\d{1,2}\s*(?:sec|s\b)/.test(text)
  )
    return 2;
  if (
    /amrap|emom|metcon|circuit|intervals?|for time|\b(?:karen|helen|fran|grace)\b/.test(
      text,
    )
  )
    return 1;
  return -1;
}
function duration(text) {
  // Only timed work blocks. Do not use class lengths, splits, transitions or rests.
  const clock = text.match(
    /(?:amrap|metcon|conditioning|elapsed|duration)\s*[·:–-]?\s*(\d{1,2}):([0-5]\d)\b/i,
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
    ")"
  );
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
    linked = false,
    dbConditioning = false;
  for (const [i, k] of dates.entries()) {
    if (k > today) break;
    const d = db.days[k] || {},
      day = weekdays[i],
      report = index.wurq.get(k)?.text || "";
    const row = {date:k, areas:areas.map(()=>[]), modes:[], types:[], v:0};
    records.push(row);
    const sessions = [],
      seen = new Set(),
      byMode = new Map();
    const board = (d.neon || []).filter(([, p]) =>
      p.some(([, s]) => s && s !== "(Deleted workout)"),
    );
    const scaled = /\bscaled\b|not rx/i.test(d.note || "");
    const logged = d.status === "Done" || d.classLogged === true;
    const notes = logged
      ? [!d.performed && (!report || d.classLogged) && d.actual, d.note]
          .filter(Boolean)
          .join("\n")
      : "";
    const programme =
      logged && !scaled && d.performed?.text
        ? d.performed.text.split(
            /programming notes|movement goals|scaling options|kilograms:|\brx\s*:/i,
          )[0]
        : "";
    const addBlock = (m, min, why, estimate = false) => {
      if (m < 0) return;
      const old = byMode.get(m);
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
      if (lower.test(t) && !dbMove.test(t) && !context)
        exposure(0, detail, result, est);
      const load = !est && dumbbell(t);
      if (load) {
        dbConditioning ||= context && load === "Heavy";
        exposure(1, load + (context ? " conditioning · " : " practice · ") + detail, result);
      }
      if (legWod.test(t) && context) exposure(2, detail, result, est);
      if (bmu.test(t)) {
        const run = !est && linkedRun(t);
        const kind = /attempt|miss|failed/.test(t) ? "Attempts" : run ? run.value + " linked" :
          /single/.test(t) ? "Singles" : /technique|drill|practice/.test(t) ? "Technique" : "";
        exposure(3, (kind ? kind+" · " : "") + detail + (context ? " · conditioning" : ""), run, est);
        if (run) linked = true;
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
    for (const h of index.hevy.get(k) || []) {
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
      if (mt >= 0) addBlock(mt, duration(h.title), "Hevy title", true);
      if (!s.work) incomplete.add(day);
    }
    const classType =
      board.length || d.classLogged || programme
        ? "CrossFit"
        : report
          ? "WurQ"
          : "Diary";
    const extra = board.length || logged || report;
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
          const n = score.match(/^(\d{1,2})\s*[x×]\s*([1-9]\d*)\b/i);
          if (/^(?:dnf|failed|dns|0 reps?)$/i.test(score)) continue;
          const wod = /\bwod\b/.test(t);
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
          classify(text, text, result, wod || engine.test(t) || !!benchmark(name, score));
          const m = mode(t);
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
        if (m >= 0)
          addBlock(m, duration(line), report.includes(line) ? "WurQ" : "Diary");
        if (m === 2 || hard.test(t)) s.effort = true;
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
    row.trained = true;
    row.scaled = scaled;
    row.modes = [...byMode].filter(([,b])=>!b.estimate).map(([m])=>m);
    trained.push(day);
    longest = Math.max(longest, ++streak);
    // Same-day notes and wearable data may describe the same work. Take the
    // strongest evidence per region rather than adding overlapping reports.
    for (let j = 0; j < muscles.length; j++) {
      totals[j] += Math.max(...sessions.map((s) => s.volume[j]));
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
      row.types.push(reason || (s.type==="Hevy" ? (s.work <= 5 ? "Short lifting" : "Lifting") :
        row.modes.length ? modes[row.modes[0]] : row.areas[3].length ? "Gymnastics" : s.type));
      if (!reason) continue;
      const item = { day, type: s.type, reason, volume: s.volume };
      // A manual description or WurQ report alone cannot establish a second session.
      if (current.length && !board.length && !d.classLogged && !programme)
        continue;
      for (const p of [...previous, ...current]) {
        const overlap = muscles.findIndex(
          (_, j) => s.volume[j] >= 3 && p.volume[j] >= 3,
        );
        if (overlap >= 0)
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
      status: items.length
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
    sessions:records.filter(r=>r.date>=dates[0] && r.trained).map(r=>[r.date,r.types,r.scaled?"Scaled":null]),
  };
}

export function weeklyOverview(db, dates, today, sets, index, end, shift, snapshot) {
  const state = {records:[],prior:new Map(),previous:[],streak:0};
  let view;
  for(let offset=-84;offset<=0;offset+=7) {
    view = analyseWeek(db,dates.map(d=>shift(d,offset)),today,index,state);
  }
  const start = shift(end,-27);
  const history = state.records.filter(r=>r.date<=end);
  const recent = history.filter(r=>r.date>=start);
  const older = history.filter(r=>r.date<start && r.date>=shift(start,-28));
  const count = (rows,fn)=>rows.filter(fn).length;
  const areas28 = areas.map((name,i)=>{
    const hits = r=>r.areas[i].length;
    const last = history.findLast(hits);
    const comparison = recent.flatMap(r=>r.areas[i]).findLast(x=>x.delta);
    return {name,days:count(recent,hits),previousDays:count(older,hits),
      last:last?.date, evidence:last?.areas[i].map(x=>x.detail).join(" · "),
      comparison:comparison ? comparison.detail+comparison.delta : null};
  });
  const lastSaturday = shift(end,-(new Date(end).getUTCDay()+1)%7);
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
    lastHeavy:history.findLast(heavy)?.date,mixedDays:count(recent,r=>r.modes.includes(1)),
    trainingDays:count(recent,r=>r.trained),previousDays:count(older,r=>r.trained),
    unknown:count(recent,r=>!r.trained && db.days[r.date]?.status!=="Rest" && !db.days[r.date]?.rest),
    overlaps:recent.flatMap(r=>r.clashes||[]).length};
  const best=targets.slice().sort((a,b)=>b.reached-a.reached)[0];
  rolling.highlights=[rolling.vTaper+" V-taper sessions logged in 28 days."];
  if(best.reached) rolling.highlights.push(best.name+" reached the minimum in "+best.reached+" of 4 completed weeks.");
  const change=areas28.find(a=>a.comparison);
  if(change) rolling.highlights.push(change.comparison);
  else if(rolling.overlaps>=2) rolling.highlights.push(rolling.overlaps+" possible overlaps to review.");
  else if(rolling.trainingDays && !rolling.heavyDays) rolling.highlights.push("No heavy dumbbell conditioning confirmed.");
  const met=sets.groups.slice(0,3).filter(g=>!g.left).map(g=>g.name.toLowerCase());
  const gaps=sets.groups.slice(0,4).filter(g=>g.left);
  const summary=[met.length ? "Minimum reached for "+met.join(" and ")+"." :
    view.load.trained.length ? view.load.trained.length+" training days logged." : "No training recorded this week."];
  const priorities=[];
  if(view.load.clashes.length) summary.push(view.load.clashes.at(-1));
  else if(view.load.trained.length && gaps.length) {
    priorities.push("If fresh, try "+gaps.slice(0,2).map(g=>g.left+" "+g.exercise.toLowerCase()+" set"+(g.left===1?"":"s")).join(" and ")+".");
  } else if(rolling.trainingDays && !areas28[3].days && view.load.trained.length)
    priorities.push("Bar muscle-ups haven’t appeared in 28 days. Consider a short technique block when fresh.");
  return {...view,summary,priorities,rolling};
}
