/**
 * Extended Base plugin entry point. Registers the table, list, and board
 * Bases views; all rendering and editing lives in `./view`, and reusable,
 * Obsidian-agnostic helpers live in `./lib`.
 */
import { Notice, Plugin, getFrontMatterInfo, normalizePath, parseYaml } from 'obsidian';
import { NOTION_TABLE_VIEW, NOTION_LIST_VIEW, NOTION_BOARD_VIEW, NOTION_FEED_VIEW } from './constants';
import { setColorScheme } from './lib/colors';
import { FolderColorStore, currentFolderColors, initFolderColors, parseFolderColors } from './lib/folder-colors';
import { DEFAULT_SETTINGS, ExtendedBaseSettings } from './settings';
import { ExtendedBaseSettingTab } from './settings-tab';
import { buildViewOptions, buildListViewOptions, buildBoardViewOptions, buildFeedViewOptions } from './view-options';
import { NotionTableView } from './view/notion-table-view';
import { NotionListView } from './view/notion-list-view';
import { NotionBoardView } from './view/notion-board-view';
import { NotionFeedView } from './view/notion-feed-view';

export default class NotionBasesPlugin extends Plugin {
	settings: ExtendedBaseSettings = DEFAULT_SETTINGS;

	async onload() {
		await this.loadSettings();
		setColorScheme(this.settings.colorScheme);
		this.useDataJsonFolderColors();
		this.app.workspace.onLayoutReady(() => void this.loadFolderColors());
		// Picks up edits from Obsidian Sync (or by hand). ponytail: open
		// views show them on their next render, not instantly — same as a
		// color scheme change; add a view registry if that ever matters.
		this.registerEvent(this.app.metadataCache.on('changed', (file, _data, cache) => {
			if (file.path !== this.folderColorsPath()) return;
			const colors = parseFolderColors(cache.frontmatter?.folderColors);
			if (colors) initFolderColors(colors, (s) => this.writeFolderColorsFile(s));
		}));
		this.addSettingTab(new ExtendedBaseSettingTab(this.app, this));

		if (typeof this.registerBasesView !== 'function') {
			new Notice('Extended Base: requires Obsidian 1.10.0+ (registerBasesView API missing).', 8000);
			return;
		}
		const okTable = this.registerBasesView(NOTION_TABLE_VIEW, {
			name: 'Notion Table',
			icon: 'table-2',
			factory: (controller, containerEl) =>
				new NotionTableView(controller, containerEl),
			options: buildViewOptions,
		});

		const okList = this.registerBasesView(NOTION_LIST_VIEW, {
			name: 'Notion List',
			icon: 'list',
			factory: (controller, containerEl) =>
				new NotionListView(controller, containerEl),
			options: buildListViewOptions,
		});

		const okBoard = this.registerBasesView(NOTION_BOARD_VIEW, {
			name: 'Notion Board',
			icon: 'columns',
			factory: (controller, containerEl) =>
				new NotionBoardView(controller, containerEl),
			options: buildBoardViewOptions,
		});

		const okFeed = this.registerBasesView(NOTION_FEED_VIEW, {
			name: 'Notion Feed',
			icon: 'newspaper',
			factory: (controller, containerEl) =>
				new NotionFeedView(controller, containerEl),
			options: buildFeedViewOptions,
		});

		if (!okTable || !okList || !okBoard || !okFeed) {
			new Notice(
				`Extended Base: view registration failed (table=${okTable}, list=${okList}, board=${okBoard}, feed=${okFeed}). Is the Bases core plugin enabled?`,
				8000,
			);
		}
	}

	async loadSettings(): Promise<void> {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, { folderColors: {} }, await this.loadData());
	}

	/** The folder colors note's path, or '' when colors live in data.json. */
	private folderColorsPath(): string {
		const p = this.settings.folderColorsFile.trim();
		if (!p) return '';
		return normalizePath(p.endsWith('.md') ? p : `${p}.md`);
	}

	private useDataJsonFolderColors(): void {
		initFolderColors(this.settings.folderColors, (s) => {
			this.settings.folderColors = s;
			return this.saveData(this.settings);
		});
	}

	/**
	 * Point folder colors at their configured source. A note that already
	 * holds colors wins (it's the synced copy); only a missing note, or one
	 * without colors, is seeded from `seed`. Read from disk, not the
	 * metadata cache, which may not have indexed the note yet — seeding on
	 * a cache miss would overwrite synced colors.
	 */
	private async loadFolderColors(seed: FolderColorStore = this.settings.folderColors): Promise<void> {
		const path = this.folderColorsPath();
		if (!path) return this.useDataJsonFolderColors();
		const file = this.app.vault.getFileByPath(path);
		const fm: unknown = file ? parseYaml(getFrontMatterInfo(await this.app.vault.read(file)).frontmatter) : null;
		const fromFile = parseFolderColors((fm as { folderColors?: unknown } | null)?.folderColors);
		const colors = fromFile ?? { ...seed };
		initFolderColors(colors, (s) => this.writeFolderColorsFile(s));
		if (!fromFile) await this.writeFolderColorsFile(colors);
	}

	/** Save colors to the note's `folderColors` property, creating the note (and its folder) if needed. */
	private async writeFolderColorsFile(s: FolderColorStore): Promise<void> {
		const path = this.folderColorsPath();
		let file = this.app.vault.getFileByPath(path);
		if (!file) {
			const dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
			if (dir && !this.app.vault.getFolderByPath(dir)) await this.app.vault.createFolder(dir);
			file = await this.app.vault.create(path, 'Folder colors for Extended Base tables, set with the palette button on folder group headers.\n');
		}
		await this.app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
			fm.folderColors = s;
		});
	}

	/**
	 * Change where folder colors are kept. The colors in use carry over:
	 * into a new note (unless it already has its own), or back into
	 * data.json when the path is cleared.
	 */
	async setFolderColorsFile(value: string): Promise<void> {
		const current = { ...currentFolderColors() };
		this.settings.folderColorsFile = value.trim();
		if (!this.settings.folderColorsFile) this.settings.folderColors = current;
		await this.saveData(this.settings);
		await this.loadFolderColors(current);
		new Notice('Extended Base: switch to another tab and back (or reopen the base) to see the folder colors.');
	}

	/**
	 * Switch the active color scheme and persist it. There's no documented
	 * way to force an already-open base to re-render from here, so this
	 * takes effect the next time one does on its own (switching tabs,
	 * editing a note, reopening it).
	 */
	async setColorScheme(id: string): Promise<void> {
		this.settings.colorScheme = id;
		await this.saveData(this.settings);
		setColorScheme(id);
		new Notice('Extended Base: switch to another tab and back (or reopen the base) to see the new colors.');
	}
}
