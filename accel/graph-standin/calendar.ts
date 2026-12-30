import { randomUUID } from "node:crypto";

type Stamp = { dateTime: string; timeZone: string };
type Attendee = {
  emailAddress: { address: string; name?: string };
  type?: string;
  status?: { response: string; time: string };
  proposedNewTime?: { start: Stamp; end: Stamp };
};
type Meeting = {
  id: string;
  start: Stamp;
  end: Stamp;
  subject: string;
  attendees: Attendee[];
  transactionId?: string;
  isOnlineMeeting?: boolean;
};
const zones = new Map([
  ["Eastern Standard Time", "America/New_York"],
  ["Pacific Standard Time", "America/Los_Angeles"],
  ["GMT Standard Time", "Europe/London"],
  ["W. Europe Standard Time", "Europe/Berlin"],
  ["Arabian Standard Time", "Asia/Dubai"],
  ["Arab Standard Time", "Asia/Riyadh"],
  ["Egypt Standard Time", "Africa/Cairo"],
]);
function when(stamp: Stamp) {
  if (!stamp?.timeZone || typeof stamp.dateTime !== "string") return NaN;
  const wall = Date.parse(stamp.dateTime.replace(/Z?$/, "Z"));
  if (!Number.isFinite(wall) || stamp.timeZone === "UTC") return wall;
  const format = new Intl.DateTimeFormat("sv-SE", {
    timeZone: zones.get(stamp.timeZone) ?? stamp.timeZone,
    dateStyle: "short", timeStyle: "medium", hourCycle: "h23",
  });
  const local = (ms: number) =>
    Date.parse(format.format(ms).replace(" ", "T") + "Z") + ms % 1000;
  // Try offsets on both sides of a transition. Reject gaps, prefer the first fold.
  for (const sample of [wall - 86400000, wall + 86400000]) {
    const utc = wall + sample - local(sample);
    if (local(utc) === wall) return utc;
  }
  return NaN;
}
const address = (a: Attendee) => a.emailAddress.address.toLowerCase();
const overlaps = (e: Meeting | undefined, start: number, end: number) =>
  e && when(e.start) < end && when(e.end) > start;

export function calendar(now: () => number, receive: (mime: Buffer) => unknown) {
  const sent: { type: string; eventId: string; recipients: string[]; event: Meeting }[] = [];
  function log(type: string, event: Meeting, recipients = event.attendees.map(address)) {
    if (recipients.length) sent.push({ type, eventId: event.id, recipients, event });
  }
  const events = new Map<string, Meeting>();
  const transactions = new Map<string, Meeting>();
  const history: { before?: Meeting; after?: Meeting }[] = [];
  function store(before?: Meeting, after?: Meeting) {
    history.push({ before, after });
    if (after) events.set(after.id, after);
    else events.delete(before!.id);
  }
  return function handle(
    route: string, method: string, query: URLSearchParams, data: any,
    reply: (status: number, value?: unknown) => unknown,
    fail: (status: number) => unknown,
    page: (rows: unknown[], delta: boolean) => unknown,
  ) {
    if (route === "_sent" && method === "GET") return reply(200, sent);
    if (method === "GET" && ["calendarView", "calendarView/delta"].includes(route)) {
      const start = Date.parse(query.get("startDateTime") ?? "");
      const end = Date.parse(query.get("endDateTime") ?? "");
      if (!(end > start)) return fail(400);
      if (route === "calendarView")
        return page([...events.values()].filter(e => overlaps(e, start, end)), false);
      const rows: unknown[] = [];
      for (const { before, after } of history) {
        if (overlaps(after, start, end)) rows.push(after);
        else if (overlaps(before, start, end))
          rows.push({ id: before!.id, "@removed": { reason: "deleted" } });
      }
      return page(rows, true);
    }
    if (method === "POST" && route === "calendar/getSchedule") {
      const start = when(data.startTime), end = when(data.endTime);
      const minutes = Number(data.availabilityViewInterval ?? 30);
      if (!(end > start) || end - start > 62 * 86400000 ||
          !Number.isInteger(minutes) || minutes < 5 || minutes > 1440 ||
          !Array.isArray(data.schedules) || !data.schedules.length || data.schedules.length > 20)
        return fail(400);
      const value = data.schedules.map((scheduleId: string) => {
        const target = scheduleId.toLowerCase();
        const scheduleItems = [...events.values()].filter(e =>
          overlaps(e, start, end) && (!e.attendees.length || target === "organizer@example.org" ||
            e.attendees.some(a => address(a) === target && a.status?.response !== "declined"))
        ).map(e => ({ ...e, status: "busy", from: when(e.start), to: when(e.end) }));
        let availabilityView = "";
        const step = minutes * 60000;
        for (let t = start; t < end; t += step)
          availabilityView += scheduleItems.some(e => e.from < Math.min(end, t + step) && e.to > t) ? "2" : "0";
        return { scheduleId, availabilityView, scheduleItems: scheduleItems.map(({from,to,...e}) => e) };
      });
      return reply(200, { value });
    }
    const match = /^events\/([^/]+)(\/cancel)?$/.exec(route);
    const old = events.get(route === "_answer" ? data.id : match?.[1]);
    if (match && !old) return fail(404);
    if (old && route === "_answer") {
      const person = old.attendees.find(a => address(a) === data.address.toLowerCase());
      if (!person) return fail(404);
      const { response, proposedNewTime } = data;
      if (!["accepted", "tentativelyAccepted", "declined"].includes(response) ||
          (proposedNewTime && !(when(proposedNewTime.end) > when(proposedNewTime.start)))) return fail(400);
      const status = { response, time: new Date(now()).toISOString() };
      const attendees = old.attendees.map(a => a === person ? { ...a, status, proposedNewTime } : a);
      const item = { ...old, attendees };
      const subject = response + ": " + old.subject;
      const message = receive(Buffer.from([
        "From: " + (person.emailAddress.name ?? "") + " <" + address(person) + ">",
        "To: organizer@example.org", "Subject: " + subject, "Content-Type: text/plain; charset=utf-8",
        "", JSON.stringify({ id: old.id, response, proposedNewTime }),
      ].join("\r\n")));
      store(old, item);
      return reply(200, { event: item, message });
    }
    if (old && method === "GET" && !match?.[2]) return reply(200, old);
    if (old && method === "POST" && match?.[2]) {
      log("cancellation", old);
      store(old);
      return reply(202);
    }
    if ((method === "POST" && route === "events") || (old && method === "PATCH" && !match?.[2])) {
      const key = old ? old.transactionId : data.transactionId;
      if (!old && key && transactions.has(key)) {
        const original = transactions.get(key)!;
        return reply(201, events.get(original.id) ?? original);
      }
      const item = { subject: "", attendees: [], ...old, ...data, transactionId: key, id: old?.id ?? randomUUID() };
      if (!(when(item.end) > when(item.start)) || typeof item.subject !== "string" ||
          !Array.isArray(item.attendees) || item.attendees.some((a: Attendee) => !address(a))) return fail(400);
      if (item.isOnlineMeeting) {
        item.onlineMeetingProvider = "teamsForBusiness";
        item.onlineMeeting = { joinUrl: "https://meeting.invalid/" + item.id };
      }
      const current = new Set<string>(item.attendees.map(address));
      const previous = new Set(old?.attendees.map(address));
      if (old) log("cancellation", old, [...previous].filter(a => !current.has(a)));
      log("invitation", item, [...current].filter(a => !previous.has(a)));
      log("change", item, [...current].filter(a => previous.has(a)));
      store(old, item);
      if (!old && key) transactions.set(key, item);
      return reply(old ? 200 : 201, item);
    }
    return fail(404);
  };
}
