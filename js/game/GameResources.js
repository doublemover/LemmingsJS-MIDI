import { BaseLogger } from '../util/LogHandler.js';
import { ColorPalette } from '../render/ColorPalette.js';
import { FileContainer } from '../data/FileContainer.js';
import { Frame } from '../render/Frame.js';
import { getDependency } from '../core/dependencies.js';
import { LemmingsSprite } from '../lemmings/LemmingsSprite.js';
import { CharacterSpriteSet } from '../lemmings/CharacterSpriteSet.js';
import { PixelSpriteSkin } from '../lemmings/PixelSpriteSkin.js';
import { LevelLoader } from '../level/LevelLoader.js';
import { MaskProvider } from '../render/MaskProvider.js';
import { PaletteImage } from '../render/PaletteImage.js';
import { SkillPanelSprites } from '../render/SkillPanelSprites.js';
import { ResourceLoadError } from '../data/file-provider/ResourceLoadError.js';

// Never index reusable decoded data by a URL. Only verified inputs in the
// same budget can share a template, and the last world releases its charge.
const mainTemplates = new WeakMap();
const borrowTemplate = (resources, key, bytes, decode) => {
  const budget = resources._decodedBudget;
  let pool = mainTemplates.get(budget);
  if (!pool) { pool = new Map(); mainTemplates.set(budget, pool); }
  let entry = pool.get(key);
  if (!entry) {
    if (pool.size >= 32) throw new ResourceLoadError('budget', 'MAIN.DAT');
    const token = {}, owner = 'procgen-main-templates';
    budget.reserve({ token, owner, category: 'asset', bytes, pinned: true, reloadable: false });
    try { entry = { value: decode(), token, owner, readers: 0 }; }
    catch (error) { budget.release({ token, owner }); throw error; }
    pool.set(key, entry); resources._templateStats.decoded++;
  } else resources._templateStats.reused++;
  if (!resources._templateLeases.has(entry)) {
    entry.readers++;
    resources._templateLeases.set(entry, () => {
      if (--entry.readers) return;
      pool.delete(key); budget.release({ token: entry.token, owner: entry.owner });
    });
  }
  return entry.value;
};
const copyMasks = template => {
  const provider = Object.create(MaskProvider.prototype);
  provider.maskList = template.maskList.map(list => {
    const copy = Object.create(Object.getPrototypeOf(list));
    copy.frames = list.frames.map(frame => {
      const spans = Object.fromEntries(Object.entries(frame.transparentSpans).map(([name, array]) => [name, array.slice()]));
      return Object.assign(Object.create(Object.getPrototypeOf(frame)), frame, { data: frame.data.slice(), transparentSpans: spans, transparentOffsets: spans.offsets });
    });
    return copy;
  });
  return provider;
};

class GameResources extends BaseLogger {
  constructor(fileProvider, config) {
    super();
    this.fileProvider = fileProvider;
    this.config = config;
    /** mechanics settings for gameplay */
    this.mechanics = config.mechanics || {};
    this.mainDat = null;
    this._mainDatVersion = 0;
    this._mainDatContainer = null;
    this._disposed = false;
    this._decodedBudget = null; this._mainHash = null; this._templateLeases = new Map();
    this._templateStats = { decoded: 0, reused: 0 };
    this._mainDatController = new AbortController();
  }
  shareVerifiedTemplates(budget) {
    if (this.mainDat || this._disposed || !budget?.reserve || !budget?.release) throw new Error('Choose the shared resource budget before loading the main collection.');
    this._decodedBudget = budget;
  }
  templateStats() { return { ...this._templateStats, retained: this._templateLeases.size }; }
  _checkCurrent() { if (this._disposed) throw new ResourceLoadError('cancelled', this.config.path); }
  /** return the main.dat file container */
  getMainDat() {
    if (this._disposed) return Promise.reject(new ResourceLoadError('cancelled', `${this.config.path}/MAIN.DAT`));
    if (this.mainDat !== null) {
      return this.mainDat;
    }
    this.mainDat = this._loadMainDat(this._mainDatVersion);
    return this.mainDat;
  }
  async _loadMainDat(version = this._mainDatVersion) {
    let data;
    try {
      const signal = this._mainDatController.signal;
      if (this._decodedBudget && this.fileProvider.resolveAsset) {
        const handle = await this.fileProvider.resolveAsset({ path: this.config.path, filename: 'MAIN.DAT' }, { signal });
        try {
          if (handle.identity.verification !== 'sha256' || !/^[a-f0-9]{64}$/.test(handle.identity.contentHash)) throw new ResourceLoadError('integrity', 'MAIN.DAT');
          data = handle.createReader(); this._mainHash = handle.identity.contentHash;
        } finally { handle.release(); }
      } else data = await this.fileProvider.loadBinary(this.config.path, 'MAIN.DAT', { signal });
      if (this._disposed || version !== this._mainDatVersion) throw new ResourceLoadError('cancelled', `${this.config.path}/MAIN.DAT`);
      const Container = getDependency('FileContainer', FileContainer);
      this._mainDatContainer = new Container(data);
      return this._mainDatContainer;
    } catch (e) {
      if (version === this._mainDatVersion) this.mainDat = null;
      this.log.log('Failed to load MAIN.DAT', e);
      throw e;
    } finally { data?.release?.(); }
  }
  dispose() {
    if (this._disposed) return;
    this._disposed = true; this._mainDatVersion++;
    this._mainDatController.abort();
    const failures = [];
    for (const release of this._templateLeases.values()) try { release(); } catch (error) { failures.push(error); }
    this._templateLeases.clear(); this.characterSprites = null;
    const prepared = this._mainDatContainer;
    prepared?.dispose?.(); this._mainDatContainer = null;
    const pending = this.mainDat; this.mainDat = null;
    if (!prepared) pending?.then(container => container.dispose?.(), () => {});
    if (failures.length) throw new AggregateError(failures, 'Decoded asset retirement failed.');
  }
  async getLemmingsSprite(colorPalette) {
    const base = await this._getBaseLemmingsSprite(colorPalette);
    this._checkCurrent();
    if (!this.config.characterCatalog) return base;
    try {
      const text = await this.fileProvider.loadString(this.config.characterCatalog, { signal: this._mainDatController.signal }); this._checkCurrent();
      const sprites = new CharacterSpriteSet(base, JSON.parse(text), path => this.fileProvider.loadString(path));
      await sprites.prepare(); this._checkCurrent();
      this.characterSprites = sprites;
      return sprites;
    } catch (error) {
      this._checkCurrent(); this.log.log('Character catalog unavailable', error);
      const sprites = new CharacterSpriteSet(base, null, path => this.fileProvider.loadString(path));
      sprites.catalogError = `Character catalog unavailable: ${error.message}`;
      await sprites.prepare(); this._checkCurrent();
      this.characterSprites = sprites;
      return sprites;
    }
  }
  async _getBaseLemmingsSprite(colorPalette) {
    if (this._disposed) throw new ResourceLoadError('cancelled', this.config.path);
    const skinPath = this.config.spriteSkin;
    if (skinPath) {
      if (typeof skinPath !== 'string') throw new Error('spriteSkin must be a manifest path');
      if (!this._spriteSkinPromise || this._spriteSkinPath !== skinPath) {
        this._spriteSkinPath = skinPath;
        const pending = Promise.resolve()
          .then(() => this.fileProvider.loadString(skinPath))
          .then(text => new PixelSpriteSkin(JSON.parse(text)))
          .catch(error => {
            if (this._spriteSkinPromise === pending) this._spriteSkinPromise = null;
            throw new Error(`Unable to load sprite skin ${skinPath}: ${error.message}`);
          });
        this._spriteSkinPromise = pending;
      }
      return this._spriteSkinPromise;
    }
    const container = await this.getMainDat();
    const Sprite = getDependency('LemmingsSprite', LemmingsSprite);
    this._checkCurrent();
    if (this._mainHash && Sprite === LemmingsSprite && colorPalette?.data instanceof Uint32Array && colorPalette.data.length === 16) {
      const key = 'classic-frames-v1:' + this._mainHash + ':' + colorPalette.data.join(',');
      const sharedFrames = borrowTemplate(this, key, 1048576, () => {
        const part = container.getPart(0);
        try {
          // Give the legacy palette cache a private identity for this byte generation.
          const palette = new ColorPalette(); palette.data.set(colorPalette.data);
          return new Sprite(part, palette).lemmingAnimation.map(animation => animation.frames);
        } finally { part.release(); }
      });
      return new Sprite(null, colorPalette, { sharedFrames });
    }
    const part = container.getPart(0);
    try { return new Sprite(part, colorPalette); }
    finally { part.release?.(); }
  }
  async getSkillPanelSprite(colorPalette) {
    const container = await this.getMainDat();
    const PanelSprites = getDependency('SkillPanelSprites', SkillPanelSprites);
    this._checkCurrent();
    const palette = colorPalette?.hudPalette || colorPalette;
    if (this._mainHash && PanelSprites === SkillPanelSprites && palette?.data instanceof Uint32Array && palette.data.length === 16) {
      const panel = borrowTemplate(this, 'hud-v1:' + this._mainHash + ':' + palette.data.join(','), 262144, () => {
        const first = container.getPart(2); let second;
        try { second = container.getPart(6); return new PanelSprites(first, second, colorPalette); }
        finally { first.release(); second?.release(); }
      });
      return Object.assign(Object.create(PanelSprites.prototype), panel, { disabledButtonSprites: [], letterSprite: { ...panel.letterSprite },
        numberSpriteLeft: panel.numberSpriteLeft.slice(), numberSpriteRight: panel.numberSpriteRight.slice() });
    }
    const a = container.getPart(2); let b;
    try { b = container.getPart(6); return new PanelSprites(a, b, colorPalette); }
    finally { a.release?.(); b?.release?.(); }
  }
  async getCursorSprite() {
    const container = await this.getMainDat();
    const fr = container.getPart(5);
    try {
      const Palette = getDependency('PaletteImage', PaletteImage);
      const pimg = new Palette(14, 14);
      pimg.processImage(fr, 1);
      pimg.processTransparentByColorIndex(0);
      const PaletteCtor = getDependency('ColorPalette', ColorPalette);
      const pal = new PaletteCtor();
      pal.setColorRGB(1, 255, 255, 255);
      return pimg.createFrame(pal);
    } finally { fr.release?.(); }
  }
  async getMasks() {
    const container = await this.getMainDat();
    const Provider = getDependency('MaskProvider', MaskProvider);
    this._checkCurrent();
    if (this._mainHash && Provider === MaskProvider) {
      return copyMasks(borrowTemplate(this, 'masks-v1:' + this._mainHash, 65536, () => {
        const reader = container.getPart(1);
        try { return new Provider(reader); } finally { reader.release(); }
      }));
    }
    const part = container.getPart(1);
    try { return new Provider(part); }
    finally { part.release?.(); }
  }
  /** return the Level Data for a given Level-Index */
  getLevel(levelMode, levelIndex, options = {}) {
    if (this._disposed) return Promise.reject(new ResourceLoadError('cancelled', this.config.path));
    const Loader = getDependency('LevelLoader', LevelLoader);
    const levelReader = new Loader(this.fileProvider, this.config);
    return levelReader.getLevel(levelMode, levelIndex, options);
  }
  /** return the level group names for this game */
  getLevelGroups() {
    return this.config.level.groups;
  }
}
export { GameResources };
