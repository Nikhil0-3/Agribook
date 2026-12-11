import fs from 'fs';
import path from 'path';
import pino from 'pino';
import { env } from './env.js';

export const LOG_RETENTION_DAYS = 30;
const LOG_DIR = path.resolve(process.env.LOG_DIR?.trim() || path.join(process.cwd(), 'logs'));

function getUtcDateStamp(d = new Date()): string {
  return d.toISOString().slice(0, 10);
}

function getLogFilePath(dateStamp = getUtcDateStamp()): string {
  return path.join(LOG_DIR, `app-${dateStamp}.log`);
}

class DailyRotatingLogStream {
  private currentStamp = '';
  private stream: fs.WriteStream | null = null;

  write(chunk: string): void {
    try {
      const todayStamp = getUtcDateStamp();
      if (!this.stream || this.currentStamp !== todayStamp) {
        this.stream?.end();
        fs.mkdirSync(LOG_DIR, { recursive: true });
        this.currentStamp = todayStamp;
        this.stream = fs.createWriteStream(getLogFilePath(todayStamp), {
          flags: 'a',
          encoding: 'utf8'
        });
      }
      this.stream.write(chunk);
    } catch {
      // Never crash request pipeline if disk log write fails
    }
  }
}

const rotatingStream = new DailyRotatingLogStream();

const streams: pino.StreamEntry[] = [{ stream: process.stdout }];
if (env.NODE_ENV !== 'test') {
  streams.push({
    level: env.NODE_ENV === 'production' ? 'info' : 'debug',
    stream: rotatingStream
  });
}

export const logger = pino(
  {
    level: env.NODE_ENV === 'production' ? 'info' : 'debug',
    redact: ['req.headers.authorization', 'password', 'password_hash', 'pin', 'pin_hash']
  },
  pino.multistream(streams)
);

export function pruneExpiredAppLogs(
  retentionDays = LOG_RETENTION_DAYS,
  logDir = LOG_DIR,
  now = new Date()
): { deleted_files: string[]; kept_files: number } {
  if (!fs.existsSync(logDir)) {
    return { deleted_files: [], kept_files: 0 };
  }
  const cutoffMs = now.getTime() - retentionDays * 24 * 60 * 60 * 1000;
  const entries = fs.readdirSync(logDir, { withFileTypes: true });
  const deletedFiles: string[] = [];
  let keptFiles = 0;

  for (const entry of entries) {
    if (!entry.isFile() || !/^app-\d{4}-\d{2}-\d{2}\.log$/.test(entry.name)) {
      continue;
    }
    const datePart = entry.name.slice(4, 14);
    const fileDate = new Date(`${datePart}T00:00:00.000Z`);
    if (!Number.isNaN(fileDate.getTime()) && fileDate.getTime() < cutoffMs) {
      fs.unlinkSync(path.join(logDir, entry.name));
      deletedFiles.push(entry.name);
    } else {
      keptFiles += 1;
    }
  }

  return { deleted_files: deletedFiles, kept_files: keptFiles };
}

export function getLogRetentionStatus(logDir = LOG_DIR): {
  log_dir: string;
  retention_days: number;
  active_file: string;
  file_count: number;
  total_bytes: number;
  oldest_file: string | null;
  newest_file: string | null;
} {
  const activeFile = `app-${getUtcDateStamp()}.log`;
  if (!fs.existsSync(logDir)) {
    return {
      log_dir: logDir,
      retention_days: LOG_RETENTION_DAYS,
      active_file: activeFile,
      file_count: 0,
      total_bytes: 0,
      oldest_file: null,
      newest_file: null
    };
  }

  const logFiles = fs
    .readdirSync(logDir)
    .filter((f) => /^app-\d{4}-\d{2}-\d{2}\.log$/.test(f))
    .sort();

  let totalBytes = 0;
  for (const file of logFiles) {
    try {
      totalBytes += fs.statSync(path.join(logDir, file)).size;
    } catch {
      // ignore stat race
    }
  }

  return {
    log_dir: logDir,
    retention_days: LOG_RETENTION_DAYS,
    active_file: activeFile,
    file_count: logFiles.length,
    total_bytes: totalBytes,
    oldest_file: logFiles[0] ?? null,
    newest_file: logFiles[logFiles.length - 1] ?? null
  };
}

export function readRecentAppLogErrors(
  limit = 15,
  logDir = LOG_DIR
): Array<{ time: string; level: string; msg: string; context: string }> {
  const safeLimit = Math.min(50, Math.max(1, limit));
  const activePath = path.join(logDir, `app-${getUtcDateStamp()}.log`);
  if (!fs.existsSync(activePath)) return [];

  try {
    const raw = fs.readFileSync(activePath, 'utf8');
    const lines = raw.trim().split('\n');
    const collected: Array<{ time: string; level: string; msg: string; context: string }> = [];

    for (let i = lines.length - 1; i >= 0 && collected.length < safeLimit; i -= 1) {
      const line = lines[i]?.trim();
      if (!line) continue;
      try {
        const parsed = JSON.parse(line) as Record<string, unknown>;
        const lvl = Number(parsed.level ?? 30);
        if (lvl >= 40) {
          collected.push({
            time: parsed.time ? new Date(Number(parsed.time)).toISOString() : new Date().toISOString(),
            level: lvl >= 50 ? 'error' : 'warn',
            msg: typeof parsed.msg === 'string' ? parsed.msg : 'Application error',
            context: typeof parsed.err === 'string' ? parsed.err : ''
          });
        }
      } catch {
        // skip non-JSON line
      }
    }

    return collected;
  } catch {
    return [];
  }
}

let logRetentionInterval: NodeJS.Timeout | null = null;

export function startLogRetentionJob(): void {
  if (env.NODE_ENV === 'test' || logRetentionInterval) return;
  try {
    const res = pruneExpiredAppLogs();
    if (res.deleted_files.length > 0) {
      logger.info({ deleted_files: res.deleted_files }, 'Pruned expired application log files (>30 days)');
    }
  } catch {
    // ignore startup prune errors
  }

  logRetentionInterval = setInterval(() => {
    try {
      pruneExpiredAppLogs();
    } catch {
      // ignore interval prune errors
    }
  }, 12 * 60 * 60 * 1000);
  logRetentionInterval.unref?.();
}

export function stopLogRotationJob(): void {
  if (logRetentionInterval) {
    clearInterval(logRetentionInterval);
    logRetentionInterval = null;
  }
}
