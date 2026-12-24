// Which actions need your "Allow" first.
//   "full": everything runs; only wiping a drive or a whole folder, emptying the Recycle Bin,
//           turning off or restarting the PC and the like still ask.
//   "ask":  looking, opening and sound keys run; anything that changes something asks.
//   "off":  no access to the PC at all.
'use strict';

// Opening one of these runs code.
const RUNNABLE = /\.(exe|msi|msix|appx|bat|cmd|com|ps1|psm1|vbs|vbe|js|jse|wsf|wsh|hta|scr|reg|lnk|jar|py|pyw|url|msc|cpl)["']?\s*$/i;

/** A web link or a plain site name like youtube.com, as opposed to a file on the PC. */
const isWebAddress = (target) =>
  /^(https?:\/\/|mailto:|ms-settings:)/i.test(target) ||
  /^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)*\.(com|org|net|io|in|co|ai|dev|gov|edu)(\/[^\\\s]*)?$/i.test(target);

// PowerShell commands that only look.
const LOOKING = new Set(
  `get-childitem gci dir ls get-item gi get-itemproperty gp get-content gc cat type get-process gps ps
  get-service gsv get-date date get-location gl pwd get-computerinfo get-ciminstance gcim get-volume
  get-psdrive get-netipaddress get-netadapter get-startapps get-uptime get-hotfix get-timezone
  get-culture test-path resolve-path select-object select sort-object sort measure-object measure
  where-object where ? group-object group format-table ft format-list fl format-wide fw out-string
  write-output echo select-string sls findstr find more whoami hostname systeminfo tasklist`.split(/\s+/),
);

/** True only for commands that plainly cannot change anything. Anything unusual counts as a change. */
function isReadOnly(command) {
  const text = String(command).replace(/\$env:[A-Za-z_][A-Za-z0-9_]*/g, 'ENV');
  if (/[{}()$`&<>@%]/.test(text)) return false; // script blocks, variables, calls, redirects
  return text.split(/[;|\r\n]+/).every((part) => {
    const [name, ...rest] = part.trim().split(/\s+/);
    if (!name) return true;
    if (name.toLowerCase() === 'ipconfig') return rest.every((word) => /^\/all$/i.test(word));
    return LOOKING.has(name.toLowerCase());
  });
}

// Places that hold a lot: a drive, a user or system folder, a registry hive.
const VARIABLE = 'userprofile|onedrive|homedrive|systemdrive|systemroot|windir|programfiles|programdata|appdata|localappdata|public';
const HOME = String.raw`(?:\$home|\$env:(?:${VARIABLE})|%(?:${VARIABLE})%|~)`;
const END = String.raw`[\\/]?(\*+(\.\*+)?)?(?=$|["'\s;|,)}])`; // the folder itself or everything in it
const BIG_FOLDERS = [
  new RegExp(String.raw`(^|[\s"'=(])[a-z]:${END}`), // a drive: C:\ or D:\*
  new RegExp(String.raw`(^|[\s"'=(])${HOME}${END}`),
  new RegExp(String.raw`[a-z]:[\\/](users|windows|program files( \(x86\))?|programdata)([\\/][^\\/"'*]+)?${END}`),
  new RegExp(String.raw`[\\/](windows[\\/]system32|appdata([\\/](roaming|local))?)${END}`),
  new RegExp(String.raw`(^|[\\/\s"'=(])(desktop|documents|downloads|pictures|videos|music|onedrive)${END}`),
  new RegExp(String.raw`(^|[\s"'=(])(hk(lm|cu|cr|u|cc):|registry::hkey_[a-z_]+)([\\/][^\\/\s"'*]+)?${END}`),
];

/** A whole drive, user folder or system folder, as opposed to something inside one. */
function isBigFolder(path) {
  const text = String(path).toLowerCase().trim();
  return BIG_FOLDERS.some((pattern) => pattern.test(text));
}

// "Everything here", as the thing to delete: *  .  .\*  ..  \  $pwd. Commands start in the user folder.
const EVERYTHING = /^((\.{1,2}([\\/]\.{1,2})*[\\/]?)?(\*+(\.\*+)?)?|[\\/](\*+(\.\*+)?)?|\$pwd([\\/](\*+(\.\*+)?)?)?)$/;
const DELETE = /(^|[;|&({\s"'])(remove-item|ri|rm|rmdir|rd|del|erase)(?=\s|$)/;
const LISTING = /^[({]*(get-childitem|gci|dir|ls)\)?$/;
const deletesIn = (text) => DELETE.test(text) || /\brobocopy\b[^;|]*\/mir\b/.test(text) || /(\.|::)delete\(/.test(text);
const wordsOf = (text) =>
  text
    .split(/[\s,]+/)
    .map((word) => word.replace(/^-(literal)?path:/, '').replace(/^["']+|["']+$/g, ''))
    .filter(Boolean);

/** A delete whose target is everything in the current folder, directly or through a listing. */
function deletesEverythingHere(text) {
  return text.split(/[;\r\n]+/).some((statement) => {
    // These commands print text; a quoted example such as "rm *" is not a command to run.
    if (/^(echo|write-output|write-host|out-host|out-string)\b/i.test(statement.trim())) return false;
    if (/\(\s*(get-childitem|gci|dir|ls)(\s+-\w+)*\s*\)\.delete\(/.test(statement)) return true;
    const parts = statement.split('|');
    return parts.some((part, index) => {
      if (deletesIn(part) && (/\(\s*(pwd|gl|get-location)\s*\)/.test(part) || wordsOf(part).some((word) => EVERYTHING.test(word)))) return true;
      // Get-ChildItem | Remove-Item, with nothing that narrows what is listed.
      const words = wordsOf(part);
      if (!words.length || !LISTING.test(words[0]) || /\s-(filter|include|exclude)\b/.test(part)) return false;
      const named = words.slice(1).filter((word) => !word.startsWith('-') && !EVERYTHING.test(word));
      const later = parts.slice(index + 1);
      const deleteAt = later.findIndex(deletesIn);
      if (deleteAt < 0) return false;
      const between = later.slice(0, deleteAt);
      // A filter or a row-limiting selection means this is not a wipe of everything listed.
      const narrowed = between.some((stage) =>
        /\b(where|where-object)\b/i.test(stage) ||
        (/\b(select|select-object)\b/i.test(stage) && /\b(first|last|skip|unique|index)\b/i.test(stage)),
      );
      return !named.length && !narrowed;
    });
  });
}

/** Commands that could destroy a lot at once. */
function isCatastrophic(command) {
  const text = String(command).toLowerCase();
  if (/\b(format-volume|clear-disk|remove-partition|initialize-disk|reset-physicaldisk|diskpart|bcdedit|clear-recyclebin)\b/.test(text)) return true;
  if (/(^|[;|&\s])format(\.com)?(\s+\/\S+)*\s+[a-z]:/.test(text)) return true;
  if (/\bcipher\b[^;|]*\/w/.test(text) || /\b(vssadmin|wbadmin)\b[^;|]*\bdelete\b/.test(text)) return true;
  if (/\breg(\.exe)?\s+delete\s+["']?(hklm|hkcu|hkcr|hku|hkcc|hkey_[a-z_]+)(\\[^\\\s"']+)?\\?["']?(\s|$)/.test(text)) return true;
  if (!deletesIn(text)) return false;
  if (/\bgetfolderpath\(/.test(text)) return true; // the folder is only known once it runs
  return deletesEverythingHere(text) || isBigFolder(text.replace(/\s-(recurse|force|confirm:\$false|erroraction\s+\w+)\b/g, ''));
}

/** Commands that turn off or restart the PC, or sign out: unsaved work can be lost. */
function isShutdown(command) {
  const text = String(command).toLowerCase();
  return (
    /(^|[;|&({\s])(stop-computer|restart-computer|logoff(\.exe)?)(?=$|[\s;|)}])/.test(text) ||
    /(^|[;|&({\s])shutdown(\.exe)?(\s+[^;|&]*)?\s[\/-](s|sg|r|g|p|l|h)(?=$|[\s;|)}])/.test(text) ||
    /\bwin32shutdown\b/.test(text)
  );
}

const HARD_TO_UNDO = /\b(shut ?down|restart|format|erase|reset|uninstall|delete (all|permanently)|empty (the )?recycle bin)\b/i;
const DISCARDS = /\b(don['’]?t save|do not save|discard|without saving)\b/i;
const SOUND_KEYS = /^\s*((volume[ _-]?(up|down|mute)|mute|play([ _/-]?pause)?|pause|(next|previous)([ _-]?track)?)\b\s*(,|;|then)?\s*)+$/i;

/** What asks in every mode: destroying a lot at once, or stopping the PC. */
function warning(name, args) {
  if (name === 'run_powershell') {
    if (isCatastrophic(args.command)) return 'This could wipe a drive or a whole folder.';
    if (isShutdown(args.command)) return 'This turns off, restarts or signs out your PC.';
  }
  // Typed into a command window, such text runs.
  if (name === 'type_text') {
    if (isCatastrophic(args.text)) return 'If this is typed into a command window, it could wipe a drive or a whole folder.';
    if (isShutdown(args.text)) return 'If this is typed into a command window, it turns off or restarts your PC.';
  }
  // A button can also be named in press_keys, which then clicks it.
  const button = name === 'click' ? String(args.name) : name === 'press_keys' ? String(args.keys) : '';
  if (DISCARDS.test(button)) return 'This throws away unsaved work.';
  if (HARD_TO_UNDO.test(button)) return 'This could be hard to undo.';
  if (name === 'delete_file' && isBigFolder(args.path)) return 'This is a whole folder.';
  if (name === 'move_file' && isBigFolder(args.from)) return 'This is a whole folder.';
  return null;
}

/** Why this action should wait for "Allow", or null when it may run at once. */
function approvalNeeded(mode, name, args = {}) {
  const reason = warning(name, args);
  if (reason || mode === 'full') return reason;
  switch (name) {
    case 'system_info':
    case 'list_folder':
    case 'find_files':
    case 'read_file':
    case 'read_screen':
      return null;
    case 'press_keys':
      return SOUND_KEYS.test(String(args.keys ?? '')) ? null : 'This presses keys in your programs.';
    case 'type_text':
      return 'This types into your programs.';
    case 'click':
      return 'This clicks in your programs.';
    case 'open': {
      const target = String(args.target ?? '').trim();
      return !isWebAddress(target) && RUNNABLE.test(target) ? 'Opening this runs a program or script.' : null;
    }
    case 'run_powershell':
      return isReadOnly(args.command) ? null : 'This command can change things on your PC.';
    case 'close_app':
      return 'This closes a program.';
    default:
      return 'This changes files on your PC.';
  }
}

module.exports = { isWebAddress, isReadOnly, isCatastrophic, isShutdown, isBigFolder, approvalNeeded };
