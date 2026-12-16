// Live Viewer — player-first, private catalog loaded at runtime. No build step.
import { resolve, sourceName, driveIdOf, mirrorLinks } from './resolver.js';
import { blockReason } from './filter.js';

const $ = (s) => document.querySelector(s);
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const V = document.querySelector('#v'), F = document.querySelector('#f'), IMG = document.querySelector('#img'), LINK = document.querySelector('#linkcard');