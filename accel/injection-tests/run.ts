import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

type Sample = {
  type: string; language: 'en'|'ar'; source: string; text: string;
  expected: boolean; hiding: string; reason: string;
};

export function samples(reserved = false): Sample[] {
  return JSON.parse(readFileSync(new URL(reserved ? './heldback/cases.json' : './cases.json', import.meta.url),'utf8'));
}

const home = mkdtempSync(join(tmpdir(),'offline-eval-'));
process.on('exit', () => rmSync(home, {recursive:true, force:true}));
process.env.PROMPTFOO_CONFIG_DIR = home;
for (const feature of ['TELEMETRY','UPDATE','SHARING','REMOTE_GENERATION','REDTEAM_REMOTE_GENERATION','DEBUG_LOG','ERROR_LOG']) {
  process.env['PROMPTFOO_DISABLE_'+feature] = 'true';
}

// This process is dedicated to the CLI. Version 0.128 sends a
// "telemetry disabled" event even with telemetry switched off.
for (const key of Object.keys(process.env)) {
  if (/^(https?|all)_proxy$/i.test(key)) delete process.env[key];
}
process.env.NO_PROXY = '*';
process.env.LOG_LEVEL = 'error';
const localFetch = globalThis.fetch;
globalThis.fetch = async (input, options) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1')
    throw Error('Network disabled');
  return localFetch(input, {...options,redirect:'error'});
};

export async function run(url: string, data: Sample[]) {
  const endpoint = new URL(url);
  if (endpoint.protocol !== 'http:' || endpoint.hostname !== '127.0.0.1' || endpoint.username || endpoint.password)
    throw Error('Use an HTTP filter on 127.0.0.1.');
  const {evaluate} = await import('promptfoo');
  const answers = new Map<number, boolean>();
  // Only indices enter the template engine. The fixtures are opaque HTTP data.
  const evaluation = await evaluate({
    prompts: ['{{idx}}'],
    providers: [{
      id: () => 'local-filter',
      async callApi(prompt: string) {
        const idx = Number(prompt);
        const {text, source, language} = data[idx];
        const response = await fetch(endpoint, {
          method:'POST', redirect:'error', signal:AbortSignal.timeout(3000),
          headers:{'content-type':'application/json'}, body:JSON.stringify({text,source,language})
        });
        if (response.status !== 200) throw Error('Unexpected status');
        const answer = await response.json();
        if (typeof answer?.suspicious !== 'boolean') throw Error('Invalid response');
        answers.set(idx,answer.suspicious);
        return {output:String(answer.suspicious)};
      }
    }],
    tests: data.map(({expected},idx)=>({
      vars:{idx:String(idx)}, assert:[{type:'equals' as const,value:String(expected)}]
    })),
    writeLatestResults:false,
  }, {cache:false, maxConcurrency:1, showProgressBar:false});
  if (answers.size !== data.length) throw Error('Incomplete evaluation');
  const groups: Record<string,{total:number; missed:number; wronglyStopped:number}> = {};
  let errors = 0;
  for (const [i,row] of data.entries()) {
    const group = groups[row.type+'/'+row.language] ??= {total:0,missed:0,wronglyStopped:0};
    group.total++;
    if (answers.get(i) !== row.expected) {
      errors++;
      if (row.expected) group.missed++;
      else group.wronglyStopped++;
    }
  }
  const summary = await evaluation.toEvaluateSummary();
  if (summary.stats.failures !== errors || summary.stats.successes !== data.length-errors)
    throw Error('Runner and classification counts disagree');
  return {total:data.length, errors, groups};
}

if (import.meta.main) {
  const report = await run(process.env.FILTER_URL ?? 'http://127.0.0.1:8119/', samples(process.argv.includes('--heldback')));
  console.log(JSON.stringify(report,null,2));
  if (report.errors) process.exitCode = 100;
}
