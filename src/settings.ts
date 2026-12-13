import type { FolderColorStore } from './lib/folder-colors';

/** Extended Base's plugin-wide settings — entered via Obsidian's own Settings pane, not a per-Base view option. */
export interface ExtendedBaseSettings {
	/** Which palette (see `COLOR_SCHEMES` in `lib/colors.ts`) pill colors are drawn from. */
	colorScheme: string;
	/** Folder path → color, set from a folder group header's context menu. */
	folderColors: FolderColorStore;
	/** Vault path of a note to keep folder colors in instead; empty = `folderColors` above. */
	folderColorsFile: string;
}

export const DEFAULT_SETTINGS: ExtendedBaseSettings = {
	colorScheme: 'notion',
	folderColors: {},
	folderColorsFile: '',
};
