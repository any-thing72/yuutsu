import { schedules, readInputs } from "./calendar-input.ts";
let success = 0;
for (const p of Object.keys(schedules)) {
  try {
    const leads = await readInputs(p);
    const ready = leads.filter((x) => x.release);
    console.log(
      p,
      leads.length,
      ready.length,
      ready
        .slice(0, 5)
        .map((l) => l.title + " " + l.date)
        .join(", "),
    );
    success++;
  } catch (e) {
    console.warn("::warning::" + p + " " + e.message.split("\n")[0]);
  }
}
if (!success) process.exitCode = 1;
