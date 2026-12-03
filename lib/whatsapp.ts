import { DAYS, MONTHS, monthDays } from "./holidays.ts";
import { SHIFTS_META } from "./shifts-meta.ts";
import { shiftKey, type Schedule, type StaffStats } from "./types.ts";

/**
 * Generează un rezumat text curat al programului unei persoane pentru trimitere rapidă
 * pe WhatsApp / Viber / SMS.
 */
export function buildWhatsAppSummary(options: {
  staffName: string;
  year: number;
  month: number;
  schedule: Schedule;
  staffId: string;
  stats?: StaffStats;
  locationName?: string;
}): string {
  const { staffName, year, month, schedule, staffId, stats, locationName } = options;
  const dates = monthDays(year, month);
  const header = `📅 *Program ${staffName}* — ${MONTHS[month]} ${year}${
    locationName ? ` (${locationName})` : ""
  }`;

  const lines: string[] = [header];
  let count = 0;

  dates.forEach((d, i) => {
    const code = schedule[shiftKey(staffId, i)];
    if (!code) return;
    const meta = SHIFTS_META[code];
    const dayStr = String(d.getDate()).padStart(2, "0");
    const wd = DAYS[d.getDay()];
    const detail = meta.hours > 0 ? `${meta.title} (${meta.interval})` : meta.title;
    lines.push(`• ${dayStr} (${wd}): *${code}* — ${detail}`);
    count++;
  });

  if (count === 0) {
    lines.push("_Nicio tură programată în această lună._");
  } else if (stats) {
    const extras: string[] = [`Total: *${stats.total}h* / ${stats.targetHours}h`];
    if (stats.n > 0) extras.push(`Nopți: ${stats.n}`);
    if (stats.premium > 0) extras.push(`Sărbători/weekend: ${stats.premium}h`);
    if (stats.overtime > 0) extras.push(`Suplimentare: +${stats.overtime}h`);
    if (stats.c > 0) extras.push(`Concediu: ${stats.c}z`);
    if (stats.r > 0) extras.push(`Compensatorii: ${stats.r}z`);
    lines.push("", extras.join(" · "));
  }

  return lines.join("\n");
}
