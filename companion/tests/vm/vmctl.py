#!/usr/bin/env python3
"""Pokes the test machine from outside: screenshots, keys, mouse, sleep and wake, network,
microphone and speaker."""
import json
import os
import shutil
import signal
import socket
import subprocess
import sys
import time
from pathlib import Path

WORK = Path(os.environ.get('WORK', '/mnt/vm'))
OUT = Path(os.environ.get('OUT') or WORK / 'out')  # where pictures and recordings go


class Qmp:
    """One connection to QEMU's control socket. Each socket takes one client at a time."""

    def __init__(self, name, patience=30):
        until = time.time() + patience
        while True:
            try:
                self.sock = socket.socket(socket.AF_UNIX)
                self.sock.connect(str(WORK / name))
                break
            except OSError:
                if time.time() > until:
                    raise
                time.sleep(0.5)
        self.file = self.sock.makefile('rw')
        self.events = []
        self.read()
        self.cmd('qmp_capabilities')

    def read(self):
        while True:
            line = self.file.readline()
            if not line:
                raise EOFError('QEMU closed the control socket')
            message = json.loads(line)
            if 'event' in message:
                self.events.append(message['event'])
                continue
            return message

    def cmd(self, name, **arguments):
        self.file.write(json.dumps({'execute': name, 'arguments': arguments}) + '\n')
        self.file.flush()
        message = self.read()
        if 'error' in message:
            raise RuntimeError(message['error']['desc'])
        return message.get('return')

    def screenshot(self, path):
        """The guest's screen as a JPEG at `path`."""
        png = Path(str(path) + '.png')
        self.cmd('screendump', filename=str(png), format='png')
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', str(png), '-q:v', '5', str(path)], check=True)
        png.unlink()

    def screen_size(self):
        png = WORK / 'size.png'
        self.cmd('screendump', filename=str(png), format='png')
        data = png.read_bytes()[:24]
        return int.from_bytes(data[16:20], 'big'), int.from_bytes(data[20:24], 'big')

    def chord(self, chord):
        """Keys pressed together, as a person would: 'alt-y', 'ret', 'ctrl-alt-spc'."""
        keys = [{'type': 'qcode', 'data': KEYS.get(key, key)} for key in chord.split('-')]
        self.cmd('send-key', keys=keys, **{'hold-time': 80})

    def click(self, x, y, kind='left'):
        width, height = self.screen_size()
        at = [{'type': 'abs', 'data': {'axis': 'x', 'value': int(x * 32767 / width)}},
              {'type': 'abs', 'data': {'axis': 'y', 'value': int(y * 32767 / height)}}]
        self.cmd('input-send-event', events=at)
        time.sleep(0.3)
        button = 'right' if kind == 'right' else 'left'
        for _ in range(2 if kind == 'double' else 1):
            self.cmd('input-send-event', events=[{'type': 'btn', 'data': {'button': button, 'down': True}}])
            time.sleep(0.08)
            self.cmd('input-send-event', events=[{'type': 'btn', 'data': {'button': button, 'down': False}}])
            time.sleep(0.08)


KEYS = {'enter': 'ret', 'space': 'spc', 'win': 'meta_l', 'pgup': 'pgup', 'del': 'delete'}
SHIFTED = dict(zip('!@#$%^&*()_+{}|:"<>?~', '1234567890-=[]\\;\',./`'))
NAMED = {' ': 'spc', '-': 'minus', '=': 'equal', '[': 'bracket_left', ']': 'bracket_right', '\\': 'backslash',
         ';': 'semicolon', "'": 'apostrophe', ',': 'comma', '.': 'dot', '/': 'slash', '`': 'grave_accent', '\n': 'ret'}


def type_text(qmp, text):
    for char in text:
        shift = char.isupper() or char in SHIFTED
        base = SHIFTED.get(char, char.lower())
        key = NAMED.get(base, base)
        keys = ([{'type': 'qcode', 'data': 'shift'}] if shift else []) + [{'type': 'qcode', 'data': key}]
        qmp.cmd('send-key', keys=keys)
        time.sleep(0.05)


def spawn(args, log):
    """A process that keeps running after this command ends."""
    with open(log, 'ab') as sink:
        return subprocess.Popen(args, stdin=subprocess.DEVNULL, stdout=sink, stderr=sink, start_new_session=True)


def stop(pid_file):
    if not pid_file.exists():
        return
    pid = int(pid_file.read_text())
    try:
        os.kill(pid, signal.SIGINT)
        for _ in range(50):
            time.sleep(0.1)
            os.kill(pid, 0)
        os.kill(pid, signal.SIGKILL)
    except ProcessLookupError:
        pass
    pid_file.unlink()


def listen(name):
    """Record what the guest plays through its speaker."""
    folder = WORK / 'rec'
    folder.mkdir(exist_ok=True)
    stop(folder / 'listen.pid')
    process = spawn(['parecord', '--device=speaker.monitor', '--file-format=wav', str(folder / f'{name}.wav')],
                    folder / 'listen.log')
    (folder / 'listen.pid').write_text(str(process.pid))
    (folder / 'listen.name').write_text(name)


def stop_listening():
    folder = WORK / 'rec'
    stop(folder / 'listen.pid')
    name = (folder / 'listen.name').read_text()
    path = folder / f'{name}.wav'
    shutil.copy(path, OUT / f'{name}.wav')
    return path


def volume(path):
    run = subprocess.run(['ffmpeg', '-hide_banner', '-i', str(path), '-af', 'volumedetect', '-f', 'null', '-'],
                         capture_output=True, text=True)
    return ' '.join(line.split('] ', 1)[-1] for line in run.stderr.splitlines() if '_volume' in line or 'Duration' in line)


def hear(path):
    """What is said in a recording, by a speech model of our own."""
    from faster_whisper import WhisperModel

    model = WhisperModel('base.en', device='cpu', compute_type='int8')
    segments, _ = model.transcribe(str(path), language='en', vad_filter=True)
    return ' '.join(segment.text.strip() for segment in segments)


def frames(folder):
    """Screen pictures with their times until stopped (the recorder's own process)."""
    qmp = Qmp('qmp3.sock')
    running = [True]
    signal.signal(signal.SIGINT, lambda *_: running.clear())
    times = open(folder / 'times.txt', 'w')
    number = 0
    while running:
        started = time.time()
        png = folder / f'{number:06d}.png'
        try:
            qmp.cmd('screendump', filename=str(png), format='png')
        except RuntimeError:
            time.sleep(0.5)
            continue
        times.write(f'{png.name} {started}\n')
        times.flush()
        number += 1
        time.sleep(max(0, 0.25 - (time.time() - started)))


def record_start(name):
    folder = WORK / 'rec' / name
    shutil.rmtree(folder, ignore_errors=True)
    folder.mkdir(parents=True)
    sound = spawn(['parecord', '--device=speaker.monitor', '--file-format=wav', str(folder / 'audio.wav')], folder / 'log')
    (folder / 'audio.started').write_text(str(time.time()))
    pictures = spawn([sys.executable, str(Path(__file__).resolve()), '_frames', str(folder)], folder / 'log')
    (WORK / 'rec' / 'record.name').write_text(name)
    (folder / 'sound.pid').write_text(str(sound.pid))
    (folder / 'pictures.pid').write_text(str(pictures.pid))


def record_stop(width=1280):
    name = (WORK / 'rec' / 'record.name').read_text()
    folder = WORK / 'rec' / name
    stop(folder / 'pictures.pid')
    stop(folder / 'sound.pid')
    shots = [line.split() for line in (folder / 'times.txt').read_text().splitlines()]
    lines = []
    for index, (picture, at) in enumerate(shots):
        until = float(shots[index + 1][1]) if index + 1 < len(shots) else float(at) + 0.25
        lines += [f"file '{picture}'", f'duration {max(0.05, until - float(at)):.3f}']
    (folder / 'list.txt').write_text('\n'.join(lines))
    offset = float(shots[0][1]) - float((folder / 'audio.started').read_text())
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', str(folder / 'list.txt'),
                    '-ss', f'{max(0, offset):.3f}', '-i', str(folder / 'audio.wav'),
                    '-vf', f'scale={width}:-2,fps=6', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '30',
                    '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '64k', '-shortest', str(OUT / f'{name}.mp4')], check=True)
    shutil.rmtree(folder)


def main(argv):
    if argv[0] == '_frames':
        return frames(Path(argv[1]))
    command, args = argv[0], argv[1:]
    if command == 'say':  # into the guest's microphone
        subprocess.run(['paplay', '--device=mic_in', args[0]], check=True)
    elif command == 'listen':
        listen(args[0])
    elif command == 'heard':
        path = stop_listening()
        print(volume(path))
        print('transcript:', hear(path))
    elif command == 'transcribe':
        print(volume(args[0]))
        print('transcript:', hear(args[0]))
    elif command == 'record':
        if args[0] == 'start':
            record_start(args[1])
        else:
            record_stop()
    else:
        qmp = Qmp('qmp2.sock')
        if command == 'shot':
            qmp.screenshot(OUT / f'{args[0]}.jpg')
        elif command == 'keys':
            for chord in args:
                qmp.chord(chord)
                time.sleep(0.4)
        elif command == 'type':
            type_text(qmp, args[0])
        elif command == 'click':
            qmp.click(int(args[0]), int(args[1]), args[2] if len(args) > 2 else 'left')
        elif command == 'move':
            width, height = qmp.screen_size()
            qmp.cmd('input-send-event', events=[
                {'type': 'abs', 'data': {'axis': 'x', 'value': int(int(args[0]) * 32767 / width)}},
                {'type': 'abs', 'data': {'axis': 'y', 'value': int(int(args[1]) * 32767 / height)}}])
        elif command == 'size':
            print(*qmp.screen_size())
        elif command == 'status':
            print(json.dumps(qmp.cmd('query-status')))
        elif command == 'wake':
            qmp.cmd('system_wakeup')
        elif command == 'net':
            qmp.cmd('set_link', name='net0', up=args[0] == 'on')
        else:
            raise SystemExit(f'unknown command {command}')


if __name__ == '__main__':
    main(sys.argv[1:])
