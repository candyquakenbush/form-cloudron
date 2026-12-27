// SPDX-License-Identifier: AGPL-3.0-only
export function convert(data) {
  if (!Array.isArray(data.workouts)) throw Error("Missing workouts");
  return data.workouts.map((w) => ({
    ...(w.id ? { id: w.id } : {}),
    date: new Date(w.start_time).toLocaleDateString("sv-SE", {
      timeZone: "Europe/London",
    }),
    title: w.title,
    ex: w.exercises.map((e) => [
      e.title,
      e.sets
        .filter((x) => x.type !== "warmup")
        .map((x) => [x.weight_kg, x.reps]),
    ]),
  }));
}

export async function fetchHevy(key, remote) {
  const response = await remote("https://api.hevyapp.com/v1/workouts?page=1&pageSize=10", {
    headers: { "api-key": key },
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw Object.assign(Error("Hevy unavailable"), {
    status: [401,403,429].includes(response.status) ? response.status : 502
  });
  return convert(await response.json());
}

export async function syncHevy(key, store, remote = fetch) {
  const latest = await fetchHevy(key, remote);
  // Read after the provider responds. Never replay stale diary data.
  const rec = await store.read();
  if (!rec) throw Object.assign(Error("Missing diary"), {status:409});
  const old = rec.data.h || [];
  const merged = latest.concat(old.filter(x => !latest.some(y =>
    x.id && y.id ? x.id === y.id : x.date === y.date && x.title === y.title
  )));
  const changed = JSON.stringify(merged) !== JSON.stringify(old);
  if (changed) {
    rec.data.h = merged;
    await store.write(rec.data, rec.tag);
  }
  return { changed };
}
