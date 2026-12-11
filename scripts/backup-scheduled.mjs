import { execFile } from 'node:child_process';
import { mkdir, readFile, rename, statfs, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv, promisify } from 'node:util';

const run = promisify(execFile);
const root = fileURLToPath(new URL('../', import.meta.url));
const logDirectory = resolve(root, 'scratch/backup-runs');
const options = { cwd: root, windowsHide: true, timeout: 35 * 60_000, maxBuffer: 1024 * 1024 };
const copies = [
  { name: 'Base de datos', script: 'backup-database.mjs', verify: '--verify', totals: ['artifacts'] },
  { name: 'Storage', script: 'backup-storage.mjs', verify: '--verify-source', totals: ['files', 'totalBytes'] },
];

async function readEnv(file) {
  try {
    return parseEnv(await readFile(resolve(root, file), 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    throw error;
  }
}

async function checkSource(project) {
  if (!/^[a-z0-9]{20}$/.test(project || '')) return 'Falta la referencia del proyecto de producción.';
  const config = { ...await readEnv('.env'), ...await readEnv('.env.local'), ...process.env };
  const source = config.VITE_SUPABASE_URL || config.SUPABASE_URL;
  if (URL.parse(source)?.origin !== `https://${project}.supabase.co`) return 'La conexión no corresponde al proyecto de producción configurado.';
  return '';
}

async function runScript(script, ...args) {
  const { stdout } = await run(process.execPath, [resolve(root, 'scripts', script), ...args], options);
  return JSON.parse(stdout.trim().split(/\r?\n/).at(-1));
}

async function backup(copy) {
  let phase = 'crear la copia';
  try {
    const disk = await statfs(logDirectory);
    if (disk.bavail * disk.bsize < 2 * 1024 ** 3) return { copy: copy.name, ok: false, error: 'Hay menos de 2 GiB disponibles para el respaldo.' };
    const result = await runScript(copy.script);
    if (!result.backupCompleted || !result.encrypted) throw new Error('Copia incompleta');
    phase = 'verificar la copia';
    const check = await runScript(copy.script, copy.verify, result.backupDirectory, result.keyFile);
    if (!check.verified) throw new Error('Verificación incompleta');
    return {
      copy: copy.name, ok: true, directory: result.backupDirectory, keyFile: result.keyFile,
      ...Object.fromEntries(copy.totals.map(name => [name, check[name]])),
    };
  } catch {
    return { copy: copy.name, ok: false, error: `No se pudo ${phase}.` };
  }
}

async function notify(message) {
  const alert = fileURLToPath(new URL('./backup-windows-notification.ps1', import.meta.url));
  const { stdout } = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', alert, '-Message', message], {
    ...options, timeout: 20_000,
  });
  return stdout.trim();
}

async function saveLog(result) {
  const file = resolve(logDirectory, 'latest.json');
  const json = `${JSON.stringify(result, null, 2)}\n`;
  await mkdir(dirname(file), { recursive: true });
  await writeFile(resolve(logDirectory, `${result.startedAt.replace(/[:.]/g, '-')}.json`), json);
  await writeFile(`${file}.tmp`, json);
  await rename(`${file}.tmp`, file);
}

async function main(args) {
  if (args.length === 1 && args[0] === '--test-alert') {
    console.log(await notify('Prueba de Evolution Lab. El aviso de fallo de respaldo está operativo.'));
    return;
  }
  if (args.length !== 2 || args[0] !== '--project') throw new Error('Usa --project <referencia> o --test-alert.');

  const startedAt = new Date().toISOString();
  const results = [];
  const setupError = await checkSource(args[1]);
  if (setupError) results.push({ copy: 'Configuración', ok: false, error: setupError });
  else {
    await mkdir(logDirectory, { recursive: true });
    // Each copy must still run if the other one failed.
    for (const copy of copies) results.push(await backup(copy));
  }
  const failures = results.filter(result => !result.ok);
  const report = { startedAt, finishedAt: new Date().toISOString(), ok: !failures.length, results };
  await saveLog(report);
  if (failures.length) {
    process.exitCode = 1;
    await notify(`Falló el respaldo de Evolution Lab. ${failures.map(({ copy, error }) => `${copy}. ${error}`).join(' ')}`);
  }
  console.log(JSON.stringify(report));
}

main(process.argv.slice(2)).catch(async () => {
  process.exitCode = 1;
  console.error('Falló la tarea de respaldo o su aviso local.');
  if (!process.argv.includes('--test-alert')) {
    try { await notify('Falló la tarea de respaldo de Evolution Lab. Revisa su última ejecución.'); } catch { /* The scheduler still records a failure. */ }
  }
});
