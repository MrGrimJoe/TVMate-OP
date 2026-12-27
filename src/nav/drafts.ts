import { useSyncExternalStore } from 'react';
import type { CameraConnectionType, SourceType } from '../types/media';

/**
 * Small hand-offs between screens: a link to fill into Add link (from the Android share sheet, a QR scan or
 * a button elsewhere), and a camera to pre-fill in Camera setup. Kept outside React state so any screen can
 * set one before navigating.
 */
export interface CameraDraft {
  /** Set when editing a camera that already exists. */
  id?: string;
  address: string;
  name?: string;
  connectionType?: CameraConnectionType;
  gatewayUrl?: string;
  brand?: string;
  presetId?: string;
}

interface Drafts {
  link: string;
  camera: CameraDraft | null;
  source: SourceType | null;
}

let state: Drafts = { link: '', camera: null, source: null };
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function setLinkDraft(link: string): void {
  state = { ...state, link };
  emit();
}
export function setCameraDraft(camera: CameraDraft | null): void {
  state = { ...state, camera };
  emit();
}
export function setSourceDraft(source: SourceType): void {
  state = { ...state, source };
  emit();
}
export function takeSourceDraft(): SourceType | null {
  const source = state.source;
  if (source) {
    state = { ...state, source: null };
    emit();
  }
  return source;
}
/** Reads and clears the link draft so it is used once. */
export function takeLinkDraft(): string {
  const link = state.link;
  if (link) {
    state = { ...state, link: '' };
    emit();
  }
  return link;
}
export function takeCameraDraft(): CameraDraft | null {
  const cam = state.camera;
  if (cam) {
    state = { ...state, camera: null };
    emit();
  }
  return cam;
}

export function useDrafts(): Drafts {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => state
  );
}

/** Pulls the first web address out of shared text such as "Look at this https://… (via app)". */
export function firstUrlIn(text: string): string {
  const m = /(?:https?|rtsp|rtsps|rtmp|rtmps|srt|rtp|udp):\/\/[^\s<>"']+/i.exec(text);
  return m ? m[0].replace(/[).,;]+$/, '') : text.trim();
}
