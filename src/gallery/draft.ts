import { emptyProject, type Project } from '../editor/timeline';

/**
 * The edit in progress. Kept outside React so leaving the editor and coming back does not lose it.
 * Source keys are `g:<gallery id>` or `r:<recording segment id>`.
 */
let project: Project = emptyProject();
let incoming: string[] = [];

export const getDraft = () => project;
export const setDraft = (next: Project) => {
  project = next;
};
/** Starts a new edit of these sources. */
export function startEdit(keys: string[]): void {
  project = emptyProject();
  incoming = keys;
}
export function takeIncoming(): string[] {
  const keys = incoming;
  incoming = [];
  return keys;
}
