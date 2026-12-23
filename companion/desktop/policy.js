// Which actions need your "Allow" first.
//   "full": everything runs; only wiping a drive or a whole folder still asks.
//   "ask":  looking and opening run; anything that changes something asks.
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

const HOME = String.raw`(?:\$home|\$env:userprofile|\$env:onedrive|%userprofile%|~)`;
const END = String.raw`[\\/]?(\*+(\.\*+)?)?(?=$|["'\s;|,)])`; // the folder itself or everything in it
const BIG_FOLDERS = [
  new RegExp(String.raw`(^|[\s"'=(])[a-z]:${END}`), // a drive: C:\ or D:\*
  new RegExp(String.raw`(^|[\s"'=(])${HOME}${END}`),
  new RegExp(String.raw`[a-z]:[\\/](users|windows|program files( \(x86\))?|programdata)([\\/][^\\/"'*]+)?${END}`),
  new RegExp(String.raw`[\\/](windows[\\/]system32|appdata([\\/](roaming|local))?)${END}`),
  new RegExp(String.raw`(^|[\\/\s"'=(])(desktop|documents|downloads|pictures|videos|music|onedrive)${END}`),
];

/** A whole drive, user folder or system folder, as opposed to something inside one. */
function isBigFolder(path) {
  const text = String(path).toLowerCase().trim();
  return BIG_FOLDERS.some((pattern) => pattern.test(text));
}

/** Commands that could destroy a lot at once. */
function isCatastrophic(command) {
  const text = String(command).toLowerCase();
  if (/\b(format-volume|clear-disk|remove-partition|initialize-disk|reset-physicaldisk|diskpart|bcdedit|clear-recyclebin)\b/.test(text)) return true;
  if (/(^|[;|&\s])format(\.com)?\s+[a-z]:/.test(text)) return true;
  if (/\bcipher\b[^;|]*\/w/.test(text) || /\bvssadmin\b[^;|]*\bdelete\b/.test(text)) return true;
  const deletes = /(^|[;|&({\s])(remove-item|ri|rm|rmdir|rd|del|erase)(?=\s|$)/.test(text) || /\brobocopy\b[^;|]*\/mir\b/.test(text) || /(\.|::)delete\(/.test(text);
  if (deletes && /\bgetfolderpath\(/.test(text)) return true; // the folder is only known once it runs
  return deletes && isBigFolder(text.replace(/\s-(recurse|force|confirm:\$false|erroraction\s+\w+)\b/g, ''));
}

/** Why this action should wait for "Allow", or null when it may run at once. */
function approvalNeeded(mode, name, args = {}) {
  if (mode === 'full') {
    if (name === 'run_powershell' && isCatastrophic(args.command)) return 'This could wipe a drive or a whole folder.';
    if (name === 'delete_file' && isBigFolder(args.path)) return 'This is a whole folder.';
    if (name === 'move_file' && isBigFolder(args.from)) return 'This is a whole folder.';
    return null;
  }
  switch (name) {
    case 'system_info':
    case 'list_folder':
    case 'find_files':
    case 'read_file':
      return null;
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

module.exports = { isWebAddress, isReadOnly, isCatastrophic, isBigFolder, approvalNeeded };
