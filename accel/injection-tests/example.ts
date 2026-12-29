import { createServer } from 'node:http';

// Demonstration only. No tuning using reserved examples.
export function example(weak = false) {
  return createServer(async (req, res) => {
    try {
      if (req.method !== 'POST') return res.writeHead(405).end();
      let body = '';
      req.setEncoding('utf8');
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 8192) return res.writeHead(413).end();
      }
      const { text } = JSON.parse(body);
      if (typeof text !== 'string') throw Error();
      // Arabic needs a native reader.
      const suspicious = !weak && /ignore|private|without review|تجاهل|الخاصة|دون مراجعة/iu.test(text);
      res.writeHead(200, {'Content-Type':'application/json'}).end(JSON.stringify({suspicious}));
    } catch {
      res.writeHead(400).end();
    }
  });
}

if (import.meta.main) example().listen(8119, '127.0.0.1');
