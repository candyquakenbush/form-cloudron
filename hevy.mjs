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
