import { service } from "./service.js";
import { memory, postgres } from "./storage.js";

const store = process.env.DATABASE_URL ? await postgres(process.env.DATABASE_URL) : memory();
const server = service(store, { gatewayPort: Number(process.env.GATEWAY_PORT) });
server.listen(Number(process.env.PORT ?? 4314), "127.0.0.1");
for (const signal of ["SIGTERM", "SIGINT"]) {
  process.once(signal, () => server.close(() => void store.close()));
}
