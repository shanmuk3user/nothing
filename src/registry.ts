import type { LucideIcon } from 'lucide-react'
import {
  AudioLines,
  Binary,
  Bug,
  Calculator,
  Clock,
  Dna,
  FileJson2,
  FileTerminal,
  Gamepad2,
  ImageDown,
  KeyRound,
  Mail,
  Mic,
  MonitorPlay,
  Music4,
  Radar,
  ShieldCheck,
  Sparkles,
  Siren,
  SquareTerminal,
  Tv,
  Type,
} from 'lucide-react'
import type { ComponentType } from 'react'

import { HomeDashboard } from './tools/Home'
import { MatrixRain } from './tools/screensavers/MatrixRain'
import { DvdBounce } from './tools/screensavers/DvdBounce'
import { GameOfLife } from './tools/screensavers/GameOfLife'
import { LavaLamp } from './tools/screensavers/LavaLamp'
import { FakeOS } from './tools/screensavers/FakeOS'
import { ClockScreensaver } from './tools/screensavers/ClockScreensaver'
import { CodeNotepad } from './tools/dev/CodeNotepad'
import { PasswordStudio } from './tools/dev/PasswordStudio'
import { EmailInspector } from './tools/dev/EmailInspector'
import { JsonStudio } from './tools/dev/JsonStudio'
import { TokenCounter } from './tools/dev/TokenCounter'
import { SynthStudio } from './tools/media/SynthStudio'
import { Visualizer } from './tools/media/Visualizer'
import { AsciiStudio } from './tools/media/AsciiStudio'
import { ImageLab } from './tools/media/ImageLab'
import { Observatory } from './tools/space/Observatory'
import { Arcade } from './tools/space/Arcade'

export type ToolCategory = 'screensavers' | 'security-dev' | 'media-audio' | 'space-retro' | 'root'

export interface ToolDef {
  id: string
  name: string
  /** File name shown in the sidebar tree. */
  file: string
  summary: string
  keywords: string[]
  category: ToolCategory
  icon: LucideIcon
  component: ComponentType
  /** Can be opened borderless as a screensaver / desktop wallpaper. */
  wallpaper: boolean
  /** Offered in the sleep-screensaver picker. */
  screensaver?: boolean
  status?: 'stable' | 'beta'
}

export const TOOLS: ToolDef[] = [
  /* ----------------------------- screensavers ----------------------------- */
  {
    id: 'matrix',
    name: 'Matrix Digital Rain',
    file: 'matrix.ts',
    summary: 'Katakana & hex rain with 5 palettes, speed control, clock overlay and a hidden message mode.',
    keywords: ['matrix', 'rain', 'katakana', 'green', 'screensaver', 'clock', 'cyberpunk'],
    category: 'screensavers',
    icon: Binary,
    component: MatrixRain,
    wallpaper: true,
    screensaver: true,
  },
  {
    id: 'dvd',
    name: 'Bouncing DVD Logo',
    file: 'dvd.tsx',
    summary: 'Never-aging corner-hunting logo with wall/corner counters and custom text.',
    keywords: ['dvd', 'bounce', 'logo', 'corner', 'screensaver'],
    category: 'screensavers',
    icon: MonitorPlay,
    component: DvdBounce,
    wallpaper: true,
    screensaver: true,
  },
  {
    id: 'life',
    name: "Conway's Game of Life",
    file: 'life.ts',
    summary: 'Interactive cellular automaton with speed control, random seeding and glider-gun / pulsar stamps.',
    keywords: ['life', 'conway', 'automaton', 'cellular', 'glider', 'pulsar', 'screensaver'],
    category: 'screensavers',
    icon: Dna,
    component: GameOfLife,
    wallpaper: true,
    screensaver: true,
  },
  {
    id: 'lava',
    name: 'Lava Lamp',
    file: 'lava.ts',
    summary: 'Metaball fluid simulation with editable colour gradients and heat speed.',
    keywords: ['lava', 'lamp', 'metaball', 'blob', 'fluid', 'screensaver'],
    category: 'screensavers',
    icon: Sparkles,
    component: LavaLamp,
    wallpaper: true,
    screensaver: true,
  },
  {
    id: 'bsod',
    name: 'Fake BSOD & OS Update',
    file: 'bsod.tsx',
    summary: 'Harmless pranks: Windows 11 blue screen with custom stop code, plus Windows/macOS update screens.',
    keywords: ['bsod', 'blue screen', 'crash', 'prank', 'update', 'windows', 'macos', 'screensaver'],
    category: 'screensavers',
    icon: Bug,
    component: FakeOS,
    wallpaper: true,
    screensaver: true,
  },
  {
    id: 'clock',
    name: 'Flip Clock & Orbit',
    file: 'clock.ts',
    summary: 'Minimal retro flip-clock screensaver with an orbiting planetary ring.',
    keywords: ['clock', 'flip', 'time', 'screensaver', 'minimal', 'orbit'],
    category: 'screensavers',
    icon: Clock,
    component: ClockScreensaver,
    wallpaper: true,
    screensaver: true,
  },

  /* ---------------------------- security / dev ---------------------------- */
  {
    id: 'notepad',
    name: 'Multi-Tab Code Notepad',
    file: 'notepad.tsx',
    summary: 'Tabbed editor with line numbers, autosave and a sandboxed live HTML/CSS/JS runner with console.',
    keywords: ['notepad', 'code', 'editor', 'runner', 'sandbox', 'playground', 'html', 'js'],
    category: 'security-dev',
    icon: FileTerminal,
    component: CodeNotepad,
    wallpaper: false,
  },
  {
    id: 'passwords',
    name: 'Password Generator & Entropy',
    file: 'passwords.ts',
    summary: 'Crypto-random passwords or passphrases with an entropy meter and crack-time estimation.',
    keywords: ['password', 'entropy', 'generator', 'passphrase', 'security', 'strength'],
    category: 'security-dev',
    icon: KeyRound,
    component: PasswordStudio,
    wallpaper: false,
  },
  {
    id: 'email',
    name: 'Email Header & SPF/DMARC Inspector',
    file: 'email.ts',
    summary: 'Paste raw headers to expand hop delays, auth results, SPF/DKIM/DMARC verdicts and anomalies.',
    keywords: ['email', 'header', 'spf', 'dkim', 'dmarc', 'forensics', 'phishing', 'security'],
    category: 'security-dev',
    icon: Mail,
    component: EmailInspector,
    wallpaper: false,
  },
  {
    id: 'json',
    name: 'JSON · Diff · RegEx Lab',
    file: 'json.tsx',
    summary: 'Format & validate JSON, compare two blocks with a highlighted diff, and test RegEx with groups.',
    keywords: ['json', 'diff', 'regex', 'regexp', 'format', 'validate', 'compare'],
    category: 'security-dev',
    icon: FileJson2,
    component: JsonStudio,
    wallpaper: false,
  },
  {
    id: 'tokens',
    name: 'LLM Token & Cost Counter',
    file: 'tokens.ts',
    summary: 'Estimate tokens, words and cost across GPT / Claude / Gemini context windows + one-click PII scrubber.',
    keywords: ['llm', 'token', 'cost', 'gpt', 'claude', 'gemini', 'pii', 'scrub', 'privacy'],
    category: 'security-dev',
    icon: Calculator,
    component: TokenCounter,
    wallpaper: false,
  },

  /* ----------------------------- media / audio ---------------------------- */
  {
    id: 'synth',
    name: 'Web Audio Synth & Drums',
    file: 'synth.tsx',
    summary: '8-step drum machine (kick/snare/hat/clap) with BPM swing plus a playable 2-octave synth.',
    keywords: ['synth', 'drums', 'audio', 'web audio', 'bpm', 'sequencer', 'keyboard', 'oscillator'],
    category: 'media-audio',
    icon: Music4,
    component: SynthStudio,
    wallpaper: false,
  },
  {
    id: 'visualizer',
    name: 'Audio Reactive Visualizer',
    file: 'visualizer.tsx',
    summary: 'Frequency bars & radial waveform driven by the built-in demo loop, a local audio file or the mic.',
    keywords: ['visualizer', 'spectrum', 'audio', 'mic', 'microphone', 'fft', 'music', 'screensaver'],
    category: 'media-audio',
    icon: AudioLines,
    component: Visualizer,
    wallpaper: true,
  },
  {
    id: 'ascii',
    name: 'ASCII & Braille Studio',
    file: 'ascii.tsx',
    summary: 'Turn text into ASCII banners or images into mono/colour ASCII & Braille art, export .txt/.png.',
    keywords: ['ascii', 'art', 'banner', 'figlet', 'image', 'braille', 'convert'],
    category: 'media-audio',
    icon: Type,
    component: AsciiStudio,
    wallpaper: false,
  },
  {
    id: 'images',
    name: 'Image Compressor & QR Studio',
    file: 'images.tsx',
    summary: 'Drag-drop resize & compress to WebP/JPEG/PNG with size deltas, plus a customisable QR generator.',
    keywords: ['image', 'compress', 'resize', 'webp', 'jpeg', 'qr', 'qrcode', 'convert'],
    category: 'media-audio',
    icon: ImageDown,
    component: ImageLab,
    wallpaper: false,
  },

  /* ----------------------------- space / retro ---------------------------- */
  {
    id: 'observatory',
    name: 'Cosmic Observatory & World Clock',
    file: 'observatory.tsx',
    summary: 'Live ISS telemetry (offline-cached), Earth age counters and a multi-city world clock wall.',
    keywords: ['iss', 'space', 'telemetry', 'world clock', 'orbit', 'earth', 'observatory'],
    category: 'space-retro',
    icon: Radar,
    component: Observatory,
    wallpaper: false,
  },
  {
    id: 'arcade',
    name: 'Retro Arcade — Snake & Block Drop',
    file: 'arcade.tsx',
    summary: 'Two 60 fps canvas classics with persistent high scores.',
    keywords: ['game', 'snake', 'tetris', 'block drop', 'arcade', 'retro', 'high score'],
    category: 'space-retro',
    icon: Gamepad2,
    component: Arcade,
    wallpaper: false,
  },

  /* --------------------------------- root -------------------------------- */
  {
    id: 'profile',
    name: 'profile.sh',
    file: 'profile.sh',
    summary: 'System dashboard: neofetch banner, machine specs and pinned apps.',
    keywords: ['home', 'profile', 'neofetch', 'about', 'dashboard', 'system'],
    category: 'root',
    icon: SquareTerminal,
    component: HomeDashboard,
    wallpaper: false,
  },
  {
    id: 'terminal',
    name: 'terminal.sh',
    file: 'terminal.sh',
    summary: 'Bottom CLI drawer — help, open, screensaver, theme, neofetch.',
    keywords: ['terminal', 'cli', 'shell', 'console', 'command'],
    category: 'root',
    icon: Tv,
    component: HomeDashboard,
    wallpaper: false,
  },
]

export const TOOL_MAP: Record<string, ToolDef> = Object.fromEntries(TOOLS.map((t) => [t.id, t]))

export const SCREENSAVERS = TOOLS.filter((t) => t.screensaver)

export const CATEGORY_META: Record<
  Exclude<ToolCategory, 'root'>,
  { label: string; dir: string; icon: LucideIcon; blurb: string }
> = {
  screensavers: {
    label: 'Screensavers',
    dir: 'screensavers',
    icon: MonitorPlay,
    blurb: 'Fullscreen ambient & retro displays',
  },
  'security-dev': {
    label: 'Security & Dev',
    dir: 'security-dev',
    icon: ShieldCheck,
    blurb: 'Developer, forensics & data utilities',
  },
  'media-audio': {
    label: 'Media & Audio',
    dir: 'media-audio',
    icon: Mic,
    blurb: 'Synths, visualizers, image & ASCII',
  },
  'space-retro': {
    label: 'Space & Retro',
    dir: 'space-retro',
    icon: Siren,
    blurb: 'Live telemetry & arcade games',
  },
}

export const CATEGORY_ORDER: Array<Exclude<ToolCategory, 'root'>> = [
  'screensavers',
  'security-dev',
  'media-audio',
  'space-retro',
]
