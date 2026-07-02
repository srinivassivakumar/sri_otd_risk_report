import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const STATE_DIR = join(import.meta.dirname);
const WATERMARK_PATH = join(STATE_DIR, 'watermark.json');

interface Watermark {
  lastRun: string | null;
  lastStatus: string | null;
}

export function readWatermark(): Watermark {
  if (!existsSync(WATERMARK_PATH)) {
    return { lastRun: null, lastStatus: null };
  }
  const raw = readFileSync(WATERMARK_PATH, 'utf-8');
  return JSON.parse(raw) as Watermark;
}

export function commitWatermark(status: string): void {
  const watermark: Watermark = {
    lastRun: new Date().toISOString(),
    lastStatus: status,
  };
  writeFileSync(WATERMARK_PATH, JSON.stringify(watermark, null, 2) + '\n');
}
