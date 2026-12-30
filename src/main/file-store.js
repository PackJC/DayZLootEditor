// Reading and writing the file on disk. No Electron in here, so it can be tested directly.

import { createHash } from 'node:crypto';
import { access, constants, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { TypesDocument } from '../core/types-document.js';

const UTF8_BOM = Buffer.from([0xef, 0xbb, 0xbf]);
const UTF16_BOM = Buffer.from([0xff, 0xfe]);

/** An error whose message is written for the person using the app. */
export class FileError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'FileError';
    this.code = code;
  }
}

/** Turns bytes into text, remembering how to turn them back into the same bytes. */
export function decodeFile(bytes) {
  if (bytes.subarray(0, 2).equals(UTF16_BOM)) return { text: bytes.toString('utf16le', 2), encoding: 'utf-16' };
  const bom = bytes.subarray(0, 3).equals(UTF8_BOM);
  const body = bom ? bytes.subarray(3) : bytes;
  try {
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(body);
    return { text, encoding: bom ? 'utf-8-bom' : 'utf-8' };
  } catch {
    // An older single-byte encoding. Latin-1 maps all 256 bytes one to one, so nothing is lost.
    return { text: body.toString('latin1'), encoding: 'latin1' };
  }
}

export function encodeFile(text, encoding) {
  switch (encoding) {
    case 'utf-16': return Buffer.concat([UTF16_BOM, Buffer.from(text, 'utf16le')]);
    case 'utf-8-bom': return Buffer.concat([UTF8_BOM, Buffer.from(text, 'utf8')]);
    case 'latin1': {
      const safe = text.replace(/[^\0-\xff]/gu, (character) => `&#${character.codePointAt(0)};`);
      return Buffer.from(safe, 'latin1');
    }
    default: return Buffer.from(text, 'utf8');
  }
}

const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');

export class FileStore {
  #file = null;
  #backedUp = new Set();

  /** The open file's path, or null. */
  get path() {
    return this.#file?.path ?? null;
  }

  async open(filePath) {
    const { bytes, text, encoding } = await readTypes(filePath);
    this.#file = { path: filePath, encoding, hash: hash(bytes) };
    return { path: filePath, name: path.basename(filePath), text };
  }

  /** True if something else has changed or removed the file since it was opened or saved. */
  async changedOnDisk() {
    const bytes = await readIfPresent(this.#file.path);
    return !bytes || hash(bytes) !== this.#file.hash;
  }

  /**
   * Writes the text to `filePath`, backing up whatever is there first.
   * Returns the name of the backup if one was made.
   */
  async save(text, filePath = this.path) {
    if (!this.#file) throw new FileError('No file is open.', 'NOT_OPEN');
    const { encoding } = this.#file;
    const bytes = encodeFile(text, encoding);
    checkOutput(text, bytes);

    const target = await realpath(filePath).catch(() => filePath);
    let backup = null;
    try {
      const current = await readIfPresent(target);
      if (!current?.equals(bytes)) {
        if (current) {
          await access(target, constants.W_OK);
          backup = await this.#backUp(target, current);
        }
        await replaceFile(target, bytes);
      }
    } catch (error) {
      throw explain(error, path.basename(filePath), 'save');
    }
    this.#file = { path: filePath, encoding, hash: hash(bytes) };
    return { path: filePath, name: path.basename(filePath), backup: backup && path.basename(backup) };
  }

  /**
   * `types.xml.original.xml` is the file as it was before this app first changed it, and is
   * never overwritten. If it already exists, `types.xml.previous.xml` keeps the file as it
   * was before the first save since the app started, so a newer file is covered too.
   */
  async #backUp(target, bytes) {
    if (this.#backedUp.has(target)) return null;
    let backup = `${target}.original.xml`;
    try {
      await writeFile(backup, bytes, { flag: 'wx', flush: true });
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      backup = `${target}.previous.xml`;
      await replaceFile(backup, bytes);
    }
    this.#backedUp.add(target);
    return backup;
  }
}

async function readTypes(filePath) {
  let bytes;
  try {
    bytes = await readFile(filePath);
  } catch (error) {
    throw explain(error, path.basename(filePath), 'open');
  }
  const { text, encoding } = decodeFile(bytes);
  let document;
  try {
    document = TypesDocument.parse(text);
  } catch (error) {
    if (error.name !== 'XmlError') throw error;
    throw new FileError(`${error.message}.`, 'NOT_TYPES');
  }
  // The promise this app makes: a file it can't write back exactly is a file it won't open.
  if (!encodeFile(document.toString(), encoding).equals(bytes)) {
    throw new FileError('This file has characters that can’t be saved back exactly, so it wasn’t opened.', 'NOT_EXACT');
  }
  return { bytes, text, encoding };
}

/** The last check before anything is written. */
function checkOutput(text, bytes) {
  try {
    TypesDocument.parse(text);
    if (bytes.length === 0) throw new Error('empty');
  } catch {
    throw new FileError('The edited file isn’t valid XML, so nothing was saved.', 'BAD_OUTPUT');
  }
}

async function readIfPresent(filePath) {
  try {
    return await readFile(filePath);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

/** Writes beside the file and then swaps it in, so a crash can't leave half a file. */
async function replaceFile(target, bytes) {
  const temporary = `${target}.${process.pid}.tmp`;
  try {
    await writeFile(temporary, bytes, { flush: true });
    for (let attempt = 1; ; attempt++) {
      try {
        await rename(temporary, target);
        return;
      } catch (error) {
        // Antivirus scanners and search indexers can hold a file for a moment.
        if (attempt === 5 || !['EPERM', 'EACCES', 'EBUSY'].includes(error.code)) throw error;
        await wait(attempt * 60);
      }
    }
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => {});
    throw error;
  }
}

function explain(error, name, action) {
  if (error instanceof FileError) return error;
  const reason = {
    ENOENT: action === 'open' ? 'It isn’t there any more.' : 'The folder isn’t there any more.',
    EISDIR: 'It’s a folder, not a file.',
    EPERM: 'It’s read-only, or another program is using it.',
    EACCES: 'You don’t have permission, or another program is using it.',
    EBUSY: 'Another program is using it.',
    ENOSPC: 'The disk is full.',
  }[error.code] ?? `Windows reported: ${error.message}`;
  return new FileError(`Couldn’t ${action} ${name}. ${reason}`, error.code);
}
