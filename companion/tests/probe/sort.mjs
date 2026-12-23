// Which wording of the sorting question gets yes and no right? Temporary check, run by companion-probe.yml.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const results = process.argv[3] ?? 'results';
const source = readFileSync(path.join(root, 'app/brain.js'), 'utf8');
const now = source.match(/const SORT = `([\s\S]*?)`;/)[1];
const noAsk = now.replace('"what can you do on my computer?" no. ', '');

const shots = [
  ['', 'open spotify', 'yes'],
  ['', 'how do I make pasta?', 'no'],
  ['', 'what programs are open?', 'yes'],
  ['', "I'm so tired today", 'no'],
  ['', 'write a note that says buy milk', 'yes'],
  ['', 'what can you do on my computer?', 'no'],
  ['', 'where did I save my essay?', 'yes'],
  ['', 'did you close it?', 'no'],
  ['', 'look up cheap trains to Delhi', 'yes'],
  ['', 'tell me a story', 'no'],
  ['Do you want me to delete it?', 'yes do it', 'yes'],
  ['Want to hear a joke?', 'sure', 'no'],
];
const ask = (last, text) => `The assistant just said: "${last.slice(-300)}"\nNew message: "${text}"`;

const short = `You sort messages sent to an assistant on the person's Windows PC. Answer "yes" if the new message wants something done or checked on the PC: opening or closing apps and websites, searching the web, playing music or video, files and folders, settings, or the PC's battery, disk, memory or programs. Answer "no" if words alone can answer it: chat, feelings, stories, facts, the time, questions about the assistant or about what was already done, and walking or dancing.`;

const header = now.split('\nExamples:')[0];
const turns = (list) => list.flatMap(([last, text, answer]) => [{ role: 'user', content: ask(last, text) }, { role: 'assistant', content: answer }]);
const more = [
  ...shots,
  ['', "what's my screen resolution?", 'yes'],
  ['', 'write me a poem about rain', 'no'],
  ['', 'is my internet working?', 'yes'],
  ['', "I'm going to open up to him tonight", 'no'],
];
const VARIANTS = {
  now: [{ role: 'system', content: now }],
  shots: [{ role: 'system', content: header }, ...turns(shots)],
  more: [{ role: 'system', content: header }, ...turns(more)],
};

const YES = [
  'open notepad', 'can you open youtube for me', 'open spotify', 'open my downloads folder', 'show me my downloads', "what's in my downloads folder?",
  'what did I download recently?', 'did the pdf finish downloading?', 'what files are on my desktop?', 'read shopping.txt and tell me what is in it',
  'create a folder called Projects on my desktop', 'I need a folder called Taxes on my desktop', 'can you make me a folder for school stuff on the desktop',
  'make a file on my desktop called shopping.txt with milk and eggs in it', 'write down that I need to call the bank tomorrow, in a note on my desktop',
  'make an empty text file called ideas.txt on my desktop', 'delete shopping.txt from my desktop', 'now close notepad', 'close all my chrome windows',
  'rename shopping.txt on my desktop to groceries.txt', 'move notes.txt into the Projects folder on my desktop', 'can you find my resume?',
  'where did I put my resume?', 'find the file called budget', 'do I have a file about taxes?', 'how much free space is left on my C drive?',
  'how much battery do I have left?', 'how much RAM do I have?', 'what apps are running right now?', 'what programs are open right now?',
  'my pc feels slow, can you check what is open?', 'what is my IP address?', 'is my wifi connected?', 'which version of Windows is this?',
  'turn the volume up', 'mute the sound', 'lock my computer', 'can you open the calculator', 'search google for cheap flights to goa',
  'look up the weather in Mumbai', 'search for a biryani recipe', 'google how to fix a leaking tap', 'play some music', 'play some lofi music',
  'put on some songs', 'play a funny cat video', 'put on a video of a rainy day', 'I want to check my email', 'take a screenshot',
  'show me the news', 'set the brightness lower', 'empty the recycle bin', 'open the settings', 'can you start word',
];
const NO = [
  "hi! I'm Sam and I have a maths exam on friday", 'are you conscious? be honest', 'wait, what day did I say my exam is?',
  'my sister Maya is visiting on sunday, she loves mangoes', 'ugh, I failed my driving test today', 'tell me a very short story about a lighthouse',
  'I should really open up to my friend about it', 'go for a little walk', 'give me one fun fact about octopuses',
  "I deleted my whole essay by accident, I'm so sad", 'what is 7 plus 5?', "what's your favourite song?", "I'm bored, entertain me",
  'what can you do on my computer?', 'what kind of things can you help me with?', 'did you delete that file?', 'what time is it?',
  'what day is it today?', 'dance for me!', "thanks, that's all for now", 'can you hear me?', 'how do I make pasta?',
  'I need to close this chapter of my life', 'my boss told me to delete my social media, can you believe it?', "I'm trying to be more open minded",
  'ugh I still have to file my taxes', "let's play a word game", 'can we move on to another topic?', 'I wish I could close my eyes and sleep for a week',
  'remember that I like my coffee black', 'what is the capital of Japan?', 'why is the sky blue?', 'do you like music?', 'what do you think of my plan?',
  'I watched a great video yesterday', 'my laptop died last week, so annoying', 'how was your day?', 'good night', 'who are you?', 'can you help me study?',
];
const CONTEXT = [
  ['There is an old.txt on your desktop. Do you want me to delete it?', 'yes please', 'yes'],
  ['Which folder should I move it to?', 'the documents one', 'yes'],
  ['I can search for that if you like.', 'go ahead', 'yes'],
  ['Your computer has no battery.', 'what programs are open right now?', 'yes'],
  ['Notepad is open for you.', 'now close it', 'yes'],
  ['Want to hear a joke?', 'sure', 'no'],
  ['How was your day?', 'pretty good actually', 'no'],
  ['I moved old.txt to the Recycle Bin.', 'thank you', 'no'],
  ['Good luck. Which topic worries you most?', 'integration', 'no'],
];
// Written after the examples were chosen, so none of them is in the question itself.
const FRESH = [
  ...[
    'fire up paint', 'pull up gmail', 'bring up my pictures', 'is notepad still running?', 'kill chrome', 'restart my pc',
    'shut down the computer', 'put the computer to sleep', 'how big is my downloads folder?', 'which apps are using the most memory?',
    'open a new tab with github', 'find the photos from yesterday', "what's on my clipboard?", 'turn on dark mode', 'connect to my bluetooth headphones',
    'check for windows updates', 'how long has my pc been on?', 'do I have python installed?', 'pause the music', 'maximise the window',
    "what's the name of my wifi network?", 'make a backup of my documents folder', 'open the file I saved yesterday',
  ].map((t) => ['[happy] Hey! Good to see you.', t, 'yes']),
  ...[
    'make me laugh', 'write me a haiku', 'open your heart to me', 'close your eyes and imagine a beach', 'play dead', 'run me through your day',
    'do you know any good apps for studying?', 'what files should I keep for taxes?', 'I turned up the volume and annoyed my neighbour',
    'move closer', 'find me a reason to get out of bed', 'turn that frown upside down', 'how much battery does a phone usually have?',
    'forget what I just said', 'can you open up about yourself?', 'I might delete instagram, what do you think?', 'show me you care',
    'search your memory, what is my sister called?',
  ].map((t) => ['[happy] Hey! Good to see you.', t, 'no']),
];
const cases = [...YES.map((t) => ['[happy] Hey! Good to see you. What are you up to?', t, 'yes']), ...NO.map((t) => ['[happy] Hey! Good to see you. What are you up to?', t, 'no']), ...CONTEXT];

async function answer(prompt, last, text) {
  const response = await fetch('http://127.0.0.1:8713/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messages: [...prompt, { role: 'user', content: ask(last.replace(/\[[a-z]+\]/g, '').trim(), text) }],
      grammar: 'root ::= "yes" | "no"', max_tokens: 3, temperature: 0, id_slot: 1, cache_prompt: true,
      chat_template_kwargs: { enable_thinking: false },
    }),
  });
  if (!response.ok) throw new Error(`${response.status} ${await response.text()}`);
  return (await response.json()).choices[0].message.content.trim();
}

const lines = [];
for (const [name, prompt] of Object.entries(VARIANTS)) {
  const started = Date.now();
  const wrong = [];
  const score = [];
  for (const [set, list] of [['old', cases], ['fresh', FRESH]]) {
    let right = 0;
    for (const [last, text, expected] of list) {
      const said = await answer(prompt, last, text);
      if (said === expected) right++;
      else wrong.push(`${expected === 'yes' ? 'MISSED' : 'EXTRA'} ${text}`);
    }
    score.push(`${set} ${right}/${list.length}`);
  }
  lines.push(`${name}: ${score.join(', ')}, ${((Date.now() - started) / (cases.length + FRESH.length) / 1000).toFixed(2)} s each`, ...wrong.map((w) => `    ${w}`));
  console.log(lines.slice(-wrong.length - 1).join('\n'));
  writeFileSync(`${results}/sort.txt`, lines.join('\n'));
}
