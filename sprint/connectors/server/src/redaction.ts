// Adapted from Paperclip server/src/redaction.ts @ ca47d5d2a1ac8631213c05156a1d066b5cb3b603
// No transfer grants or SigV4 exceptions in the standalone connector service.
export function redactConnectorResponseValue(
  value: unknown,
  connectorSecret: string,
  options?: { stripSecretFromKeys?: boolean; redactKeys?: boolean },
): unknown {
  if (typeof value === "string") {
    return connectorSecret ? value.split(connectorSecret).join("[REDACTED]") : value;
  }
  if (Array.isArray(value)) {
    return value.map((item) =>
      redactConnectorResponseValue(item, connectorSecret, options),
    );
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => {
        let safeKey = key;
        if (options?.stripSecretFromKeys && connectorSecret) {
          safeKey = safeKey.split(connectorSecret).join("[REDACTED]");
        }
        return [
          safeKey,
          /^(authorization|token|api[_-]?key|secret|password)$/i.test(key)
            ? "[REDACTED]"
            : redactConnectorResponseValue(item, connectorSecret, options),
        ];
      }),
    );
  }
  return value;
}
