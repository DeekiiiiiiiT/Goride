/**
 * Imported first in main.tsx, before the database client is made: supabase-js keeps the fetch it
 * finds at creation, so the signal watcher must already be in place for its reads to count.
 */
import { startSignalMonitor } from './signal';

startSignalMonitor();
