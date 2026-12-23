#!/usr/bin/env python3
"""Runs Windows in a virtual machine on a GitHub runner and carries out test steps in it.

Steps arrive as lines "<id> <vm> <blob sha>" in the notes of a draft release, and results go back
as git blobs listed in the notes of another one. Temporary: used while testing, then removed.
"""
import base64
import io
import json
import shutil
import os
import queue
import subprocess
import sys
import tarfile
import threading
import time
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from vmctl import Qmp, OUT, WORK  # noqa: E402

VM = os.environ['VM']
REPO = os.environ['GITHUB_REPOSITORY']
COMMANDS = os.environ['COMMANDS_RELEASE']
RESULTS = os.environ['RESULTS_RELEASE']
SOURCE = Path(os.environ['GITHUB_WORKSPACE'])
SHARE = WORK / 'share'  # what the guest can download
PORT = 8123
IDLE = 75 * 60  # give up when nothing has been asked for this long
AUDIO = Path('/tmp/xdg')
GUEST = OUT / 'guest'  # pictures and files made for scripts running in the guest
SAY = WORK / 'say'  # recordings the guest wants spoken into its microphone

report = {'vm': VM, 'progress': [], 'results': {}}
lock = threading.Lock()
jobs = {'user': queue.Queue(), 'admin': queue.Queue()}
answers, waiting, seen = {}, {}, {}


def log(text):
    line = f'{time.strftime("%H:%M:%S")} {text}'
    print(line, flush=True)
    report['progress'] = (report['progress'] + [line])[-60:]


def gh(*args, data=None):
    for attempt in range(5):
        run = subprocess.run(['gh', 'api', *args], input=data, capture_output=True, text=True)
        if run.returncode == 0:
            return run.stdout
        print('gh failed:', run.stderr.strip()[:300], flush=True)
        time.sleep(5 * (attempt + 1))
    raise RuntimeError(f'gh api {args[0]} failed')


def publish():
    with lock:
        body = json.dumps({'body': json.dumps(report, indent=1)})
        gh('-X', 'PATCH', f'repos/{REPO}/releases/{RESULTS}', '--input', '-', data=body)


def blob_up(payload):
    body = json.dumps({'content': base64.b64encode(payload).decode(), 'encoding': 'base64'})
    return json.loads(gh(f'repos/{REPO}/git/blobs', '--input', '-', data=body))['sha']


def pack(text, folder):
    """What was printed, plus every file made for this step, as one blob."""
    buffer = io.BytesIO()
    with tarfile.open(fileobj=buffer, mode='w:gz') as tar:
        data = text.encode()
        info = tarfile.TarInfo('output.txt')
        info.size = len(data)
        tar.addfile(info, io.BytesIO(data))
        for file in sorted(folder.iterdir()) if folder.is_dir() else []:
            if file.is_file() and file.stat().st_size < 30_000_000:
                tar.add(file, arcname=file.name)
                file.unlink()
    return blob_up(buffer.getvalue())


class Handler(BaseHTTPRequestHandler):
    """The guest's side: it asks for jobs, fetches files and sends results."""

    protocol_version = 'HTTP/1.1'

    def log_message(self, *args):
        pass

    def reply(self, code, data=b'', kind='application/json'):
        self.send_response(code)
        self.send_header('Content-Type', kind)
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def body(self):
        return self.rfile.read(int(self.headers.get('Content-Length', 0)))

    def do_GET(self):
        parts = self.path.split('/')
        if parts[1] == 'next':
            name = parts[2]
            seen[name] = time.time()
            try:
                job = jobs[name].get(timeout=30)
            except queue.Empty:
                job = {}
            return self.reply(200, json.dumps(job).encode())
        if parts[1] == 'files':
            file = (SHARE / '/'.join(parts[2:])).resolve()
            if file.is_relative_to(SHARE.resolve()) and file.is_file():
                return self.reply(200, file.read_bytes(), 'application/octet-stream')
        self.reply(404)

    def do_POST(self):
        parts = self.path.split('/')
        data = self.body()
        if parts[1] == 'result':
            answers[parts[2]] = data.decode('utf-8-sig', 'replace')
            waiting.setdefault(parts[2], threading.Event()).set()
            return self.reply(200)
        if parts[1] == 'upload':
            (GUEST / Path(parts[2]).name).write_bytes(data)
            return self.reply(200)
        if parts[1] == 'say':
            (SAY / Path(parts[2]).name).write_bytes(data)
            return self.reply(200)
        if parts[1] == 'ctl':  # the mouse, keys, sound and screenshots, for a script inside the guest
            args = [str(arg) for arg in json.loads(data)]
            if args[0] == 'say':
                args[1] = str(SAY / Path(args[1]).name)
            try:
                done = subprocess.run([sys.executable, str(HERE / 'vmctl.py'), *args], capture_output=True, text=True,
                                      timeout=600, env={**os.environ, 'OUT': str(GUEST), 'WORK': str(WORK)})
            except subprocess.TimeoutExpired:
                return self.reply(500, b'timeout', 'text/plain')
            text = done.stdout if not done.returncode else done.stderr[-3000:]
            return self.reply(500 if done.returncode else 200, text.encode(), 'text/plain; charset=utf-8')
        self.reply(404)


def serve():
    ThreadingHTTPServer(('127.0.0.1', PORT), Handler).serve_forever()


def run(*args, **options):
    print('$', ' '.join(map(str, args)), flush=True)
    return subprocess.run(list(map(str, args)), check=True, **options)


def prepare_audio():
    """A sound server with a speaker we can record and a microphone we can speak into."""
    AUDIO.mkdir(mode=0o700, exist_ok=True)
    os.environ['XDG_RUNTIME_DIR'] = str(AUDIO)
    run('pulseaudio', '--start', '--exit-idle-time=-1')
    for name in ('speaker', 'mic_in'):
        run('pactl', 'load-module', 'module-null-sink', f'sink_name={name}', f'sink_properties=device.description={name}')
    run('pactl', 'load-module', 'module-remap-source', 'master=mic_in.monitor', 'source_name=virtmic')
    run('pactl', 'set-default-sink', 'speaker')
    run('pactl', 'set-default-source', 'virtmic')


def build_share():
    """What the guest needs: the download as the user gets it, the tests, Node and Puppeteer."""
    SHARE.mkdir(parents=True, exist_ok=True)
    run('git', '-C', SOURCE, 'archive', '--format=zip', '-o', SHARE / 'Companion.zip', 'HEAD', 'companion', ':(exclude)companion/tests')
    run('git', '-C', SOURCE, 'archive', '--format=zip', '-o', SHARE / 'tests.zip', 'HEAD', 'companion/tests')
    node = subprocess.run(['node', '--version'], capture_output=True, text=True, check=True).stdout.strip()
    run('curl', '-sSL', '--fail', '-o', SHARE / 'node.zip', f'https://nodejs.org/dist/{node}/node-{node}-win-x64.zip')
    (SHARE / 'node.txt').write_text(f'node-{node}-win-x64')
    harness = WORK / 'harness'
    harness.mkdir(exist_ok=True)
    run('npm', 'install', '--no-audit', '--no-fund', '--prefix', harness, 'puppeteer-core@24')
    run('bash', '-c', f'cd "{harness}" && zip -qr "{SHARE}/harness.zip" node_modules')


def download_windows():
    iso = WORK / 'windows.iso'
    log('downloading Windows from Microsoft')
    publish()
    run('curl', '-sS', '-L', '--fail', '--retry', '5', '-o', iso, os.environ['ISO_URL'])
    digest = subprocess.run(['sha256sum', str(iso)], capture_output=True, text=True, check=True).stdout.split()[0]
    log(f'Windows image: {iso.stat().st_size} bytes, sha256 {digest}')
    if digest != os.environ['ISO_SHA256'].lower():
        raise SystemExit('The Windows image does not match its checksum.')
    return iso


def start_qemu(iso):
    media = WORK / 'unattend'
    media.mkdir(exist_ok=True)
    for name in ('autounattend.xml', 'setup.ps1', 'agent.ps1'):
        (media / name).write_bytes((HERE / name).read_bytes())
    run('genisoimage', '-quiet', '-J', '-r', '-V', 'UNATTEND', '-o', WORK / 'unattend.iso', media)
    run('iasl', '-p', WORK / 'battery', HERE / 'battery.asl')
    run('qemu-img', 'create', '-f', 'qcow2', WORK / 'disk.qcow2', '64G')
    india = datetime.now(timezone.utc) + timedelta(hours=5, minutes=30)
    args = [
        'qemu-system-x86_64', '-name', VM,
        '-machine', 'q35,accel=kvm', '-global', 'ICH9-LPC.disable_s3=0', '-global', 'ICH9-LPC.disable_s4=0',
        '-cpu', 'host,hv_relaxed,hv_vapic,hv_spinlocks=0x1fff,hv_time', '-smp', '4,sockets=1,cores=4,threads=1', '-m', '10G',
        '-rtc', f'base={india:%Y-%m-%dT%H:%M:%S},clock=host',
        '-drive', f'file={WORK}/disk.qcow2,if=none,id=disk,format=qcow2,cache=unsafe,discard=unmap',
        '-device', 'ide-hd,drive=disk,bus=ide.0,bootindex=1',
        '-drive', f'file={iso},if=none,id=dvd,media=cdrom,readonly=on', '-device', 'ide-cd,drive=dvd,bus=ide.1,bootindex=2',
        '-drive', f'file={WORK}/unattend.iso,if=none,id=unattend,media=cdrom,readonly=on', '-device', 'ide-cd,drive=unattend,bus=ide.2',
        '-netdev', 'user,id=net0', '-device', 'e1000e,netdev=net0,id=nic0',
        '-vga', 'none', '-device', 'VGA,vgamem_mb=64',
        '-device', 'qemu-xhci,id=xhci', '-device', 'usb-tablet,bus=xhci.0',
        '-audiodev', f'pa,id=snd0,server=unix:{AUDIO}/pulse/native,out.name=speaker,in.name=virtmic',
        '-device', 'ich9-intel-hda', '-device', 'hda-micro,audiodev=snd0',
        '-acpitable', f'file={WORK}/battery.aml',
        '-qmp', f'unix:{WORK}/qmp.sock,server=on,wait=off',
        '-qmp', f'unix:{WORK}/qmp2.sock,server=on,wait=off',
        '-qmp', f'unix:{WORK}/qmp3.sock,server=on,wait=off',
        '-display', 'none',
    ]
    print('$', ' '.join(args), flush=True)
    return subprocess.Popen(args, stdout=open(WORK / 'qemu.log', 'ab'), stderr=subprocess.STDOUT)


def snapshot(qmp):
    try:
        qmp.screenshot(WORK / 'screen.jpg')
        report['screen'] = blob_up((WORK / 'screen.jpg').read_bytes())
    except Exception as error:  # a picture is only a help to see where it is
        log(f'no screenshot: {error}')


def wait_for_windows(qemu, qmp):
    started = time.time()
    shown = 0
    while not {'user', 'admin'} <= set(seen):
        if qemu.poll() is not None:
            raise SystemExit('QEMU stopped: ' + (WORK / 'qemu.log').read_text()[-3000:])
        if time.time() - started > 75 * 60:
            snapshot(qmp)
            publish()
            raise SystemExit('Windows did not finish installing.')
        if time.time() - shown > 180:
            shown = time.time()
            size = (WORK / 'disk.qcow2').stat().st_size / 1e9
            log(f'installing Windows: {int((time.time() - started) / 60)} min, disk {size:.1f} GB')
            snapshot(qmp)
            publish()
        time.sleep(5)


def carry_out(number, command, folder):
    kind, script, limit = command['type'], command.get('script', ''), int(command.get('timeout', 600))
    if kind in ('guest', 'admin'):
        job = {'id': f'{number}-{int(time.time())}', 'script': script, 'timeout': limit}
        event = waiting.setdefault(job['id'], threading.Event())
        jobs['user' if kind == 'guest' else 'admin'].put(job)
        done = event.wait(limit + 90)
        return done, answers.pop(job['id'], 'no answer from the guest')
    if kind == 'host':
        path = WORK / f'step-{number}.sh'
        path.write_text(script)
        environment = {**os.environ, 'OUT': str(folder), 'SHARE': str(SHARE), 'WORK': str(WORK), 'PATH': f'{HERE}:{os.environ["PATH"]}'}
        try:
            done = subprocess.run(['bash', str(path)], capture_output=True, text=True, timeout=limit, env=environment, cwd=SOURCE)
        except subprocess.TimeoutExpired as error:
            return False, f'timeout after {limit}s\n{error.stdout}'
        errors = f'\n--- stderr\n{done.stderr}' if done.stderr else ''
        return done.returncode == 0, f'{done.stdout}{errors}\nexit {done.returncode}'
    return False, f'unknown kind of step: {kind}'


def commands():
    return (json.loads(gh(f'repos/{REPO}/releases/{COMMANDS}')).get('body') or '').splitlines()


def handle(number, command):
    folder = GUEST if command['type'] in ('guest', 'admin') else OUT / number
    folder.mkdir(parents=True, exist_ok=True)
    try:
        ok, text = carry_out(number, command, folder)
    except Exception as error:
        ok, text = False, f'host error: {error!r}'
    report['results'][number] = {'blob': pack(text, folder), 'ok': ok}
    for old_number in sorted(report['results'])[:-40]:
        del report['results'][old_number]
    publish()
    if folder != GUEST:
        shutil.rmtree(folder, ignore_errors=True)


def command_loop(qemu, old):
    """Runs beside everything else, so that the machine can be looked at while it installs."""
    done = set(old)
    last = time.time()
    running = []
    while qemu.poll() is None:
        try:
            for line in commands():
                parts = line.split()
                if len(parts) != 3 or parts[0] in done or parts[1] not in (VM, 'all'):
                    continue
                number, _, sha = parts
                done.add(number)
                command = json.loads(base64.b64decode(json.loads(gh(f'repos/{REPO}/git/blobs/{sha}'))['content']))
                if command['type'] == 'quit':
                    log('asked to stop')
                    publish()
                    qemu.kill()
                    return
                log(f'step {number} ({command["type"]})')
                thread = threading.Thread(target=handle, args=(number, command), daemon=True)
                thread.start()
                running.append(thread)
                last = time.time()
        except Exception as error:  # the channel had a hiccup; try again
            log(f'channel: {error}')
        running = [thread for thread in running if thread.is_alive()]
        if running:
            last = time.time()
        if time.time() - last > IDLE:
            log('nothing asked for a long time; stopping')
            publish()
            qemu.kill()
            return
        time.sleep(8)


def main():
    for folder in (WORK, SHARE, OUT, GUEST, SAY):
        folder.mkdir(parents=True, exist_ok=True)
    old = {line.split()[0] for line in commands() if line.split()[1:2] and line.split()[1] in (VM, 'all')}
    log(f'starting; {len(old)} earlier steps ignored')
    publish()
    threading.Thread(target=serve, daemon=True).start()
    prepare_audio()
    build_share()
    iso = download_windows()
    log(subprocess.run(['df', '-h', '--output=target,avail', str(WORK), '/'], capture_output=True, text=True).stdout.replace('\n', '; '))
    qemu = start_qemu(iso)
    try:
        qmp = Qmp('qmp.sock', patience=60)
        steps = threading.Thread(target=command_loop, args=(qemu, old))
        steps.start()
        wait_for_windows(qemu, qmp)
        log('Windows is ready')
        snapshot(qmp)
        publish()
        steps.join()
    except BaseException as error:
        log(f'failed: {error}')
        publish()
        raise
    finally:
        qemu.kill()


if __name__ == '__main__':
    main()
