// The PC actions run directly on Windows, without the model. Temporary.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { runTool } = require('../../desktop/tools.js');

const home = os.homedir();
const host = {
  folders: { home, desktop: path.join(home, 'Desktop'), documents: path.join(home, 'Documents'), downloads: path.join(home, 'Downloads') },
  openExternal: async (url) => console.log(`  (would open ${url})`),
  openPath: async (file) => console.log(`  (would open ${file})`) || '',
  trashItem: async (file) => fs.rmSync(file, { recursive: true }),
};
const ps = (command) => execFileSync('powershell', ['-NoProfile', '-Command', command], { encoding: 'utf8' }).trim();
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const run = async (name, args) => {
  const started = Date.now();
  const result = await runTool(name, args, host);
  console.log(`${name} ${JSON.stringify(args)} [${((Date.now() - started) / 1000).toFixed(1)} s]\n  ${result.replace(/\n/g, '\n  ')}`);
  return result;
};
const windows = () => ps("Get-Process | Where-Object MainWindowTitle | ForEach-Object { '{0} [{1}]' -f $_.ProcessName, $_.MainWindowTitle }").replace(/\r?\n/g, '; ');

(async () => {
  await run('open', { target: 'notepad' });
  await sleep(4000);
  console.log(`windows: ${windows()}`);
  await run('close_app', { name: 'Notepad' });
  console.log(`windows: ${windows()}`);
  await run('open', { target: 'notepad' });
  await sleep(3000);
  ps('Start-Process explorer.exe "$env:USERPROFILE\\Downloads"');
  await sleep(4000);
  const folderWindows = () => ps('@((New-Object -ComObject Shell.Application).Windows() | ForEach-Object { $_.LocationName }) -join ", "');
  console.log(`folder windows: ${folderWindows()}`);
  await run('close_app', { name: 'downloads' });
  await sleep(1000);
  console.log(`folder windows after: ${folderWindows()}`);
  await run('close_app', { name: 'it' });
  console.log(`windows: ${windows()}`);
  await run('close_app', { name: 'all' }); // must spare the command windows, the runner's among them
  console.log(`windows: ${windows()}`);
  await run('close_app', { name: 'no-such-program' });
  await run('open', { target: 'calculator' });
  await sleep(4000);
  console.log(`windows: ${windows()}`);
  await run('close_app', { name: 'calculator' });
  await run('open', { target: 'youtube' });
  await run('open', { target: 'no-such-thing-at-all' });
  await run('open', { target: 'paint' });
  await sleep(3000);
  console.log(`windows: ${windows()}`);
  await run('close_app', { name: 'paint' });
  await run('run_powershell', { command: 'Get-Date; Write-Error "a made-up error"' });
  await run('run_powershell', { command: 'Get-Item C:\\no-such-folder-here' });
  await run('run_powershell', { command: 'cmd /c "echo said on stderr 1>&2"' });
  await run('run_powershell', { command: '$x = 6; "six times seven is $($x * 7)"' });
  fs.writeFileSync(path.join(host.folders.desktop, 'notes.txt'), 'bank');
  fs.mkdirSync(path.join(host.folders.desktop, 'Projects'), { recursive: true });
  await run('move_file', { from: 'notes.txt', to: 'Desktop\\Projects' });
  await run('move_file', { from: 'Desktop\\Projects\\notes.txt', to: 'call.txt' });
  await run('find_files', { name: 'call' });
  await run('run_powershell', { command: 'Get-CimInstance Win32_Battery | Select-Object EstimatedChargeRemaining' });
  await run('run_powershell', { command: 'Get-PSDrive -PSProvider FileSystem' });
  await run('run_powershell', { command: 'Get-Process | Where-Object MainWindowTitle | Select-Object ProcessName, MainWindowTitle' });
  await run('run_powershell', { command: '1..5 | ForEach-Object { (New-Object -ComObject WScript.Shell).SendKeys([string][char]175) }' });
  await run('run_powershell', { command: 'Get-Volume -DriveLetter C -FreeSpace' });
})();
