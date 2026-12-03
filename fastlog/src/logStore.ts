import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { Dirent } from 'node:fs';

export interface LogEntry {
  id: string;
  summary: string;
  filePath: string;
  fileName: string;
}

const RESERVED = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i;
const MAX_SERIAL = 1000;
const MAX_SUMMARY_BYTES = 255 - `yyyyMMdd-HHmmss-${MAX_SERIAL}-.log`.length;
const fileNameOrder = new Intl.Collator('en', { numeric: true });
const indexExclusions = new Set(['.git', 'node_modules', '.vscode-test']);

export function pad(value: number): string {
  return String(value).padStart(2, '0');
}

export function createLogId(date = new Date()): string {
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate())
  ].join('') + '-' + [pad(date.getHours()), pad(date.getMinutes()), pad(date.getSeconds())].join('');
}

export function formatLogId(id: string): string {
  if (!id) {
    return '';
  }

  return id.slice(0, 4) + '-' + id.slice(4, 6) + '-' + id.slice(6, 8) + ' '
    + id.slice(9, 11) + ':' + id.slice(11, 13) + ':' + id.slice(13, 15);
}

export function sanitizeSummary(rawSummary: string): string {
  const summary = rawSummary
    .normalize('NFKC')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[-. ]+$/g, '');
  const candidate = RESERVED.test(summary) ? `日志-${summary}` : summary;
  let compact = '';
  let bytes = 0;
  for (const character of candidate) {
    bytes += Buffer.byteLength(character);
    if (bytes > MAX_SUMMARY_BYTES || compact.length + character.length > 80) {
      break;
    }
    compact += character;
  }
  return compact.replace(/[-. ]+$/g, '') || '未命名日志';
}

export function summaryFromContent(content: string): string {
  const start = content.search(/\S/u);
  const prefix = start < 0 ? '' : content.slice(start, start + 512);
  return sanitizeSummary(prefix.split(/[\r\n\u2028\u2029]/u, 1)[0]);
}

export function parseLogFileName(fileName: string): Pick<LogEntry, 'id' | 'summary'> | undefined {
  if (!/^[0-9]{8}-[0-9]{6}(-[0-9]+)?-.+\.log$/.test(fileName)) {
    return undefined;
  }

  const id = fileName.slice(0, 15);
  const afterId = fileName.slice(16);
  const serialMatch = /^([0-9]+)-(.+)$/.exec(afterId);
  const summary = serialMatch ? serialMatch[2] : afterId;

  if (!validTimestamp(id)) {
    return undefined;
  }

  return { id, summary: summary.slice(0, -4) };
}

function validTimestamp(id: string): boolean {
  const year = Number(id.slice(0, 4));
  const month = Number(id.slice(4, 6));
  const day = Number(id.slice(6, 8));
  const hour = Number(id.slice(9, 11));
  const minute = Number(id.slice(11, 13));
  const second = Number(id.slice(13, 15));
  const date = new Date(year, month - 1, day, hour, minute, second);

  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
    && date.getHours() === hour && date.getMinutes() === minute && date.getSeconds() === second;
}

function fileNameFor(id: string, summary: string, serial: number): string {
  const explicitSerial = serial > 1 || /^\d+-/.test(summary);
  return `${id}${explicitSerial ? `-${serial}` : ''}-${summary}.log`;
}

export function toPortablePath(filePath: string): string {
  return filePath.split(path.sep).join('/');
}

export function referenceFor(filePath: string, workspaceFolder?: string): string {
  return '日志：' + relativeToWorkspace(filePath, workspaceFolder);
}

export function parseLogReference(value: string): string | undefined {
  const text = value.trim();
  const match = /^日志[：:]\s*(.+)$/i.exec(text);
  return match ? match[1].trim() : undefined;
}

export function resolveLogDirectory(
  workspaceFolder: string | undefined,
  configuredDirectory = 'logs'
): string | undefined {
  const configured = configuredDirectory.trim();

  if (path.isAbsolute(configured)) {
    return path.normalize(configured);
  }

  if (!workspaceFolder) {
    return undefined;
  }

  return path.resolve(workspaceFolder, configured || 'logs');
}

interface ReservedLog {
  entry: LogEntry;
  handle: fs.FileHandle;
}

const reservations = new Map<string, Promise<ReservedLog>>();

async function reserveLog(directory: string, id: string, summary: string): Promise<ReservedLog> {
  await fs.mkdir(directory, { recursive: true });
  const prefix = id + '-';
  const occupied = new Set<number>();
  for (const name of await fs.readdir(directory)) {
    if (name.startsWith(prefix) && name.endsWith('.log')) {
      const sequence = /^(\d+)-/.exec(name.slice(prefix.length));
      occupied.add(sequence ? Number(sequence[1]) : 1);
    }
  }

  for (let serial = 1; serial <= MAX_SERIAL; serial++) {
    if (occupied.has(serial)) {
      continue;
    }
    const fileName = fileNameFor(id, summary, serial);
    const filePath = path.join(directory, fileName);
    try {
      const handle = await fs.open(filePath, 'wx', 0o666);
      return { handle, entry: { id, summary, filePath, fileName } };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
        throw error;
      }
    }
  }
  throw new Error(`这一秒的日志序号已用完，请稍后重试：${directory}`);
}

export async function saveLog(
  logDirectory: string,
  summary: string,
  content: string,
  now = new Date()
): Promise<LogEntry> {
  const id = createLogId(now);
  const directory = path.resolve(logDirectory);
  const key = `${process.platform === 'win32' ? directory.toLowerCase() : directory}\0${id}`;
  const name = summary.trim() ? sanitizeSummary(summary) : summaryFromContent(content);
  const previous = reservations.get(key) ?? Promise.resolve();
  const reserve = () => reserveLog(directory, id, name);
  const reservation = previous.then(reserve, reserve);
  reservations.set(key, reservation);
  const { entry, handle } = await reservation.finally(() => {
    if (reservations.get(key) === reservation) {
      reservations.delete(key);
    }
  });
  try {
    try {
      await handle.writeFile(content, 'utf8');
    } finally {
      await handle.close();
    }
  } catch (error) {
    await fs.rm(entry.filePath, { force: true });
    throw error;
  }
  return entry;
}

export async function listLogs(logDirectory: string, signal?: AbortSignal): Promise<LogEntry[]> {
  signal?.throwIfAborted();
  let rootEntries;
  try {
    rootEntries = await fs.readdir(logDirectory, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return [];
    }
    throw error;
  }

  const logs: LogEntry[] = [];
  const pending: Array<{ directory: string; entries: Dirent[] }> = [
    { directory: logDirectory, entries: rootEntries }
  ];

  while (pending.length > 0) {
    signal?.throwIfAborted();
    const current = pending.pop()!;
    for (const entry of current.entries) {
      const filePath = path.join(current.directory, entry.name);
      if (entry.isDirectory()) {
        signal?.throwIfAborted();
        if (indexExclusions.has(entry.name)) {
          continue;
        }
        try {
          const childEntries = await fs.readdir(filePath, { withFileTypes: true });
          pending.push({ directory: filePath, entries: childEntries });
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT' && (error as NodeJS.ErrnoException).code !== 'EACCES') {
            throw error;
          }
        }
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.log')) {
        const parsed = parseLogFileName(entry.name);
        logs.push({ id: parsed?.id ?? '', summary: parsed?.summary ?? entry.name, filePath, fileName: entry.name });
      }
    }
  }

  signal?.throwIfAborted();
  return logs.sort((left, right) => {
    const leftTimestamped = left.id ? 0 : 1;
    const rightTimestamped = right.id ? 0 : 1;
    if (leftTimestamped !== rightTimestamped) {
      return leftTimestamped - rightTimestamped;
    }
    return fileNameOrder.compare(right.fileName, left.fileName);
  });
}

export function findLog(logs: LogEntry[], query: string): LogEntry[] {
  const text = query.trim();
  if (!text) {
    return [];
  }

  const normalized = text.replace(/\.log$/i, '');
  const withoutReference = parseLogReference(text);
  if (withoutReference) {
    return logs.filter(log => toPortablePath(log.filePath).endsWith(toPortablePath(withoutReference))
      || toPortablePath(log.filePath).endsWith('/' + toPortablePath(withoutReference)));
  }

  const exact = logs.filter(log => log.id === normalized || log.fileName === text || log.fileName === normalized);
  if (exact.length > 0) {
    return exact;
  }

  const idPrefix = /^(\d{8}-\d{6})(?:-(\d+))?$/.exec(normalized);
  if (idPrefix) {
    return logs.filter(log => log.id === idPrefix[1] && (!idPrefix[2] || log.fileName.startsWith(`${log.id}-${idPrefix[2]}-`)));
  }

  return logs.filter(log => log.fileName.toLowerCase().includes(text.toLowerCase()));
}

export function relativeToWorkspace(filePath: string, workspaceFolder?: string): string {
  if (!workspaceFolder) {
    return toPortablePath(path.resolve(filePath));
  }

  const relative = path.relative(path.resolve(workspaceFolder), path.resolve(filePath));
  if (relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative)) {
    return toPortablePath(relative) || '.';
  }

  return toPortablePath(path.resolve(filePath));
}

