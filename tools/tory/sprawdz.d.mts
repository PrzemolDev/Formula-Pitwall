export interface TrackFiles {
  readonly folder: string;
  readonly file: string;
  readonly about: Record<string, any>;
  readonly data: Record<string, any>;
  readonly fixes: Record<string, Array<Record<string, any>>>;
  readonly sources: Record<string, Record<string, any>>;
  readonly report: Record<string, any> | null;
}
export function readTrack(root: string, id: string): Promise<TrackFiles>;
export function trackFolders(root: string): string[];
export function checkSources(track: TrackFiles): string[];
export function checkScene(track: TrackFiles): string[];
export function checkTrack(root: string, id: string): Promise<string[]>;
