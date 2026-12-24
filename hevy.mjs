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
