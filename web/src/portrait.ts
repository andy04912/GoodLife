// 員工卡的卡面：用 3D 零件組出半身像再拍照。人才的長相寫死，一般員工由編號產生。
import { useEffect, useState } from 'react';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { AideId } from '../../shared/perks.ts';
import { personInfo } from '../../shared/talents.ts';

type V3 = [number, number, number];
export interface Look {
  skin?: string;
  hair: 'short' | 'side' | 'thin' | 'bob' | 'long' | 'bun' | 'curly' | 'wild' | 'spiky' | 'bald' | 'pony';
  hairColor?: string;
  beard?: 'stubble' | 'full' | 'mustache' | 'goatee' | 'long';
  glasses?: 'round' | 'square' | 'shades';
  top: 'tee' | 'turtleneck' | 'suit' | 'robe' | 'hoodie' | 'vest' | 'shirt';
  cloth: string;
  accent?: string; // 領帶、內襯、滾邊
  hat?: 'bicorne' | 'scholar' | 'hardhat' | 'straw' | 'headset' | 'ninja' | 'cap' | 'beret' | 'helmet' | 'navigator' | 'crown' | 'guan' | 'nurse';
  pose?: 'chin' | 'point' | 'phone' | 'fan' | 'apple' | 'brush' | 'fist' | 'cup' | 'stamp' | 'sheet' | 'chair' | 'bag' | 'moon' | 'laptop' | 'megaphone' | 'whisper' | 'calc' | 'sword' | 'scope' | 'coin' | 'scroll' | 'clasp' | 'lamp' | 'quill' | 'flask';
  mood?: 'smile' | 'smirk' | 'serious' | 'tired' | 'wow' | 'grumpy';
  bg: [string, string];
  gray?: boolean;
  ruff?: boolean; // 文藝復興的荷葉領
  ears?: number; // 耳朵放大幾倍
  cat?: boolean;
  fur?: [string, string, string]; // 貓的毛色：底色、淺色、條紋
  robot?: boolean;
}

export const LOOKS: Record<string, Look> = {
  jobs: { skin: '#e8bd9b', hair: 'thin', hairColor: '#4b4744', beard: 'stubble', glasses: 'round', top: 'turtleneck', cloth: '#17171a', pose: 'chin', mood: 'smirk', bg: ['#f2f2f0', '#a9a9a6'], gray: true },
  einstein: { skin: '#efc6a4', hair: 'wild', hairColor: '#eeeae4', beard: 'mustache', top: 'shirt', cloth: '#7d8b99', accent: '#e8e2d6', pose: 'point', mood: 'wow', bg: ['#3d6b8c', '#152a40'] },
  newton: { skin: '#f2cdb0', hair: 'long', hairColor: '#b9a892', top: 'robe', cloth: '#5a2f38', accent: '#f1eadb', pose: 'apple', mood: 'serious', bg: ['#6f9a5a', '#26401f'] },
  napoleon: { skin: '#f0c8a8', hair: 'short', hairColor: '#3a2a22', top: 'suit', cloth: '#24407a', accent: '#f5f0e2', hat: 'bicorne', pose: 'fist', mood: 'serious', bg: ['#c4473d', '#5a1714'] },
  zhuge: { skin: '#eebf98', hair: 'bun', hairColor: '#1d1b22', beard: 'long', top: 'robe', cloth: '#e9e4d6', accent: '#3d6d6a', hat: 'scholar', pose: 'fan', mood: 'tired', bg: ['#38406e', '#12152e'] },
  vangogh: { skin: '#f0c09a', hair: 'short', hairColor: '#c3642c', beard: 'full', top: 'vest', cloth: '#3e6a5a', accent: '#d9b24a', hat: 'straw', pose: 'brush', mood: 'grumpy', bg: ['#2f5fae', '#e0a52e'] },
  beethoven: { skin: '#efc3a2', hair: 'wild', hairColor: '#6a6460', top: 'suit', cloth: '#2c2a33', accent: '#c23a3a', pose: 'fist', mood: 'grumpy', bg: ['#7a3d7d', '#2a1230'] },
  curie: { skin: '#f3cfb6', hair: 'bun', hairColor: '#8a7560', top: 'shirt', cloth: '#2c3440', accent: '#e9e4da', pose: 'flask', mood: 'serious', bg: ['#4fae8a', '#0f3a34'] },
  alexander: { skin: '#e8b58c', hair: 'curly', hairColor: '#c08a3e', top: 'tee', cloth: '#9c2f38', hat: 'helmet', pose: 'sword', mood: 'smirk', bg: ['#e8a63c', '#7a2a1a'] },
  columbus: { skin: '#edc09a', hair: 'long', hairColor: '#b9b0a2', top: 'suit', cloth: '#5b3a28', accent: '#f5f0e2', hat: 'navigator', pose: 'scope', mood: 'wow', bg: ['#58b0d8', '#123a63'] },
  fanli: { skin: '#eebf98', hair: 'bun', hairColor: '#2a2422', beard: 'goatee', top: 'robe', cloth: '#7a2f8a', accent: '#f0c64a', hat: 'guan', pose: 'coin', mood: 'smile', bg: ['#f2cf5a', '#8a5a12'] },
  wuzetian: { skin: '#f8dcc6', hair: 'bun', hairColor: '#17151b', top: 'robe', cloth: '#c22f35', accent: '#f0c64a', hat: 'crown', pose: 'scroll', mood: 'serious', bg: ['#e8c04c', '#7d1a24'] },
  liubei: { skin: '#eebf98', hair: 'bun', hairColor: '#1d1b22', beard: 'mustache', top: 'robe', cloth: '#2f7a52', accent: '#efe6cf', hat: 'guan', ears: 1.9, pose: 'clasp', mood: 'smile', bg: ['#8fc07a', '#24502f'] },
  nightingale: { skin: '#f6d6bf', hair: 'bob', hairColor: '#6a4630', top: 'shirt', cloth: '#5f7f9c', accent: '#ffffff', hat: 'nurse', pose: 'lamp', mood: 'smile', bg: ['#40518c', '#121a3a'] },
  shakespeare: { skin: '#f0c8a8', hair: 'thin', hairColor: '#4a2f22', beard: 'goatee', top: 'robe', cloth: '#26262e', accent: '#b8923e', ruff: true, pose: 'quill', mood: 'smirk', bg: ['#b8655a', '#4a1a24'] },
  engineer: { skin: '#f0c4a0', hair: 'spiky', hairColor: '#24222a', glasses: 'square', top: 'hoodie', cloth: '#2f6fb0', accent: '#bfe0ff', pose: 'laptop', mood: 'smirk', bg: ['#1d8a9a', '#0c2f45'] },
  million: { skin: '#e9b48c', hair: 'side', hairColor: '#2a1c16', top: 'suit', cloth: '#1f2c4c', accent: '#e8b23a', pose: 'phone', mood: 'smile', bg: ['#f0b94a', '#a3521c'] },
  cat: { hair: 'bald', top: 'suit', cloth: '#2a3550', accent: '#d9403a', bg: ['#f3b0a0', '#9c4a52'], cat: true },
  operator: { skin: '#f7d6ba', hair: 'bob', hairColor: '#5a2f24', top: 'shirt', cloth: '#c25a78', accent: '#ffffff', hat: 'headset', mood: 'smile', bg: ['#e58aa6', '#6c2a50'] },
  actuary: { skin: '#efc3a0', hair: 'curly', hairColor: '#5c4a44', glasses: 'round', top: 'vest', cloth: '#8a4f7a', accent: '#f2e6ea', pose: 'calc', mood: 'smirk', bg: ['#5a9a78', '#1f4636'] },
  connector: { skin: '#d79b72', hair: 'side', hairColor: '#1d1b22', beard: 'goatee', top: 'suit', cloth: '#7a2f3a', accent: '#f1d9a0', pose: 'phone', mood: 'smile', bg: ['#d98a4a', '#5c2a18'] },
  night: { skin: '#e6d5d0', hair: 'long', hairColor: '#2a2440', top: 'hoodie', cloth: '#3a2f66', accent: '#c7b8ff', pose: 'moon', mood: 'tired', bg: ['#2b2f6e', '#0a0c24'] },
  negotiator: { skin: '#e9b48c', hair: 'bald', beard: 'mustache', top: 'suit', cloth: '#3a3f46', accent: '#4fa3a0', glasses: 'shades', pose: 'chin', mood: 'serious', bg: ['#6b7a88', '#23292f'] },
  crisis: { skin: '#f3c9a5', hair: 'bun', hairColor: '#7a4a2a', top: 'suit', cloth: '#b8463a', accent: '#ffe6c0', pose: 'cup', mood: 'tired', bg: ['#ff9a4a', '#8f2416'] },
  foreman: { skin: '#cf925f', hair: 'short', hairColor: '#2b1d18', beard: 'stubble', top: 'vest', cloth: '#f08a2a', accent: '#f6e27a', hat: 'hardhat', pose: 'cup', mood: 'smile', bg: ['#8fa6b5', '#3a4a58'] },
  ontime: { skin: '#f3c9a5', hair: 'short', hairColor: '#3b2a22', glasses: 'square', top: 'tee', cloth: '#4f8f7a', pose: 'point', mood: 'smile', bg: ['#7fb5a0', '#2c5548'] },
  monk: { skin: '#eebf98', hair: 'bald', top: 'robe', cloth: '#d98a3a', accent: '#a84f1c', mood: 'smile', bg: ['#e3c07a', '#86541f'] },
  talker: { skin: '#f0c4a0', hair: 'curly', hairColor: '#4a2d1f', top: 'shirt', cloth: '#e0703e', accent: '#fff2d8', pose: 'megaphone', mood: 'wow', bg: ['#6fa8d6', '#234a72'] },
  phone: { skin: '#e9b48c', hair: 'pony', hairColor: '#1d1b22', top: 'shirt', cloth: '#d14a4a', accent: '#ffe0d6', pose: 'phone', mood: 'grumpy', bg: ['#c98a8a', '#5a2424'] },
  retired: { skin: '#e4b48e', hair: 'thin', hairColor: '#e6e3de', top: 'vest', cloth: '#6d6248', accent: '#f0ead8', glasses: 'round', pose: 'cup', mood: 'smile', bg: ['#a8b58a', '#48543a'] },
  meme: { skin: '#f7d6ba', hair: 'bob', hairColor: '#d98ab0', glasses: 'round', top: 'hoodie', cloth: '#f2c94c', accent: '#ffffff', pose: 'laptop', mood: 'smirk', bg: ['#9b8ae0', '#3a2c78'] },
  designer: { skin: '#efc3a2', hair: 'long', hairColor: '#2a2a30', top: 'turtleneck', cloth: '#8c8f98', hat: 'beret', pose: 'cup', mood: 'tired', bg: ['#c9b8a4', '#5d4c3c'] },
  sheet: { skin: '#e9b48c', hair: 'short', hairColor: '#1d1b22', top: 'robe', cloth: '#22303c', accent: '#3fa36b', hat: 'ninja', pose: 'sheet', mood: 'serious', bg: ['#4f9a6e', '#153624'] },
  stamp: { skin: '#f3c9a5', hair: 'bun', hairColor: '#8d8a88', glasses: 'square', top: 'shirt', cloth: '#5b6f8f', accent: '#ffffff', pose: 'stamp', mood: 'grumpy', bg: ['#d06a5a', '#5c1f1a'] },
  gossip: { skin: '#f0c4a0', hair: 'side', hairColor: '#7a4a2a', top: 'tee', cloth: '#8a6fc0', pose: 'whisper', mood: 'smirk', bg: ['#7d8bc4', '#2a3160'] },
  groupbuy: { skin: '#f7d6ba', hair: 'pony', hairColor: '#5a2f24', top: 'tee', cloth: '#f07a8a', pose: 'bag', mood: 'smile', bg: ['#ffc48a', '#b0563a'] },
  chair: { skin: '#cf925f', hair: 'spiky', hairColor: '#1d1b22', top: 'tee', cloth: '#d94f3a', pose: 'chair', mood: 'smile', bg: ['#8ab6c9', '#2a4c60'] },
  guanyu: { skin: '#d9714f', hair: 'bun', hairColor: '#17151b', beard: 'long', top: 'robe', cloth: '#2f7a52', accent: '#f0c64a', hat: 'guan', pose: 'sword', mood: 'serious', bg: ['#7fc08a', '#174a30'] },
  huatuo: { skin: '#eebf98', hair: 'bun', hairColor: '#e6e3de', beard: 'long', top: 'robe', cloth: '#6b7f9c', accent: '#efe6cf', pose: 'flask', mood: 'smile', bg: ['#9ad0d8', '#1f4a5c'] },
  confucius: { skin: '#eebf98', hair: 'bun', hairColor: '#4a4744', beard: 'goatee', top: 'robe', cloth: '#8a5a2e', accent: '#efe6cf', hat: 'scholar', pose: 'scroll', mood: 'wow', bg: ['#e6c890', '#6a3f1a'] },
  qinshihuang: { skin: '#e9b48c', hair: 'bun', hairColor: '#17151b', beard: 'full', top: 'robe', cloth: '#1f1d26', accent: '#d8a63a', hat: 'crown', pose: 'stamp', mood: 'grumpy', bg: ['#d8743a', '#3a120c'] },
  zhenghe: { skin: '#e4b48e', hair: 'bun', hairColor: '#2a2422', top: 'robe', cloth: '#1f5f9a', accent: '#f0c64a', hat: 'guan', pose: 'scope', mood: 'smile', bg: ['#6fc8d8', '#0f3f5c'] },
  lubuwei: { skin: '#f0c4a0', hair: 'bun', hairColor: '#3a2a22', beard: 'mustache', top: 'robe', cloth: '#a8432f', accent: '#f0c64a', hat: 'scholar', pose: 'coin', mood: 'smirk', bg: ['#f0b85a', '#6a2a14'] },
  saiweng: { skin: '#e4b48e', hair: 'thin', hairColor: '#eeeae4', beard: 'long', top: 'robe', cloth: '#7a8a5a', accent: '#efe6cf', hat: 'straw', pose: 'cup', mood: 'smile', bg: ['#c8d08a', '#4a5426'] },
  lecturer: { skin: '#e9b48c', hair: 'side', hairColor: '#2a1c16', glasses: 'square', top: 'vest', cloth: '#2f5f8a', accent: '#f2ede2', pose: 'point', mood: 'wow', bg: ['#7fb0d8', '#1c3f63'] },
  quant: { skin: '#f0c8a8', hair: 'spiky', hairColor: '#3a3a44', glasses: 'round', top: 'turtleneck', cloth: '#2a2f3a', pose: 'laptop', mood: 'serious', bg: ['#4fa88a', '#10302c'] },
  architect: { skin: '#d79b72', hair: 'curly', hairColor: '#1d1b22', beard: 'stubble', top: 'shirt', cloth: '#5a6f9c', accent: '#ffffff', pose: 'sheet', mood: 'tired', bg: ['#9ab0e0', '#26335c'] },
  expander: { skin: '#e9b48c', hair: 'short', hairColor: '#2b1d18', beard: 'mustache', top: 'suit', cloth: '#a8562a', accent: '#ffe0b0', pose: 'megaphone', mood: 'wow', bg: ['#ffb45a', '#8a3a14'] },
  guard: { skin: '#cf925f', hair: 'short', hairColor: '#1d1b22', glasses: 'shades', top: 'suit', cloth: '#23304a', accent: '#4fa3a0', pose: 'fist', mood: 'serious', bg: ['#8a9ab8', '#1f2942'] },
  publicist: { skin: '#f7d6ba', hair: 'long', hairColor: '#5a2f24', top: 'suit', cloth: '#b03a6a', accent: '#ffe0ea', pose: 'megaphone', mood: 'smile', bg: ['#f2a6c0', '#7a2450'] },
  spokesman: { skin: '#f0c4a0', hair: 'side', hairColor: '#8d8a88', glasses: 'square', top: 'suit', cloth: '#3a4a6a', accent: '#e0e6f0', pose: 'scroll', mood: 'smirk', bg: ['#a8b8d0', '#33415c'] },
  cheer: { skin: '#f3c9a5', hair: 'pony', hairColor: '#8a4a24', top: 'tee', cloth: '#e8483a', pose: 'fist', mood: 'wow', bg: ['#ffd23d', '#c8502a'] },
  dividend: { skin: '#efc3a0', hair: 'thin', hairColor: '#6a6460', glasses: 'round', top: 'vest', cloth: '#3f7a5a', accent: '#f2ede2', pose: 'coin', mood: 'smile', bg: ['#a8d08a', '#2a5430'] },
  treasurer: { skin: '#f3cfb6', hair: 'bob', hairColor: '#2a2422', glasses: 'square', top: 'suit', cloth: '#4a3a6a', accent: '#f0e6ff', pose: 'calc', mood: 'serious', bg: ['#b09ad8', '#33245c'] },
  senior: { skin: '#f3cfb6', hair: 'pony', hairColor: '#3b2a22', glasses: 'round', top: 'hoodie', cloth: '#7a6fb8', accent: '#ffffff', pose: 'cup', mood: 'smirk', bg: ['#c0b4ea', '#453a7a'] },
  intern: { skin: '#f7d6ba', hair: 'spiky', hairColor: '#4a2d1f', top: 'tee', cloth: '#3fa3c8', pose: 'laptop', mood: 'smile', bg: ['#a0e0f0', '#1f5a78'] },
  bughunter: { skin: '#e9b48c', hair: 'short', hairColor: '#2b1d18', glasses: 'round', top: 'vest', cloth: '#6a7a3a', accent: '#f0ead0', hat: 'straw', pose: 'scope', mood: 'serious', bg: ['#b8d070', '#3f5420'] },
  charter: { skin: '#e6d5c4', hair: 'wild', hairColor: '#2a2a30', top: 'hoodie', cloth: '#3a3f46', accent: '#7fe0a0', pose: 'sheet', mood: 'tired', bg: ['#7a8a98', '#20292f'] },
  hawker: { skin: '#cf925f', hair: 'short', hairColor: '#1d1b22', beard: 'stubble', top: 'vest', cloth: '#d9403a', accent: '#ffe6c0', pose: 'megaphone', mood: 'wow', bg: ['#ff9a5a', '#6a1f2a'] },
  franchise: { skin: '#f0c4a0', hair: 'bob', hairColor: '#7a4a2a', top: 'shirt', cloth: '#f0a03a', accent: '#ffffff', pose: 'clasp', mood: 'smile', bg: ['#ffe08a', '#a86a1a'] },
  taxi: { skin: '#d79b72', hair: 'thin', hairColor: '#4b4744', beard: 'mustache', top: 'shirt', cloth: '#f2c94c', accent: '#ffffff', pose: 'point', mood: 'smirk', bg: ['#9ac0d8', '#2f4f63'] },
  complaint: { skin: '#f0c4a0', hair: 'bob', hairColor: '#2b1d18', top: 'shirt', cloth: '#4f8f9a', accent: '#ffffff', hat: 'headset', mood: 'tired', bg: ['#9ad0c8', '#2a5a5c'] },
  streamer: { skin: '#f7d6ba', hair: 'long', hairColor: '#c86a9a', top: 'hoodie', cloth: '#9b6ae0', accent: '#ffffff', hat: 'headset', pose: 'phone', mood: 'wow', bg: ['#e0a0f0', '#5a2a7a'] },
  slogan: { skin: '#e9b48c', hair: 'side', hairColor: '#1d1b22', top: 'shirt', cloth: '#c8503a', accent: '#fff2d8', pose: 'fist', mood: 'wow', bg: ['#f0a08a', '#7a2a24'] },
  supporter: { skin: '#cf925f', hair: 'spiky', hairColor: '#24222a', top: 'tee', cloth: '#2fa36b', pose: 'clasp', mood: 'smile', bg: ['#8ae0a8', '#1f5a3a'] },
  saver: { skin: '#f8dcc6', hair: 'bun', hairColor: '#5a3a2a', glasses: 'round', top: 'turtleneck', cloth: '#d98a9a', pose: 'coin', mood: 'smile', bg: ['#f8c8c8', '#8a4a5a'] },
  receipt: { skin: '#e4b48e', hair: 'curly', hairColor: '#8d8a88', top: 'tee', cloth: '#d8a03a', pose: 'scroll', mood: 'wow', bg: ['#f0d08a', '#7a4f1a'] },
  daytrader: { skin: '#f0c8a8', hair: 'wild', hairColor: '#3a2a22', top: 'hoodie', cloth: '#4a5a8a', accent: '#ffffff', pose: 'phone', mood: 'wow', bg: ['#8a9ae0', '#26305c'] },
  bookkeeper: { skin: '#f3c9a5', hair: 'pony', hairColor: '#4a3a34', glasses: 'square', top: 'vest', cloth: '#6a5a4a', accent: '#f0e6d8', pose: 'calc', mood: 'tired', bg: ['#d0b89a', '#5a4430'] },
  lunch: { skin: '#efc3a0', hair: 'curly', hairColor: '#4a3a34', top: 'vest', cloth: '#d95a4a', accent: '#fff2e0', pose: 'bag', mood: 'smile', bg: ['#ffd08a', '#a8562a'] },
  mediator: { skin: '#e4b48e', hair: 'thin', hairColor: '#d8d4cc', beard: 'mustache', top: 'vest', cloth: '#a83a3a', accent: '#f6f0e0', pose: 'cup', mood: 'smile', bg: ['#e8b090', '#6a3024'] },
  scheduler: { skin: '#f7d6ba', hair: 'bob', hairColor: '#1d1b22', top: 'turtleneck', cloth: '#3a8a8a', pose: 'sheet', mood: 'smirk', bg: ['#a0d8d0', '#24545a'] },
};

/** 月卡的秘書，見 shared/perks.ts。 */
export const AIDE_LOOKS: Record<AideId, Look> = {
  lin: { skin: '#f6d6bf', hair: 'bun', hairColor: '#2a1d1c', glasses: 'square', top: 'suit', cloth: '#22345f', accent: '#eef3ff', pose: 'sheet', mood: 'smile', bg: ['#a9c4f2', '#2c4684'] },
  an: { skin: '#f0c4a0', hair: 'side', hairColor: '#6b3f24', top: 'vest', cloth: '#2f8f83', accent: '#ffffff', pose: 'phone', mood: 'wow', bg: ['#a8ecd8', '#1f6a62'] },
  zhou: { skin: '#eec3a0', hair: 'side', hairColor: '#dcd9d4', beard: 'mustache', top: 'suit', cloth: '#1b1b22', accent: '#ffffff', pose: 'cup', mood: 'serious', bg: ['#e0c79a', '#5d3a22'] },
  mimi: { hair: 'bald', top: 'suit', cloth: '#4a3566', accent: '#f0c64a', glasses: 'round', fur: ['#9aa3b5', '#f6f7fb', '#6c7589'], bg: ['#e2c8f5', '#62407f'], cat: true },
  zero: { hair: 'bald', top: 'suit', cloth: '#e9eef5', accent: '#38d6ff', bg: ['#7de0ff', '#123a66'], robot: true },
};

const pick = <T,>(a: readonly T[], n: number) => a[n % a.length]!;
const PLAIN_BG: [string, string][] = [['#7f8ea8', '#38445c'], ['#8a97a0', '#3c4850'], ['#8f8aa0', '#403c54'], ['#829a96', '#364a48']];
/** 一般員工：樸素的背景和衣服，每人長相不同。 */
export function plainLook(seed: number): Look {
  const r = (k: number) => (seed >>> k) & 0xff;
  return {
    skin: pick(['#f3c9a5', '#e9b48c', '#d79b72', '#f7d6ba', '#efc3a2', '#c98d62'], r(1)), hair: pick(['short', 'side', 'bob', 'long', 'bun', 'curly', 'spiky', 'pony', 'thin', 'short', 'bob'] as const, r(3)),
    hairColor: pick(['#2b1d18', '#4a2d1f', '#1d1b22', '#7a4a2a', '#8d8a88', '#5a3a4a'], r(7)), top: pick(['tee', 'shirt', 'hoodie', 'vest', 'shirt', 'tee'] as const, r(11)),
    cloth: pick(['#6f8299', '#8a7a68', '#5f7f78', '#8f6f7a', '#77806a', '#7a7690', '#94806a', '#5d7286'], r(13)), accent: '#e8e6e0',
    mood: pick(['smile', 'smile', 'serious', 'tired', 'smirk', 'wow'] as const, r(17)), bg: pick(PLAIN_BG, r(19)), ...(r(21) % 3 === 0 && { glasses: pick(['round', 'square'] as const, r(5)) }), ...(r(23) % 7 === 0 && { beard: pick(['stubble', 'mustache'] as const, r(9)) }),
  };
}

// ───────── 組零件 ─────────

const W = 300, H = 380;
let renderer: THREE.WebGLRenderer | null | undefined;
function getRenderer() {
  if (renderer === undefined) {
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
      renderer.setSize(W, H);
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.12;
    } catch { renderer = null; }
  }
  return renderer;
}

export function build(o: Look) {
  const g = new THREE.Group(), trash: { dispose(): void }[] = [];
  const mat = (c: string, x: THREE.MeshStandardMaterialParameters = {}) => { const m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.72, ...x }); trash.push(m); return m; };
  const put = (geo: THREE.BufferGeometry, m: THREE.Material, p: V3, s: V3 = [1, 1, 1], r: V3 = [0, 0, 0], to: THREE.Object3D = g) => { const x = new THREE.Mesh(geo, m); trash.push(geo); x.position.set(...p); x.scale.set(...s); x.rotation.set(...r); to.add(x); return x; };
  const ball = (r: number, m: THREE.Material, p: V3, s?: V3, rot?: V3) => put(new THREE.SphereGeometry(r, 30, 22), m, p, s, rot);
  /** 兩點之間的圓柱膠囊。 */
  const limb = (a: V3, b: V3, r: number, m: THREE.Material) => {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), x = new THREE.Mesh(new THREE.CapsuleGeometry(r, d.length(), 6, 16), m);
    trash.push(x.geometry); x.position.copy(A).addScaledVector(d, 0.5); x.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); g.add(x); return x;
  };
  const box = (w: number, h: number, d: number, m: THREE.Material, p: V3, r?: V3, rad = 0.05) => put(new RoundedBoxGeometry(w, h, d, 3, Math.min(rad, w / 2.1, h / 2.1, d / 2.1)), m, p, [1, 1, 1], r);
  const skin = mat(o.skin ?? '#f3c9a5', { roughness: 0.62 }), cloth = mat(o.cloth, { roughness: 0.85 }), accent = mat(o.accent ?? '#ffffff', { roughness: 0.8 }), dark = mat('#221a1a', { roughness: 0.35 }), white = mat('#ffffff', { roughness: 0.4 }), gold = mat('#e6b04c', { metalness: 0.7, roughness: 0.3 });

  // 身體
  const chest = put(new THREE.SphereGeometry(1, 40, 28), cloth, [0, -2.52, -0.05], [1.62, 1.3, 0.92]);
  if (o.cat) { cat(); return { g, trash, chest }; }
  if (o.robot) { robot(); return { g, trash, chest }; }
  limb([0, -1.5, -0.05], [0, -0.9, -0.02], 0.36, skin);
  if (o.top === 'turtleneck') { put(new THREE.CylinderGeometry(0.47, 0.6, 0.52, 36), cloth, [0, -1.26, -0.02]); put(new THREE.TorusGeometry(0.45, 0.085, 14, 40), cloth, [0, -1.03, -0.02], [1, 1, 1], [Math.PI / 2, 0, 0]); }
  if (o.top === 'suit') {
    put(new THREE.ConeGeometry(0.52, 1.35, 3), accent, [0, -2.05, 0.73], [1, 1, 0.3], [Math.PI + 0.24, 0, 0]);
    for (const s of [-1, 1]) { box(0.3, 1.35, 0.1, cloth, [s * 0.43, -2.02, 0.8], [-0.24, 0, s * -0.36]); box(0.42, 0.16, 0.16, white, [s * 0.22, -1.42, 0.42], [0.2, s * 0.4, s * -0.55]); }
    const tie = mat(o.accent === '#f5f0e2' ? '#a5232b' : '#9c2f38'); if (o.accent !== '#f5f0e2') { box(0.17, 0.17, 0.12, tie, [0, -1.55, 0.7], [0, 0, Math.PI / 4]); put(new THREE.ConeGeometry(0.16, 0.95, 4), tie, [0, -2.05, 0.9], [1, 1, 0.35], [-0.2, 0, 0]); }
  }
  if (o.top === 'shirt') for (const s of [-1, 1]) box(0.5, 0.2, 0.14, accent, [s * 0.27, -1.44, 0.44], [0.25, s * 0.35, s * -0.6]);
  if (o.top === 'vest') { for (const s of [-1, 1]) { put(new THREE.SphereGeometry(0.62, 24, 18), accent, [s * 1.3, -2.45, 0], [1, 1.35, 1]); box(0.4, 0.18, 0.14, accent, [s * 0.24, -1.42, 0.46], [0.25, s * 0.35, s * -0.6]); } for (let i = 0; i < 3; i++) ball(0.055, gold, [0, -2.05 - i * 0.32, 0.86 + i * 0.04]); }
  if (o.top === 'robe') for (const s of [-1, 1]) box(0.24, 1.6, 0.12, accent, [s * 0.33, -2.02, 0.78], [-0.25, 0, s * -0.5]);
  if (o.top === 'hoodie') { put(new THREE.TorusGeometry(0.62, 0.2, 14, 36), cloth, [0, -1.38, -0.12], [1, 1, 0.9], [1.25, 0, 0]); for (const s of [-1, 1]) limb([s * 0.2, -1.62, 0.72], [s * 0.23, -2.15, 0.9], 0.028, accent); }
  if (o.top === 'tee') put(new THREE.TorusGeometry(0.42, 0.06, 10, 36), mat(o.cloth, { roughness: 0.6 }), [0, -1.42, 0.02], [1, 1, 1], [1.35, 0, 0]);

  if (o.ruff) for (let i = 0; i < 22; i++) { const a = (i / 22) * Math.PI * 2; ball(0.21, white, [Math.cos(a) * 0.82, -1.2 + (i % 2) * 0.05, Math.sin(a) * 0.66 + 0.02], [0.62, 1, 1.15], [0, -a, 0]); }

  // 頭與五官
  ball(1, skin, [0, 0, 0], [0.93, 1.04, 0.94]);
  for (const s of [-1, 1]) ball(0.2, skin, [s * (0.92 + ((o.ears ?? 1) - 1) * 0.08), -0.06 - ((o.ears ?? 1) - 1) * 0.12, -0.02 + ((o.ears ?? 1) - 1) * 0.1], [0.6 * (o.ears ?? 1), 1.1 * (o.ears ?? 1), 0.85]);
  ball(0.13, skin, [0, -0.12, 0.96], [0.95, 0.85, 1]);
  const mood = o.mood ?? 'smile', eyeY = 0.09;
  for (const s of [-1, 1]) {
    ball(mood === 'wow' ? 0.125 : 0.11, dark, [s * 0.34, eyeY, 0.86], [0.82, 1.2, 0.45]);
    ball(0.034, white, [s * 0.34 + 0.035, eyeY + 0.05, 0.925]);
    if (mood === 'tired') ball(0.17, skin, [s * 0.34, eyeY + 0.11, 0.84], [1, 0.72, 0.62]);
    const tilt = { smile: 0.12, smirk: s > 0 ? 0.32 : -0.02, serious: -0.18, tired: 0.24, wow: 0.16, grumpy: -0.42 }[mood], up = mood === 'wow' ? 0.1 : mood === 'smirk' && s > 0 ? 0.06 : 0;
    put(new THREE.CapsuleGeometry(o.hair === 'wild' ? 0.055 : 0.038, 0.24, 4, 10), mat(o.hairColor ?? '#4a3a34'), [s * 0.35, 0.38 + up, 0.86], [1, 1, 1], [0, s * 0.3, Math.PI / 2 - s * tilt]);
    ball(0.13, mat('#f07a6a', { transparent: true, opacity: 0.22 }), [s * 0.55, -0.24, 0.74], [1.2, 0.7, 0.35]);
  }
  const lip = mat('#8c3f3a', { roughness: 0.5 });
  if (mood === 'smile') put(new THREE.TorusGeometry(0.2, 0.03, 10, 28, Math.PI), lip, [0, -0.36, 0.87], [1, 0.75, 1], [0.12, 0, Math.PI]);
  else if (mood === 'smirk') put(new THREE.TorusGeometry(0.2, 0.028, 10, 24, Math.PI * 0.7), lip, [0.03, -0.37, 0.87], [1, 0.6, 1], [0.12, 0, Math.PI * 1.22]);
  else if (mood === 'wow') { ball(0.13, lip, [0, -0.46, 0.84], [0.9, 1.1, 0.4]); }
  else if (mood === 'grumpy') put(new THREE.TorusGeometry(0.19, 0.03, 10, 24, Math.PI), lip, [0, -0.52, 0.83], [1, 0.6, 1], [0.12, 0, 0]);
  else put(new THREE.CapsuleGeometry(0.028, 0.24, 4, 8), lip, [0, -0.45, 0.87], [1, 1, 1], [0, 0, Math.PI / 2]);

  // 頭髮
  const hm = mat(o.hairColor ?? '#2b1d18', { roughness: 0.82 }), cap = (tilt: number, len = 0.5, r = 1.07) => put(new THREE.SphereGeometry(r, 36, 22, 0, Math.PI * 2, 0, Math.PI * len), hm, [0, 0.03, -0.04], [0.95, 1.06, 0.98], [tilt, 0, 0]);
  let rs = 7; const rr = () => ((rs = (rs * 16807) % 2147483647) / 2147483647);
  switch (o.hair) {
    case 'short': cap(-0.42, 0.52); for (let i = 0; i < 6; i++) ball(0.25, hm, [-0.55 + i * 0.22, 0.78 - Math.abs(i - 2.5) * 0.05, 0.62], [1, 0.7, 0.8], [0, 0, 0.4]); break;
    case 'side': cap(-0.45, 0.52); ball(0.62, hm, [0.18, 0.86, 0.42], [1.35, 0.55, 0.85], [0, 0, -0.22]); ball(0.35, hm, [-0.6, 0.62, 0.45], [0.7, 1, 0.8]); break;
    case 'thin': cap(-0.86, 0.5, 1.045); for (const s of [-1, 1]) ball(0.3, hm, [s * 0.83, 0.2, 0.1], [0.38, 1.15, 0.9]); break;
    case 'bob': case 'long': { cap(-0.4, 0.54, 1.1); const l = o.hair === 'long'; for (const s of [-1, 1]) ball(0.55, hm, [s * 0.86, l ? -0.62 : -0.32, -0.08], [0.55, l ? 2 : 1.35, 0.95]); ball(1, hm, [0, l ? -0.6 : -0.25, -0.45], [1, l ? 1.3 : 0.95, 0.6]); for (let i = 0; i < 5; i++) ball(0.27, hm, [-0.5 + i * 0.25, 0.68, 0.66], [0.95, 0.85, 0.6]); break; }
    case 'bun': cap(-0.44, 0.52); ball(0.42, hm, [0, 1.28, -0.15]); break;
    case 'pony': cap(-0.44, 0.53); ball(0.34, hm, [0.75, 0.75, -0.55]); ball(0.4, hm, [1.12, 0.05, -0.55], [0.7, 1.9, 0.8], [0, 0, 0.2]); ball(0.5, hm, [-0.15, 0.84, 0.48], [1.3, 0.5, 0.7], [0, 0, 0.18]); break;
    case 'curly': cap(-0.4, 0.5); for (let i = 0; i < 46; i++) { const a = rr() * Math.PI * 2, e = rr() * 1.15; const v = new THREE.Vector3(Math.sin(e) * Math.cos(a), Math.cos(e), Math.sin(e) * Math.sin(a) - 0.25).multiplyScalar(1.06); if (v.z > 0.55 && v.y < 0.7) continue; ball(0.24 + rr() * 0.08, hm, [v.x, v.y + 0.05, v.z]); } break;
    case 'wild': cap(-0.5, 0.48); for (let i = 0; i < 60; i++) { const a = rr() * Math.PI * 2, e = 0.15 + rr() * 1.55, v = new THREE.Vector3(Math.sin(e) * Math.cos(a) * 1.08, Math.cos(e), Math.sin(e) * Math.sin(a) - 0.3); if (v.z > 0.4 && v.y < 0.72) continue; const m = ball(0.2, hm, [v.x * 1.13, v.y * 1.1 + 0.05, v.z * 1.05], [0.62, 2.2 + rr(), 0.62]); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.add(new THREE.Vector3((rr() - 0.5) * 0.7, 0.1, 0)).normalize()); } break;
    case 'spiky': cap(-0.44, 0.52); for (let i = 0; i < 20; i++) { const a = (i / 20) * Math.PI * 2 * 2.6, e = 0.12 + (i / 20) * 0.95, v = new THREE.Vector3(Math.sin(e) * Math.cos(a), Math.cos(e), Math.sin(e) * Math.sin(a) + 0.1); const m = put(new THREE.ConeGeometry(0.2, 0.62, 8), hm, [v.x * 1.12, v.y * 1.16, v.z * 0.95]); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.add(new THREE.Vector3(0.25, 0.35, 0.2)).normalize()); } break;
    case 'bald': break;
  }
  // 鬍子
  if (o.beard === 'stubble') for (let i = 0; i < 9; i++) put(new THREE.SphereGeometry(1.008 + i * 0.0012, 40, 20, 0, Math.PI * 2, Math.PI * (0.575 + i * 0.013), Math.PI * (0.425 - i * 0.013)), mat(o.hairColor ?? '#333', { transparent: true, opacity: 0.075, depthWrite: false }), [0, 0, 0], [0.93, 1.04, 0.945]);
  if (o.beard === 'full') { for (let i = 0; i < 15; i++) { const a = -1.35 + (i / 14) * 2.7; ball(0.27, hm, [Math.sin(a) * 0.8, -0.42 - Math.cos(a) * 0.42, Math.cos(a) * 0.52 + 0.2], [1, 1.1, 1]); } for (const s of [-1, 1]) ball(0.17, hm, [s * 0.16, -0.27, 0.92], [1.35, 0.55, 0.6], [0, 0, s * -0.3]); }
  if (o.beard === 'mustache') for (const s of [-1, 1]) ball(0.19, hm, [s * 0.18, -0.28, 0.9], [1.4, 0.62, 0.6], [0, 0, s * -0.28]);
  if (o.beard === 'goatee') { ball(0.17, hm, [0, -0.72, 0.68], [1, 1.1, 0.8]); for (const s of [-1, 1]) ball(0.12, hm, [s * 0.14, -0.28, 0.9], [1.5, 0.45, 0.6], [0, 0, s * -0.25]); }
  if (o.beard === 'long') { put(new THREE.ConeGeometry(0.3, 1.5, 18), hm, [0, -1.42, 0.78], [1, 1, 0.6], [Math.PI - 0.12, 0, 0]); for (const s of [-1, 1]) limb([s * 0.12, -0.28, 0.92], [s * 0.42, -0.78, 0.8], 0.045, hm); }
  // 眼鏡
  if (o.glasses) {
    const fm = mat(o.glasses === 'round' ? '#2a2a2e' : '#1b1b20', { roughness: 0.3, metalness: 0.4 }), sq = o.glasses !== 'round';
    for (const s of [-1, 1]) {
      const ring = new THREE.TorusGeometry(sq ? 0.35 : 0.265, 0.032, 10, sq ? 4 : 40);
      if (sq) ring.rotateZ(Math.PI / 4);
      put(ring, fm, [s * 0.345, eyeY, 0.96], [1.06, sq ? 0.84 : 1, 1], [0, s * 0.12, 0]);
      if (o.glasses === 'shades') box(0.46, 0.34, 0.04, dark, [s * 0.345, eyeY, 0.96], [0, s * 0.12, 0], 0.08);
      limb([s * 0.62, eyeY + 0.03, 0.88], [s * 0.93, eyeY + 0.06, 0.05], 0.022, fm);
    }
    limb([-0.08, eyeY + 0.03, 1.0], [0.08, eyeY + 0.03, 1.0], 0.022, fm);
  }

  // 帽子
  switch (o.hat) {
    case 'bicorne': { const m = mat('#17181f'); ball(1, m, [0, 0.98, 0.1], [1.75, 0.62, 0.52]); for (const s of [-1, 1]) ball(0.4, m, [s * 1.35, 0.86, 0.1], [1.1, 0.75, 0.8]); put(new THREE.TorusGeometry(1.2, 0.045, 10, 60, Math.PI), gold, [0, 0.9, 0.42], [1.28, 0.56, 1]); ball(0.2, mat('#c8323a'), [0, 1.12, 0.6], [1, 1, 0.4]); ball(0.11, white, [0, 1.12, 0.68], [1, 1, 0.4]); break; }
    case 'scholar': { const m = mat('#2f5a58'); put(new THREE.CylinderGeometry(0.62, 0.78, 0.72, 30), m, [0, 1.12, -0.05]); put(new THREE.TorusGeometry(0.8, 0.07, 10, 40), gold, [0, 0.8, -0.03], [1, 1, 1], [Math.PI / 2 - 0.05, 0, 0]); break; }
    case 'hardhat': { const m = mat('#ffd23d', { roughness: 0.35 }); put(new THREE.SphereGeometry(1.2, 36, 20, 0, Math.PI * 2, 0, Math.PI * 0.5), m, [0, 0.3, -0.02], [0.96, 0.95, 0.98]); put(new THREE.CylinderGeometry(1.25, 1.28, 0.08, 40), m, [0, 0.33, 0.14], [0.98, 1, 1.05]); box(0.22, 0.3, 2, m, [0, 1.25, -0.05], [0, 0, 0], 0.1); break; }
    case 'straw': { const m = mat('#e2bd62'); put(new THREE.CylinderGeometry(1.75, 1.85, 0.07, 44), m, [0, 0.66, -0.05], [1, 1, 0.95], [0.1, 0, 0]); put(new THREE.SphereGeometry(0.98, 30, 18, 0, Math.PI * 2, 0, Math.PI * 0.5), m, [0, 0.68, -0.05], [1, 0.8, 1]); put(new THREE.TorusGeometry(0.98, 0.075, 10, 40), mat('#35557d'), [0, 0.78, -0.04], [1, 1, 1], [Math.PI / 2, 0, 0]); break; }
    case 'headset': { const m = mat('#2b2f3a', { roughness: 0.4 }); put(new THREE.TorusGeometry(1.13, 0.06, 12, 44, Math.PI), m, [0, 0.05, 0]); for (const s of [-1, 1]) ball(0.27, m, [s * 1.04, -0.03, 0], [0.55, 1, 1]); limb([-1.02, -0.2, 0.15], [-0.38, -0.6, 0.98], 0.03, m); ball(0.085, m, [-0.34, -0.6, 1]); break; }
    case 'ninja': { const m = mat('#1c2732'); put(new THREE.SphereGeometry(1.12, 36, 24), m, [0, 0.02, -0.12], [0.97, 1.05, 0.96]); ball(1, m, [0, -0.52, 0.12], [0.95, 0.52, 0.93]); box(1.75, 0.28, 0.2, mat('#3fa36b'), [0, 0.55, 0.83], [0, 0, 0], 0.08); for (const s of [-1, 1]) { ball(0.36, skin, [s * 0.33, 0.1, 0.72], [1.1, 0.72, 0.6]); ball(0.115, dark, [s * 0.34, 0.09, 0.93], [0.85, 1.1, 0.4]); ball(0.034, white, [s * 0.34 + 0.035, 0.14, 0.985]); } break; }
    case 'helmet': { // 馬其頓頭盔：金色盔體、護頰與紅色馬鬃
      const m = mat('#d9a441', { metalness: 0.75, roughness: 0.32 }), red = mat('#c8323a', { roughness: 0.9 });
      put(new THREE.SphereGeometry(1.2, 36, 20, 0, Math.PI * 2, 0, Math.PI * 0.5), m, [0, 0.3, -0.04], [0.95, 0.98, 0.98]); put(new THREE.TorusGeometry(1.15, 0.07, 10, 48), m, [0, 0.33, -0.03], [0.98, 1, 1], [Math.PI / 2, 0, 0]);
      for (const s of [-1, 1]) box(0.16, 0.95, 0.55, m, [s * 0.98, -0.12, 0.28], [0, s * -0.25, 0], 0.07);
      for (let i = 0; i < 15; i++) { const a = 0.35 + (i / 14) * 2.35; ball(0.23, red, [0, 0.35 + Math.sin(a) * 1.36, Math.cos(a) * 1.25 - 0.05], [0.55, 1.25, 1], [Math.PI / 2 - a, 0, 0]); } break; }
    case 'navigator': { const m = mat('#3a2320', { roughness: 0.85 }); ball(1, m, [0, 0.88, -0.05], [1.05, 0.72, 1.02]); put(new THREE.TorusGeometry(1.16, 0.2, 14, 44), m, [0, 0.72, 0], [1.06, 1, 1.1], [Math.PI / 2 - 0.12, 0, 0]); put(new THREE.TorusGeometry(1.05, 0.05, 10, 44), gold, [0, 0.95, 0], [1, 1, 1], [Math.PI / 2 - 0.12, 0, 0]); for (let i = 0; i < 6; i++) ball(0.2, white, [0.85 + i * 0.09, 1.02 + i * 0.13, 0.3 - i * 0.12], [0.55, 1.2, 0.35], [0, 0, -0.55]); break; }
    case 'crown': { // 鳳冠：金冠、紅寶石與垂珠
      put(new THREE.CylinderGeometry(0.98, 0.86, 0.4, 36), gold, [0, 0.98, 0]); for (let i = 0; i < 7; i++) { const a = -1.05 + i * 0.35; put(new THREE.ConeGeometry(0.17, 0.55 - Math.abs(i - 3) * 0.07, 6), gold, [Math.sin(a) * 0.92, 1.36 - Math.abs(i - 3) * 0.03, Math.cos(a) * 0.9]); }
      const ruby = mat('#d4263a', { roughness: 0.2 }); ball(0.16, ruby, [0, 0.98, 0.94], [1, 1.1, 0.6]); for (const s of [-1, 1]) { ball(0.1, mat('#3fa37a', { roughness: 0.2 }), [s * 0.45, 0.98, 0.84], [1, 1, 0.6]); for (let i = 0; i < 6; i++) ball(0.07, i === 5 ? ruby : white, [s * 1.02, 0.72 - i * 0.19, 0.32]); }
      break; }
    case 'guan': { put(new THREE.TorusGeometry(1.0, 0.075, 10, 44), accent, [0, 0.55, -0.02], [0.98, 1.02, 1], [Math.PI / 2 - 0.12, 0, 0]); put(new THREE.CylinderGeometry(0.33, 0.42, 0.4, 24), gold, [0, 1.36, -0.15]); limb([-0.62, 1.38, -0.15], [0.62, 1.38, -0.15], 0.045, gold); ball(0.09, mat('#3fa37a', { roughness: 0.2 }), [0, 1.36, 0.24], [1, 1.2, 0.6]); break; }
    case 'nurse': { put(new THREE.SphereGeometry(1.15, 36, 22, 0, Math.PI * 2, 0, Math.PI * 0.5), white, [0, 0.12, -0.12], [0.98, 1.06, 0.98], [-0.62, 0, 0]); for (let i = 0; i < 17; i++) { const a = -0.15 + (i / 16) * (Math.PI + 0.3); ball(0.13, white, [Math.cos(a) * 1.02, 0.3 + Math.sin(a) * 0.74, 0.52 - Math.sin(a) * 0.08], [1, 1, 0.8]); } break; }
    case 'beret': { const m = mat('#a03a4a'); ball(1, m, [0.16, 0.86, -0.05], [1.18, 0.42, 1.1], [0, 0, -0.18]); limb([0.3, 1.25, -0.05], [0.36, 1.42, -0.05], 0.05, m); break; }
  }

  // 姿勢與道具：右手在畫面左側
  const sleeve = o.top === 'vest' ? accent : cloth, hand = (p: V3, s: V3 = [1, 1, 1]) => ball(0.26, skin, p, s), finger = (a: V3, b: V3, r = 0.078) => limb(a, b, r, skin);
  switch (o.pose) {
    case 'chin': // 手撐下巴：虎口托住下巴，拇指與食指分別貼著兩側臉頰
      limb([1.5, -2.95, 0.7], [0.62, -1.68, 1.18], 0.31, sleeve);
      put(new THREE.TorusGeometry(0.28, 0.065, 12, 30), sleeve, [0.58, -1.62, 1.2], [1, 1, 1], [1.05, -0.4, 0.35]);
      hand([0.31, -1.19, 1.14], [1.08, 1, 0.8]);
      limb([0.34, -1.1, 1.16], [0.5, -0.78, 1.0], 0.09, skin); limb([0.5, -0.78, 1.0], [0.62, -0.42, 0.82], 0.078, skin); // 食指兩節
      limb([0.14, -1.1, 1.16], [-0.18, -0.93, 0.98], 0.098, skin); limb([-0.18, -0.93, 0.98], [-0.38, -0.68, 0.84], 0.084, skin); // 拇指兩節
      for (let i = 0; i < 3; i++) { finger([0.54 - i * 0.03, -1.17 - i * 0.15, 1.3], [0.18 - i * 0.02, -1.11 - i * 0.15, 1.4], 0.082); }
      break;
    case 'point': limb([-1.5, -2.9, 0.3], [-1.25, -1.55, 0.85], 0.3, sleeve); hand([-1.2, -1.22, 0.92]); finger([-1.17, -1.05, 0.95], [-1.12, -0.42, 0.95], 0.085); for (let i = 0; i < 3; i++) finger([-1.05 + i * 0.02, -1.12 - i * 0.12, 1.12], [-1.32, -1.1 - i * 0.12, 1.14], 0.075); break;
    case 'phone': { limb([-1.55, -2.8, 0.2], [-1.2, -0.95, 0.5], 0.29, sleeve); hand([-1.12, -0.5, 0.48]); const m = mat('#20242e', { roughness: 0.35 }); limb([-1.02, 0.28, 0.35], [-0.92, -0.62, 0.62], 0.11, m); ball(0.19, m, [-1.02, 0.22, 0.36]); ball(0.19, m, [-0.88, -0.6, 0.68]); break; }
    case 'fan': { limb([-1.4, -3, 0.5], [-0.95, -2.05, 1.1], 0.3, sleeve); hand([-0.9, -1.85, 1.2]); limb([-0.9, -1.9, 1.25], [-0.86, -1.5, 1.25], 0.05, mat('#6b4a2a')); const f = mat('#fbf8ef'); for (let i = 0; i < 9; i++) { const a = -0.95 + i * 0.24; put(new THREE.SphereGeometry(0.5, 16, 12), f, [-0.86 + Math.sin(a) * 0.5, -1.5 + Math.cos(a) * 0.5, 1.26 + (i % 2) * 0.03], [0.3, 1, 0.12], [0, 0, -a]); } ball(0.15, mat('#35706c'), [-0.86, -1.42, 1.34], [1, 1, 0.4]); break; }
    case 'apple': { const r = mat('#d8362e', { roughness: 0.25 }); ball(0.36, r, [0.06, 1.42, 0.12], [1, 0.92, 1]); limb([0.06, 1.7, 0.12], [0.12, 1.9, 0.12], 0.03, mat('#5b3a1e')); ball(0.13, mat('#5fae45'), [0.26, 1.84, 0.12], [1.3, 0.5, 0.4], [0, 0, 0.4]); break; }
    case 'brush': { limb([-1.5, -2.95, 0.4], [-1.1, -1.75, 1], 0.3, sleeve); hand([-1.05, -1.48, 1.08]); limb([-1.18, -1.75, 1.2], [-0.72, -0.62, 1.12], 0.045, mat('#8a5a2e')); ball(0.1, mat('#ffd23d'), [-0.67, -0.5, 1.1], [0.8, 1.7, 0.8], [0, 0, -0.38]); const p = mat('#b9834a'); put(new THREE.CylinderGeometry(0.72, 0.72, 0.07, 36), p, [0.95, -2.2, 1], [1, 1, 0.8], [1.1, 0, -0.25]); ['#e8483a', '#ffd23d', '#3f7fd0', '#4fae5a', '#f5f5f0'].forEach((c, i) => ball(0.13, mat(c), [0.62 + (i % 3) * 0.33, -1.98 - Math.floor(i / 3) * 0.34, 1.2 + Math.floor(i / 3) * 0.05], [1, 0.8, 0.5])); break; }
    case 'fist': limb([1.45, -2.9, 0.35], [0.42, -2.3, 1.02], 0.3, sleeve); hand([0.2, -2.22, 1.08], [1.05, 0.85, 0.8]); for (let i = 0; i < 4; i++) ball(0.09, skin, [0.05, -2.06 - i * 0.12, 1.24]); break;
    case 'cup': { limb([-1.45, -2.95, 0.45], [-0.95, -1.95, 1.05], 0.3, sleeve); hand([-0.92, -1.7, 1.12]); const m = mat('#f6f2ea', { roughness: 0.3 }); put(new THREE.CylinderGeometry(0.27, 0.21, 0.46, 28), m, [-0.68, -1.5, 1.3]); put(new THREE.CylinderGeometry(0.235, 0.235, 0.02, 28), mat('#5a3420'), [-0.68, -1.265, 1.3]); const st = mat('#ffffff', { transparent: true, opacity: 0.35 }); for (let i = 0; i < 3; i++) ball(0.07 + i * 0.03, st, [-0.7 + (i % 2) * 0.1, -1.02 + i * 0.24, 1.3]); break; }
    case 'stamp': { limb([-1.45, -2.9, 0.45], [-0.95, -1.8, 1.05], 0.3, sleeve); hand([-0.9, -1.5, 1.12]); const m = mat('#8a4a2a'); ball(0.17, m, [-0.9, -1.12, 1.18]); limb([-0.9, -1.2, 1.18], [-0.9, -1.75, 1.18], 0.09, m); box(0.52, 0.2, 0.36, mat('#c8323a'), [-0.9, -1.9, 1.2]); break; }
    case 'sheet': { hand([-0.95, -1.95, 1.15]); hand([0.95, -1.95, 1.15]); box(1.8, 1.05, 0.05, white, [0, -1.95, 1.28], [-0.12, 0, 0], 0.03); const l = mat('#3fa36b'), l2 = mat('#c9d8d0'); box(1.72, 0.17, 0.03, l, [0, -1.54, 1.35], [-0.12, 0, 0], 0.01); for (let i = 0; i < 3; i++) box(1.7, 0.02, 0.03, l2, [0, -1.78 - i * 0.2, 1.33 - i * 0.02], [-0.12, 0, 0], 0.005); for (let i = 0; i < 3; i++) box(0.02, 0.85, 0.03, l2, [-0.42 + i * 0.42, -1.98, 1.33], [-0.12, 0, 0], 0.005); break; }
    case 'calc': { limb([-1.45, -2.95, 0.45], [-0.95, -2, 1.05], 0.3, sleeve); hand([-0.95, -1.78, 1.12]); box(0.72, 1, 0.14, mat('#30364a'), [-0.62, -1.62, 1.3], [-0.1, 0.1, 0.12]); box(0.56, 0.2, 0.04, mat('#b9e6b0'), [-0.66, -1.3, 1.41], [-0.1, 0.1, 0.12], 0.02); for (let i = 0; i < 9; i++) ball(0.062, i === 8 ? mat('#f0803a') : white, [-0.81 + (i % 3) * 0.19 + Math.floor(i / 3) * 0.02, -1.54 - Math.floor(i / 3) * 0.18, 1.4], [1, 1, 0.5]); break; }
    case 'laptop': { box(1.9, 1.15, 0.08, mat('#c9ced8', { metalness: 0.5, roughness: 0.35 }), [0, -2.12, 1.15], [-0.22, 0, 0], 0.07); ball(0.13, white, [0, -2.08, 1.22], [1, 1, 0.3]); hand([-0.95, -2.35, 1.2], [0.9, 0.7, 0.7]); hand([0.95, -2.35, 1.2], [0.9, 0.7, 0.7]); break; }
    case 'megaphone': { limb([-1.5, -2.8, 0.3], [-1.05, -1.25, 0.9], 0.29, sleeve); hand([-0.98, -0.95, 0.98]); put(new THREE.CylinderGeometry(0.52, 0.13, 1.05, 30, 1, true), mat('#f4f4f0', { side: THREE.DoubleSide }), [-0.72, -0.62, 1.35], [1, 1, 1], [0.9, 0, 0.62]); break; }
    case 'sword': { limb([-1.5, -2.9, 0.35], [-1.12, -1.95, 1], 0.27, skin); hand([-1.08, -1.72, 1.08]); box(0.17, 2, 0.06, mat('#dfe6ee', { metalness: 0.7, roughness: 0.25 }), [-1.08, -0.42, 1.12], [0, 0, 0.06], 0.03); box(0.62, 0.13, 0.16, gold, [-1.08, -1.42, 1.12], [0, 0, 0.06]); limb([-1.08, -1.5, 1.12], [-1.07, -1.98, 1.12], 0.065, mat('#5b3a1e')); break; }
    case 'scope': { limb([-1.5, -2.9, 0.4], [-1.05, -1.75, 1.05], 0.3, sleeve); hand([-0.98, -1.48, 1.15]); const m = mat('#b5792e', { metalness: 0.6, roughness: 0.35 }); limb([-0.42, -1.75, 1.35], [-0.86, -1.36, 1.3], 0.12, m); limb([-0.84, -1.38, 1.3], [-1.2, -1.04, 1.24], 0.17, m); ball(0.19, gold, [-1.26, -0.98, 1.23], [1, 1, 1]); break; }
    case 'coin': { limb([-1.45, -2.95, 0.45], [-0.95, -1.95, 1.05], 0.3, sleeve); hand([-0.92, -1.72, 1.12]); put(new THREE.CylinderGeometry(0.46, 0.46, 0.1, 40), gold, [-0.78, -1.2, 1.25], [1, 1, 1], [Math.PI / 2, 0, 0.1]); put(new THREE.TorusGeometry(0.4, 0.045, 10, 40), mat('#c98f2a', { metalness: 0.6, roughness: 0.35 }), [-0.78, -1.2, 1.31]); box(0.2, 0.2, 0.05, mat('#7a4a12'), [-0.78, -1.2, 1.32], [0, 0, 0.1], 0.02); for (let i = 0; i < 4; i++) put(new THREE.CylinderGeometry(0.3, 0.3, 0.1, 30), gold, [0.95 + (i % 2) * 0.03, -2.5 + i * 0.12, 1.15]); break; }
    case 'scroll': { hand([-0.95, -1.95, 1.15]); hand([0.95, -1.95, 1.15]); box(1.65, 0.86, 0.05, mat('#f6e7b8'), [0, -1.98, 1.28], [-0.12, 0, 0], 0.03); for (const s of [-1, 1]) { limb([s * 0.86, -1.5, 1.34], [s * 0.86, -2.46, 1.24], 0.085, mat('#8a2a2a')); for (const y of [-1.42, -2.54]) ball(0.11, gold, [s * 0.86, y, 1.3]); } const ink = mat('#3a2a22'); for (let i = 0; i < 4; i++) box(0.05, 0.5 - (i % 2) * 0.12, 0.03, ink, [-0.42 + i * 0.24, -1.94, 1.34], [-0.12, 0, 0], 0.01); box(0.24, 0.24, 0.03, mat('#c8323a'), [0.55, -2.16, 1.33], [-0.12, 0, 0], 0.02); break; }
    case 'clasp': { for (const s of [-1, 1]) limb([s * 1.5, -2.85, 0.35], [s * 0.42, -1.95, 1.12], 0.31, sleeve); hand([-0.08, -1.74, 1.3], [1.15, 1.05, 0.9]); hand([0.16, -1.72, 1.2], [1, 1.15, 0.9]); for (let i = 0; i < 4; i++) finger([0.24, -1.6 - i * 0.12, 1.42], [-0.16, -1.58 - i * 0.12, 1.5], 0.075); break; }
    case 'lamp': { limb([-1.5, -2.85, 0.35], [-1.12, -1.6, 1], 0.29, sleeve); hand([-1.08, -1.34, 1.06]); const brass = mat('#b98a3a', { metalness: 0.65, roughness: 0.35 }); put(new THREE.TorusGeometry(0.2, 0.03, 8, 26), brass, [-1.08, -1.56, 1.22]); put(new THREE.ConeGeometry(0.36, 0.26, 20), brass, [-1.08, -1.82, 1.22]); put(new THREE.CylinderGeometry(0.27, 0.27, 0.56, 24), mat('#ffd76a', { emissive: '#ffa928', emissiveIntensity: 0.75 }), [-1.08, -2.2, 1.22]); put(new THREE.CylinderGeometry(0.34, 0.36, 0.12, 24), brass, [-1.08, -2.52, 1.22]); break; }
    case 'quill': { limb([-1.45, -2.95, 0.45], [-0.98, -1.9, 1.05], 0.3, sleeve); hand([-0.94, -1.66, 1.14]); limb([-0.78, -1.95, 1.32], [-1.14, -0.72, 1.2], 0.03, mat('#e8dcc0')); for (let i = 0; i < 9; i++) ball(0.2 - Math.abs(i - 3) * 0.012, white, [-1.0 - i * 0.042, -1.2 + i * 0.145, 1.2], [0.85, 0.75, 0.22], [0, 0, 0.75]); break; }
    case 'flask': { limb([-1.45, -2.95, 0.45], [-0.95, -1.95, 1.05], 0.3, sleeve); hand([-0.9, -1.68, 1.12]); const glass = mat('#c8fff0', { transparent: true, opacity: 0.42, roughness: 0.1 }), glow = mat('#2fd17c', { emissive: '#18b862', emissiveIntensity: 0.55 }); put(new THREE.ConeGeometry(0.44, 0.72, 28), glass, [-0.72, -1.42, 1.28]); put(new THREE.CylinderGeometry(0.13, 0.15, 0.4, 20), glass, [-0.72, -0.98, 1.28]); put(new THREE.CylinderGeometry(0.24, 0.38, 0.34, 28), glow, [-0.72, -1.6, 1.28]); for (let i = 0; i < 3; i++) ball(0.06, glow, [-0.62 - i * 0.09, -0.62 + i * 0.2, 1.28]); break; }
    case 'whisper': limb([-1.45, -2.8, 0.35], [-0.85, -1.15, 1], 0.29, sleeve); hand([-0.62, -0.72, 1.08], [0.7, 1.05, 0.55]); for (let i = 0; i < 4; i++) finger([-0.7 + i * 0.02, -0.56 - i * 0.12, 1.12], [-0.3, -0.42 - i * 0.13, 1.2], 0.072); break;
    case 'moon': { const m = mat('#ffe9a8', { emissive: '#ffdf8a', emissiveIntensity: 0.6 }); put(new THREE.TorusGeometry(0.34, 0.13, 14, 30, Math.PI * 1.15), m, [1.25, 1.1, -0.4], [1, 1, 0.5], [0, 0, -0.9]); for (const [x, y] of [[-1.4, 1.2], [-1.15, 0.35], [1.5, 0.1]] as const) ball(0.05, m, [x, y, -0.3]); break; }
    case 'chair': { const m = mat('#e0a24a'); box(1, 0.14, 0.8, m, [-1.15, -1.15, 0.5], [0.2, 0.3, -0.35]); box(1, 0.9, 0.12, m, [-0.98, -0.62, 0.15], [0.2, 0.3, -0.35]); for (const [x, z] of [[-1.5, 0.8], [-0.85, 0.95]] as const) limb([x, -1.2, z], [x - 0.3, -2, z + 0.1], 0.05, mat('#7a7f88', { metalness: 0.6 })); limb([-1.5, -2.9, 0.3], [-1.2, -1.7, 0.8], 0.3, sleeve); hand([-1.12, -1.4, 0.85]); break; }
    case 'bag': { limb([-1.45, -2.9, 0.4], [-1, -2, 1], 0.3, sleeve); hand([-0.98, -1.75, 1.1]); const m = mat('#e8d9b8'); box(0.95, 0.85, 0.4, m, [-0.72, -2.25, 1.35], [0, 0.15, 0.05], 0.06); for (const [x, c] of [[-0.95, '#5fae45'], [-0.7, '#e8483a'], [-0.48, '#f0a03a']] as const) ball(0.2, mat(c), [x, -1.75, 1.35]); break; }
  }
  return { g, trash, chest };

  function cat() {
    const [f1, f2, f3] = o.fur ?? ['#f0983e', '#fff1dc', '#c86a1e'], fur = mat(f1), light = mat(f2), stripe = mat(f3), pink = mat('#f08a8a');
    ball(1.12, fur, [0, -0.1, 0], [1.08, 0.94, 0.95]);
    for (const s of [-1, 1]) {
      put(new THREE.ConeGeometry(0.42, 0.75, 4), fur, [s * 0.72, 0.92, -0.05], [1, 1, 0.6], [0, Math.PI / 4, s * -0.32]); put(new THREE.ConeGeometry(0.24, 0.45, 4), pink, [s * 0.71, 0.88, 0.14], [1, 1, 0.4], [0, Math.PI / 4, s * -0.32]);
      ball(0.24, light, [s * 0.2, -0.42, 0.95], [1.05, 0.8, 0.6]); ball(0.2, mat('#7fb84a', { roughness: 0.2 }), [s * 0.44, 0.06, 0.9], [1, 0.95, 0.5]); ball(0.16, dark, [s * 0.44, 0.06, 0.97], [0.42, 1.05, 0.4]); ball(0.036, white, [s * 0.44 + 0.05, 0.14, 1.04]);
      box(0.56, 0.12, 0.1, fur, [s * 0.44, 0.24, 0.96], [0, 0, s * 0.18]); // 半瞇的主管眼神
      for (let i = 0; i < 3; i++) { limb([s * 0.42, -0.36 - i * 0.09, 1.02], [s * 1.35, -0.22 - i * 0.2, 0.85], 0.012, white); }
      ball(0.32, fur, [s * 0.5, -2.5, 1.02], [1, 0.8, 0.9]);
    }
    for (let i = 0; i < 3; i++) box(0.13, 0.36 - Math.abs(i - 1) * -0.06, 0.1, stripe, [-0.24 + i * 0.24, 0.72, 0.68], [-0.7, 0, 0], 0.05);
    ball(0.09, pink, [0, -0.28, 1.1], [1.3, 0.85, 0.7]);
    put(new THREE.ConeGeometry(0.5, 1.2, 3), white, [0, -1.95, 0.75], [1, 1, 0.3], [Math.PI + 0.2, 0, 0]);
    box(0.22, 0.2, 0.14, accent, [0, -1.42, 0.86], [0, 0, Math.PI / 4]); put(new THREE.ConeGeometry(0.2, 0.95, 4), accent, [0, -1.95, 1.0], [1, 1, 0.35], [-0.12, 0, 0]);
    if (o.glasses) { // 秘書貓戴眼鏡
      const m = mat('#e6b04c', { metalness: 0.7, roughness: 0.3 });
      for (const s of [-1, 1]) { put(new THREE.TorusGeometry(0.33, 0.035, 10, 40), m, [s * 0.44, 0.06, 1.09], [1, 1, 1], [0, s * 0.1, 0]); limb([s * 0.76, 0.1, 1.04], [s * 1.14, 0.16, 0.3], 0.024, m); }
      limb([-0.12, 0.1, 1.12], [0.12, 0.1, 1.12], 0.024, m);
    }
  }
  function robot() {
    const shell = mat('#f4f7fb', { roughness: 0.25 }), joint = mat('#5b6a80', { metalness: 0.6, roughness: 0.35 }), face = mat('#0d1b30', { roughness: 0.15 }), light = mat('#38d6ff', { emissive: '#38d6ff', emissiveIntensity: 1.1 });
    put(new THREE.CylinderGeometry(0.24, 0.3, 0.6, 24), joint, [0, -1.22, -0.05]); put(new THREE.TorusGeometry(0.42, 0.09, 12, 36), light, [0, -1.44, 0], [1, 1, 1], [Math.PI / 2, 0, 0]);
    box(2, 1.72, 1.6, shell, [0, 0, 0], [0, 0, 0], 0.55); box(1.6, 1.06, 0.2, face, [0, -0.02, 0.76], [0, 0, 0], 0.3);
    for (const s of [-1, 1]) { put(new THREE.CapsuleGeometry(0.1, 0.16, 6, 14), light, [s * 0.38, 0.12, 0.88], [1, 1, 0.4]); put(new THREE.CylinderGeometry(0.34, 0.34, 0.2, 28), joint, [s * 1.05, 0, 0], [1, 1, 1], [0, 0, Math.PI / 2]); put(new THREE.CylinderGeometry(0.2, 0.2, 0.24, 24), light, [s * 1.07, 0, 0], [1, 1, 1], [0, 0, Math.PI / 2]); }
    put(new THREE.TorusGeometry(0.2, 0.035, 10, 28, Math.PI), light, [0, -0.2, 0.88], [1, 0.7, 0.5], [0, 0, Math.PI]);
    limb([0, 0.85, 0], [0, 1.25, 0], 0.045, joint); ball(0.14, light, [0, 1.36, 0]);
    const bow = mat('#d23f4c'); for (const s of [-1, 1]) put(new THREE.ConeGeometry(0.22, 0.42, 4), bow, [s * 0.24, -1.7, 0.84], [1, 1, 0.5], [0, 0, s * Math.PI / 2]); ball(0.11, bow, [0, -1.7, 0.9]); // 領結
    for (let i = 0; i < 2; i++) ball(0.07, light, [0, -2.1 - i * 0.3, 0.9 + i * 0.02]);
  }
}

/** 另外畫好的卡面：把 人才代號.webp 放進 web/src/cards/ 就會取代 3D 版，沒有的照舊。 */
const ART = Object.fromEntries(Object.entries(import.meta.glob<string>('./cards/*.webp', { eager: true, query: '?url', import: 'default' })).map(([path, url]) => [path.slice(8, -5), url]));

const cache = new Map<string, string>();
/** 拍一張卡面，回傳圖片網址；裝置不支援 3D 時回傳空字串。 */
export function render(key: string, look: Look) {
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  const r = getRenderer();
  if (!r) return '';
  const scene = new THREE.Scene(), { g, trash } = build(look), cam = new THREE.PerspectiveCamera(24, W / H, 0.1, 50);
  g.rotation.y = look.pose === 'chin' ? 0.1 : -0.12;
  scene.add(g, new THREE.HemisphereLight('#ffffff', '#8a7f8c', 1.25));
  const key1 = new THREE.DirectionalLight('#fff1dc', 2.5), rim = new THREE.DirectionalLight('#bcd4ff', 2.4), fill = new THREE.DirectionalLight('#ffffff', 0.5);
  key1.position.set(-4, 5, 6); rim.position.set(5, 3, -5); fill.position.set(4, 0, 6);
  scene.add(key1, rim, fill);
  cam.position.set(0, -0.35, 11.4);
  cam.lookAt(0, -0.72, 0);
  r.render(scene, cam);
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const x = c.getContext('2d')!, bg = x.createRadialGradient(W * 0.38, H * 0.3, 10, W * 0.5, H * 0.5, H * 0.78);
  bg.addColorStop(0, look.bg[0]);
  bg.addColorStop(1, look.bg[1]);
  x.fillStyle = bg;
  x.fillRect(0, 0, W, H);
  if (look.gray) x.filter = 'grayscale(1) contrast(1.12)';
  x.drawImage(r.domElement, 0, 0, W, H);
  for (const t of trash) t.dispose();
  const url = c.toDataURL('image/webp', 0.86);
  cache.set(key, url);
  return url;
}

const queue: (() => void)[] = [];
let running = false;
function pump() {
  const job = queue.shift();
  if (!job) return void (running = false);
  job();
  requestAnimationFrame(pump); // 一格畫面拍一張，避免一次卡住
}
function usePortrait(key: string | null, look: () => Look) {
  const [url, setUrl] = useState((key && cache.get(key)) ?? null);
  useEffect(() => {
    if (!key) return;
    if (cache.has(key)) return setUrl(cache.get(key)!);
    let on = true;
    queue.push(() => { if (on) setUrl(render(key, look())); });
    if (!running) { running = true; requestAnimationFrame(pump); }
    return () => { on = false; };
  }, [key]);
  return url;
}
export const useTalentFace = (id: string) => { const shot = usePortrait(ART[id] ? null : `t:${id}`, () => LOOKS[id]!); return ART[id] ?? shot; };
export const useAideFace = (id: AideId) => usePortrait(`a:${id}`, () => AIDE_LOOKS[id]);
/** 老闆：每位玩家長相不同，都穿金色西裝。 */
export const useBossFace = (userId: number) => usePortrait(`b:${userId}`, () => ({ ...plainLook(Math.imul(userId + 77, 2654435761) >>> 0), top: 'suit', cloth: '#d9a03a', accent: '#ffffff', mood: 'smile', bg: ['#f4c778', '#8a5218'] }));
export const usePersonFace = (companyId: number, id: number) => { const { seed } = personInfo(companyId, id); return usePortrait(`p:${seed}`, () => plainLook(seed)); };
