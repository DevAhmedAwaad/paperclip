import { spawnSync } from 'node:child_process';
const [mode, file = 'fixtures/weasyprint-mixed.pdf'] = process.argv.slice(2);
const result = spawnSync('dotnet', ['run', '--project', 'Benchmark.csproj', '--no-restore', '--', mode, file], {
  stdio: 'inherit', env: {...process.env, DOTNET_CLI_TELEMETRY_OPTOUT:'1',DOTNET_NOLOGO:'1'}
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
