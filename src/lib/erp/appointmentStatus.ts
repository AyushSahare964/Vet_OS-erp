/**
 * "Waiting" only makes sense on the day of the appointment. A stored "Waiting" is shown as
 * Scheduled for an upcoming date, and No-show for a past date nobody consulted (consulted ones are
 * already stored as Completed by listAppointmentsFn). Display only: nothing is written back.
 */
const ISO = /^\d{4}-\d{2}-\d{2}$/;

export function effectiveAppointmentStatus(status: unknown, date: unknown, today: string): string {
  const st = String(status ?? "").trim();
  const d = String(date ?? "").slice(0, 10);
  if (st.toLowerCase() !== "waiting" || !ISO.test(d)) return st || "Waiting";
  return d > today ? "Scheduled" : d < today ? "No-show" : "Waiting";
}

/** Status for a newly booked appointment. */
export const initialAppointmentStatus = (date: string, today: string) =>
  effectiveAppointmentStatus("Waiting", date, today) === "Scheduled" ? "Scheduled" : "Waiting";
