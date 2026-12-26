import { useSyncExternalStore } from 'react';

/** Stores channel ids, never stream addresses, because those can carry credentials. */
export interface Schedule { id: string; channelId: string; title: string; start: number; end: number }

const KEY = 'tvmate.schedules';
const listeners = new Set<() => void>();
const read = (): Schedule[] => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]');
  } catch {
    return [];
  }
};
let current = typeof localStorage === 'undefined' ? [] : read();

function write(next: Schedule[]): void {
  current = next.filter((s) => s.end > Date.now());
  localStorage.setItem(KEY, JSON.stringify(current));
  listeners.forEach((l) => l());
}

export const addSchedule = (s: Omit<Schedule, 'id'>) => write([...current, { ...s, id: `${s.channelId}:${s.start}` }]);
export const removeSchedule = (id: string) => write(current.filter((s) => s.id !== id));
export const getSchedules = () => current;
export const useSchedules = () =>
  useSyncExternalStore((l) => (listeners.add(l), () => void listeners.delete(l)), getSchedules);
