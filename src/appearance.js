import { createHash } from 'node:crypto';
import { z } from 'zod';
import { readWorkspaceFile } from './files.js';

export const appearancePresets = ['cream', 'lily-green', 'starry-blue', 'berry-pink', 'teal-coral', 'christmas-holly'];
const image = z.object({
  filePath: z.string().trim().min(1).max(4096).optional(),
  dataUrl: z.string().max(6 * 1024 * 1024).optional(),
}).strict().refine(v => (v.filePath !== undefined) !== (v.dataUrl !== undefined), 'Provide exactly one of filePath or dataUrl');
const inset = z.number().min(6).max(28);
export const appearanceInput = z.object({
  preset: z.enum(appearancePresets),
  custom: z.object({
    cover: image.optional(), paper: image.optional(),
    boxClosed: image.optional(), boxOpen: image.optional(),
    paperInsets: z.object({ top: inset, right: inset, bottom: inset, left: inset }).strict().optional(),
  }).strict().superRefine((v, ctx) => {
    if (!v.cover && !v.paper && !v.boxClosed) ctx.addIssue({code:'custom', message:'Custom appearance needs artwork'});
    if (Boolean(v.boxClosed) !== Boolean(v.boxOpen)) ctx.addIssue({code:'custom', message:'Provide both closed and open box images'});
    if (v.paperInsets && (!v.paper || v.paperInsets.left + v.paperInsets.right > 40 || v.paperInsets.top + v.paperInsets.bottom > 48)) ctx.addIssue({code:'custom', message:'Paper insets require a custom paper and sufficient reading space'});
  }).optional(),
}).strict();

function readImage(source, slot, filesDir) {
  const dataUrl = source.filePath !== undefined
    ? `data:image/png;base64,${readWorkspaceFile(filesDir, source.filePath, 4 * 1024 * 1024, ['.png']).bytes.toString('base64')}`
    : source.dataUrl;
  const match = /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
  if (!match) throw new Error('Appearance artwork must be an embedded PNG, not a URL, SVG or HTML');
  const bytes = Buffer.from(match[1], 'base64');
  if (bytes.length < 33 || bytes.length > 4 * 1024 * 1024 ||
      !bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) || bytes.subarray(12,16).toString() !== 'IHDR') throw new Error('Invalid PNG artwork or image exceeds 4 MiB');
  const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20), ratio = width / height;
  if (!width || !height || width > 4096 || height > 4096 || width * height > 12000000) throw new Error('Artwork dimensions are out of range');
  if (slot.startsWith('box') ? Math.abs(ratio - 1) > 0.01 : ratio < 0.6 || ratio > 0.85) throw new Error('Use square box images and portrait card images (width/height 0.6–0.85)');
  return { dataUrl, width, height };
}

export function prepareAppearance(input, filesDir) {
  const parsed = appearanceInput.parse(input);
  const result = { version: 1, preset: parsed.preset };
  if (parsed.custom) {
    result.custom = {};
    for (const slot of ['cover', 'paper', 'boxClosed', 'boxOpen']) {
      if (parsed.custom[slot]) result.custom[slot] = readImage(parsed.custom[slot], slot, filesDir);
    }
    if (parsed.custom.paper) result.custom.paperInsets = parsed.custom.paperInsets || {top:18,right:12,bottom:20,left:12};
    if (Buffer.byteLength(JSON.stringify(result)) > 12 * 1024 * 1024) throw new Error('Combined appearance exceeds 12 MiB');
  }
  result.revision = createHash('sha256').update(JSON.stringify(result)).digest('hex');
  return result;
}

export function appearanceSummary(value) {
  return { preset: value.preset, custom: Boolean(value.custom), assets: Object.keys(value.custom || {}).filter(k => k !== 'paperInsets'), revision: value.revision };
}
