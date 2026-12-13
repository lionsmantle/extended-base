/** The plugin's Obsidian Settings pane: pill color scheme and where folder colors are kept. */
import { App, PluginSettingTab, Setting } from 'obsidian';
import { COLOR_SCHEMES } from './lib/colors';
import type NotionBasesPlugin from './main';

export class ExtendedBaseSettingTab extends PluginSettingTab {
	constructor(app: App, private readonly plugin: NotionBasesPlugin) {
		super(app, plugin);
	}

	display(): void {
		this.containerEl.empty();

		new Setting(this.containerEl)
			.setName('Color scheme')
			.setDesc('The palette pill colors (and the color picker) are drawn from, across every base using Extended Base views.')
			.addDropdown((dropdown) => {
				for (const [id, scheme] of Object.entries(COLOR_SCHEMES)) {
					dropdown.addOption(id, scheme.label);
				}
				dropdown.setValue(this.plugin.settings.colorScheme);
				dropdown.onChange((value) => void this.plugin.setColorScheme(value));
			});

		new Setting(this.containerEl)
			.setName('Folder colors note')
			.setDesc('Leave empty to keep folder colors in this plugin\'s own settings (this device only). Enter a note path to keep them in that note instead, so Obsidian Sync shares them across devices; set the same path on each device. Created if missing.')
			.addText((text) => {
				text.setPlaceholder('Extended Base/Folder colors').setValue(this.plugin.settings.folderColorsFile);
				// 'change' fires on Enter or leaving the field, not per keystroke,
				// so half-typed paths don't create notes.
				text.inputEl.addEventListener('change', () => void this.plugin.setFolderColorsFile(text.getValue()));
			});
	}
}
