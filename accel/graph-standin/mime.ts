// Decode adjacent encoded words after unfolding. Leave unknown charsets intact.
function decode(s: string) {
  return s
    .replace(/(\?=)[ \t]+(?==\?[^?]+\?[bq]\?)/gi, "$1")
    .replace(
      /=\?([^?]+)\?([bq])\?([^?]*)\?=/gi,
      (original, charset, kind, data) => {
        try {
          const bytes =
            kind.toLowerCase() === "b"
              ? Buffer.from(data, "base64")
              : Buffer.from(
                  data
                    .replace(/_/g, " ")
                    .replace(/=([a-f0-9]{2})/gi, (_: string, h: string) =>
                      String.fromCharCode(parseInt(h, 16)),
                    ),
                  "latin1",
                );
          return new TextDecoder(charset, { fatal: true })
            .decode(bytes)
            .replace(/[\r\n]/g, " ");
        } catch {
          return original;
        }
      },
    );
}
function addresses(value: string) {
  return (value.match(/(?:"[^"]*"|[^,"])+/g) ?? []).flatMap((part) => {
    const match = /^(?:(.*?)\s*<)?([^\s<>@]+@[^\s<>@]+)>?$/.exec(part.trim());
    return match
      ? [
          {
            emailAddress: {
              name: decode((match[1] ?? "").replace(/^"|"$/g, "")),
              address: match[2],
            },
          },
        ]
      : [];
  });
}
export function headers(bytes: Buffer, now: number) {
  const fields = new Map<string, string>();
  const lines = bytes
    .toString()
    .split(/\r?\n\r?\n/, 1)[0]
    .replace(/\r?\n[ \t]+/g, " ")
    .split(/\r?\n/);
  for (const line of lines) {
    const i = line.indexOf(":");
    if (i < 1) continue;
    const key = line.slice(0, i).toLowerCase(),
      value = line.slice(i + 1).trim();
    if (!fields.has(key)) fields.set(key, value);
    else if (key === "to") fields.set(key, fields.get(key) + ", " + value);
  }
  const get = (k: string) => fields.get(k) ?? "";
  const date = Date.parse(get("received").split(";").at(-1)!);
  const fallback = Date.parse(get("date"));
  return {
    subject: decode(get("subject")),
    internetMessageId: get("message-id"),
    from: addresses(get("from"))[0] ?? null,
    toRecipients: addresses(get("to")),
    receivedDateTime: new Date(
      Number.isFinite(date) ? date : Number.isFinite(fallback) ? fallback : now,
    ).toISOString(),
    parents: [get("in-reply-to"), get("references")].flatMap((s) =>
      (s.match(/<[^<>]+>/g) ?? []).reverse(),
    ),
  };
}
