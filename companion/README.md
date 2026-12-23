# Companion

A 3D character that lives on your Windows desktop. It stands on top of your other windows,
walks around, chats by text or voice, remembers you, and can use your PC when you let it.
The AI and the speech recognition run on your own computer. What you say stays there, unless you ask
it for something online, such as a web search.

It is an AI program. It is not a person and it is not conscious.

## Start it

You need 64-bit Windows 10 (version 1803 or newer) or Windows 11, about 5 GB of free disk
space, and internet for the first start.

1. Unzip the folder somewhere you will keep it, for example `Documents\Companion`.
2. Double-click `start.bat`. If Windows warns about a downloaded file, choose **Run**
   (or **More info**, then **Run anyway**).
3. The first time it downloads about 3.7 GB and checks each file. If it stops, run
   `start.bat` again; it carries on where it left off. If your PC lacks the Microsoft Visual C++
   runtime, it installs that too, and Windows asks you to allow it.
4. The character appears at the bottom right and asks what it may do on your PC.

From then on, `start.bat` opens it in a few seconds. The model needs a little longer to wake
up. Quit from the menu or the round icon next to the clock.

## Your own 3D model

It starts with a sample character. To use yours, drag your `.vrm` file onto it, or choose
**Change 3D model** in the menu. You can give each character its own model in Settings.
Your file is copied to `%APPDATA%\Companion\models`.

## Moving and talking

| To | Do this |
|---|---|
| Move it | Drag it with the mouse; it stands still while the mouse is over it |
| Resize it | Scroll over it, or drag the arrow button above it |
| Chat | Click it, or press **Ctrl+Alt+C** |
| Talk | Press **Ctrl+Alt+Space** (or the microphone button), speak, and stop |
| Talk without pressing anything | **Hands-free** |
| Stop whatever it is doing | **Ctrl+Alt+X** (or Esc in the chat) |
| Everything else | Right-click it, or use the icon next to the clock |

Clicks on the empty space around it go through to the window behind.

Speech recognition understands English. The voice is one of the voices installed in Windows.
Voices marked "online" send the spoken text to Microsoft; the others stay on your PC.

## Characters

**Nova** (warm and playful), **Mira** (bright and encouraging), **Sage** (calm and thoughtful)
and **Rex** (dry and teasing). Each keeps its own chat, notes and diary. **New character…**
makes your own from a name and a few lines about its personality. To change the built-in
ones, edit `characters/<name>/persona.md`; the rules they all follow are in
`characters/how-to-talk.md` and `behaviour/`. The first reply after switching character takes
longer, while the model reads about the new one.

## What it can do on your PC

You choose, and can change it any time under **Access to my PC**:

| Level | What happens |
|---|---|
| **Full freedom** | It opens and closes apps, types, presses keys and clicks in them, reads what a window shows, opens files and websites, makes folders, reads, writes, moves and deletes files, and runs PowerShell commands (installing programs with `winget`, changing settings) without asking |
| **Ask me first** | It looks, opens, reads the window in front and changes the volume by itself, and asks before changing, closing, typing or clicking |
| **Chat only** | No access at all |

Ask in plain words: "open Spotify", "search for cheap flights to Tokyo", "what's in my Downloads
folder?", "make a shopping list on my desktop", "how much battery or free space do I have?",
"type hello in Notepad", "click Save", "what's on my screen?", "turn the volume up", "lock my PC",
"close Notepad".

Even with full freedom it asks before shutting down, restarting or signing out, before the usual
commands that would wipe a drive or a whole folder such as Documents, empty the Recycle Bin or
delete parts of the registry, and before clicking buttons such as **Format**, **Erase** or
**Shut down**. Those checks read the command's or button's text, so do not count on them to catch
everything.

**Administrator rights** are a separate switch, off at first: tick it in Settings, or right-click
the character. Windows asks you to allow it, and the character restarts with them. It then keeps
them each time it starts, until you untick it. Without them Windows refuses some things, such as
installing for every user or changing system settings. Programs and websites it opens still run
with your usual rights.

**Please know the risks before choosing full freedom.** This is a small AI model. It can
misunderstand you, pick the wrong file or write a wrong command. Text inside a file or web
page it reads can also push it into doing something you did not ask for. It runs with your
user account, so it can do what you can do. A file it deletes, or writes over, with its own
file tools goes to the Recycle Bin first; one that a PowerShell command deletes or changes does
not. Every action is written to `%APPDATA%\Companion\actions.log`. Keep backups of anything
you care about.

## When you are quiet

After 3 minutes it updates its notes and diary, after 5 it may say something, after 15 it
dozes off. Change these in `behaviour/body.json`. See, delete or clear what it remembers in
**Settings**.

## Where things are kept

Chats, notes, diary, settings, your models and the logs are in `%APPDATA%\Companion`.
The downloaded programs and the AI model are in the `runtime` folder here. To remove
everything, delete both.

## If something goes wrong

| What you see | What to do |
|---|---|
| The download stops | Run `start.bat` again |
| "My thinking engine did not start" or "keeps stopping" | Restart the PC once; if it stays, send `%APPDATA%\Companion\llama.log` |
| "Cannot use the microphone" | Windows Settings → Privacy & security → Microphone → allow desktop apps |
| A hotkey does nothing | Another program uses it; use the menu or buttons instead |
| The character is off the screen | Delete `%APPDATA%\Companion\settings.json` and start again |

## Parts

| Path | What it does | Origin |
|---|---|---|
| `start.bat` | Downloads what is needed and starts it | New |
| `desktop/` | The desktop window, tray and hotkeys, model servers, PC actions | New |
| `index.html`, `app/` | Character, chat, voice, memory, walking | New; 3D libraries in `app/vendor/` are MIT |
| `characters/` | Who each character is and how they talk | New |
| `behaviour/` | Self-knowledge, PC rules, mood and gesture tags, memory, diary | New; memory adapted from AIRI, diary from Amica |
| `animations/` | Motion clips | Various open licences, see `animations/CREDITS.md` |
| `originals/` | Code and prompt text copied from AIRI and Amica, for reference | MIT |
| `card/`, `make_card.py` | A character as a card file for [AIRI](https://github.com/moeru-ai/airi) | New |
| `tests/` (in the repository only) | Checks run on a Windows machine | New |

## Sources

| Project | Used for | Licence |
|---|---|---|
| [ggml-org/llama.cpp](https://github.com/ggml-org/llama.cpp) | Runs the chat model (build b13368) | MIT |
| [google/gemma-4-E2B-it](https://huggingface.co/google/gemma-4-E2B-it) | The chat model | Apache 2.0 |
| [ggml-org/whisper.cpp](https://github.com/ggml-org/whisper.cpp) | Speech recognition (build b5907) | MIT |
| [openai/whisper](https://github.com/openai/whisper) | The speech model, `base.en` | MIT |
| [electron/electron](https://github.com/electron/electron) | The desktop window (45.8.2) | MIT |
| [three.js](https://github.com/mrdoob/three.js), [three-vrm](https://github.com/pixiv/three-vrm) | 3D | MIT, see `app/vendor/` |
| [moeru-ai/airi](https://github.com/moeru-ai/airi) | v0.16.2, commit `1dc6837` | MIT, `originals/airi/LICENSE` |
| [semperai/amica](https://github.com/semperai/amica) | commit `b337a9a` | MIT, `originals/amica/LICENSE` |
| [pixiv/ChatVRM](https://github.com/pixiv/ChatVRM) | One idle clip, and the sample character (VRoid AvatarSample_B) | MIT; the avatar's own terms allow use and sharing |
| [state-alchemists/zrb-avatar](https://github.com/state-alchemists/zrb-avatar) | commit `e93eff6`; only its CC0 and CC BY clips | See `animations/CREDITS.md` |

Your 3D model is never added to Git; `.gitignore` blocks model files.
