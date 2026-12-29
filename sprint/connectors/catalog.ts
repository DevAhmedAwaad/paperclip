import { dataForSeoClient } from "./server/src/services/connectors/dataforseo/index.js";
import { dataForSeoOperations } from "./server/src/services/connectors/dataforseo/catalog.js";
import { buttondownClient } from "./server/src/services/connectors/buttondown/index.js";
import { buttondownOperations } from "./server/src/services/connectors/buttondown/catalog.js";
import { folkClient } from "./server/src/services/connectors/folk/index.js";
import { folkOperations } from "./server/src/services/connectors/folk/catalog.js";
import { eventbriteClient } from "./server/src/services/connectors/eventbrite/index.js";
import { eventbriteOperations } from "./server/src/services/connectors/eventbrite/catalog.js";
import { prospeoClient } from "./server/src/services/connectors/prospeo/index.js";
import { prospeoOperations } from "./server/src/services/connectors/prospeo/catalog.js";
import { capsuleCrmClient } from "./server/src/services/connectors/capsule-crm/index.js";
import { capsuleCrmOperations } from "./server/src/services/connectors/capsule-crm/catalog.js";
import { emailoctopusClient } from "./server/src/services/connectors/emailoctopus/index.js";
import { emailoctopusOperations } from "./server/src/services/connectors/emailoctopus/catalog.js";
import { kitClient } from "./server/src/services/connectors/kit/index.js";
import { kitOperations } from "./server/src/services/connectors/kit/catalog.js";

// Base URLs from Paperclip packages/shared/src/app-definitions/{slug}.json
// @ ca47d5d2a1ac8631213c05156a1d066b5cb3b603
interface Adapter {
  base: string;
  client: typeof kitClient;
  operations: readonly { name: string; risk: string }[];
}
export const catalog = new Map<string, Adapter>([
  ["dataforseo", { base: "https://api.dataforseo.com", client: dataForSeoClient, operations: dataForSeoOperations }],
  ["buttondown", { base: "https://api.buttondown.com/v1", client: buttondownClient, operations: buttondownOperations }],
  ["folk", { base: "https://api.folk.app/v1", client: folkClient, operations: folkOperations }],
  ["eventbrite", { base: "https://www.eventbriteapi.com/v3", client: eventbriteClient, operations: eventbriteOperations }],
  ["prospeo", { base: "https://api.prospeo.io", client: prospeoClient, operations: prospeoOperations }],
  ["capsule-crm", { base: "https://api.capsulecrm.com/api/v2", client: capsuleCrmClient, operations: capsuleCrmOperations }],
  ["emailoctopus", { base: "https://api.emailoctopus.com", client: emailoctopusClient, operations: emailoctopusOperations }],
  ["kit", { base: "https://api.kit.com/v4", client: kitClient, operations: kitOperations }],
]);
