<img src="src/renderer/icon.svg" width="96" alt="">

# DayZ Loot Editor

A Windows app for editing the loot table of a DayZ server. Search for an item, change it, save. No more Ctrl+F through thousands of lines of XML.

![The editor in light mode, showing a loot table with one item open for editing](media/screenshots/light.png)

![The editor in dark mode, with several items being edited together](media/screenshots/dark.png)

## Download

Get the installer from the [latest release](https://github.com/PackJC/DayZLootEditor/releases/latest).

Windows may say it "protected your PC", because the installer isn't signed. Choose **More info**, then **Run anyway**.

If you have version 1.0.0, download the new installer yourself. It replaces the old version.

## What it does

- **Finds things fast.** Search by name, or filter by category, usage, value, tag or unsaved changes. Click a column heading to sort.
- **Edits one item or a thousand.** Select several items and change them together. You can also multiply, add or subtract, for example to raise the nominal and min of every military weapon by half.
- **Speaks 12 languages.** English, Spanish, French, German, Italian, Portuguese, Russian, Chinese, Japanese, Korean, Hindi and Arabic. It starts in the language of your Windows, and you can change it under **Settings**, along with light or dark mode and the columns shown.
- **Works for everyone.** It can be used with only the keyboard, a screen reader, large text or a Windows contrast theme, and is built to meet WCAG 2.2 AA.
- **Undoes anything.** Every change can be undone and redone, and unsaved items are marked.
- **Leaves the rest of your file alone.** Only the values you change are rewritten. Comments, spacing, item order and anything the editor doesn't recognize stay exactly as they were.

## Using it

Your server's loot table is called `types.xml`. For Chernarus it's here:

```
DayZServer\mpmissions\dayzOffline.chernarusplus\db\types.xml
```

Open that file in the editor, or drop it onto the window. Select an item to edit it on the right, or double-click a number in the table. Restart the server after saving so it reads the new values.

| Keys | |
| --- | --- |
| Ctrl+O, Ctrl+S, Ctrl+Shift+S | Open, save, save as |
| Ctrl+F | Search |
| Ctrl+Z, Ctrl+Y | Undo, redo |
| Ctrl or Shift and click, Ctrl+A | Select several items, or everything shown |
| Ctrl and the up and down arrows, then Space | Select separate items with the keyboard |
| Enter in the table | Edit the selected item's numbers. Use Tab and the up and down arrows to move between them |
| F6 | Move to the next part of the window |

### Backups

The first time you save over a file, the editor keeps the original next to it as `types.xml.original.xml`. It never overwrites that copy.

If you open the same file again another day, the first save also keeps the file as it was that day, as `types.xml.previous.xml`. That one is replaced each time.

## Working on the code

You need [Node.js](https://nodejs.org/) 22 or newer.

```
npm install
npm start
```

| Command | |
| --- | --- |
| `npm test` | Tests loading, editing and saving |
| `npm run test:app` | Opens the real app and clicks through it |
| `npm run build` | Builds the Windows installer into `dist` |
| `npm run deploy` | Builds it and publishes a GitHub release, which installed copies then update to |

To run the tests on your own server's file too, set `DAYZ_TYPES_XML` to its path first. The tests only ever work on a copy.

Keep `build.nsis.guid` in `package.json` as it is. Windows uses it to recognize 1.0.0 as the same app, so changing it would leave people with two copies.

The code is plain JavaScript with no build step:

- `src/core` reads and edits `types.xml`. It keeps the original text and replaces only the characters an edit touches.
- `src/main` is the Electron side: the window, files, backups and updates.
- `src/languages` holds the texts, one file per language. To fix a translation, edit its file. `npm test` checks that every language has every text.
- `src/renderer` is the interface. It has no access to Node.js or your files, only to the functions in `src/preload.cjs`.

## About

Made by [Smoky Mountain Software](https://www.smokymountainsoftware.com). Found a problem or have an idea? [Open an issue](https://github.com/PackJC/DayZLootEditor/issues).

## License

[GNU General Public License v3.0](LICENSE)
