import fsp from 'node:fs/promises';
import path from 'node:path';
import { defineTool, ensureDir, humanBytes, pathExists, runProcess } from './types';

const S = (props: Record<string, any>, required: string[] = []) => ({
  type: 'object' as const, properties: props, required, additionalProperties: false,
});
const pStr = (description: string, extra: Record<string, any> = {}) => ({ type: 'string', description, ...extra });
const pNum = (description: string) => ({ type: 'number', description });
const pBool = (description: string) => ({ type: 'boolean', description });

async function nativeImage(): Promise<any> {
  const e: any = await import('electron').catch(() => null);
  if (!e?.nativeImage) throw new Error('Image processing requires the AGwargon desktop app.');
  return e.nativeImage;
}

function ext(name: string) { return path.extname(name).slice(1).toLowerCase(); }

async function encode(image: any, dest: string): Promise<Buffer> {
  const e = ext(dest);
  if (e === 'jpg' || e === 'jpeg') return image.toJPEG(90);
  if (e === 'png') return image.toPNG();
  throw new Error(`Unsupported output format ".${e}". Use png or jpg.`);
}

export const mediaTools = [
  defineTool({
    name: 'media_image_info', category: 'Media', risk: 'safe',
    description: 'Read image dimensions, aspect ratio and file size. Supports PNG, JPEG, WebP and BMP.',
    params: S({ path: pStr('Image file') }, ['path']),
    async run(a, ctx) {
      const ni = await nativeImage();
      const file = ctx.resolvePath(a.path);
      const img = ni.createFromPath(file);
      if (img.isEmpty()) throw new Error('Could not read image (unsupported format or corrupt file)');
      const size = img.getSize();
      const st = await fsp.stat(file);
      return {
        path: file, width: size.width, height: size.height, aspect: +(size.width / size.height).toFixed(3),
        bytes: st.size, human: humanBytes(st.size), format: ext(file) || 'unknown',
      };
    },
  }),
  defineTool({
    name: 'media_image_resize', category: 'Media', risk: 'write',
    description: 'Resize an image to a width and/or height, optionally preserving aspect ratio, and save it as PNG or JPEG.',
    params: S({
      source: pStr('Input image'), destination: pStr('Output image (.png or .jpg)'),
      width: pNum('Target width'), height: pNum('Target height'),
      keepAspect: pBool('Preserve aspect ratio when only one dimension is given. Default true.'),
    }, ['source', 'destination']),
    async run(a, ctx) {
      const ni = await nativeImage();
      const src = ni.createFromPath(ctx.resolvePath(a.source));
      if (src.isEmpty()) throw new Error('Could not read source image');
      const size = src.getSize();
      let width = Number(a.width) || 0;
      let height = Number(a.height) || 0;
      if (!width && !height) throw new Error('Provide width and/or height');
      if (a.keepAspect !== false) {
        if (width && !height) height = Math.round((width / size.width) * size.height);
        else if (height && !width) width = Math.round((height / size.height) * size.width);
      }
      const resized = src.resize({ width: width || undefined, height: height || undefined, quality: 'best' });
      const dest = ctx.resolvePath(a.destination);
      const buf = await encode(resized, dest);
      await ensureDir(path.dirname(dest));
      await fsp.writeFile(dest, buf);
      return { path: dest, from: size, to: resized.getSize(), bytes: buf.length, human: humanBytes(buf.length) };
    },
  }),
  defineTool({
    name: 'media_image_crop', category: 'Media', risk: 'write',
    description: 'Crop a rectangle out of an image and save the result.',
    params: S({ source: pStr('Input image'), destination: pStr('Output image'), x: pNum('Left offset'), y: pNum('Top offset'), width: pNum('Crop width'), height: pNum('Crop height') }, ['source', 'destination', 'x', 'y', 'width', 'height']),
    async run(a, ctx) {
      const ni = await nativeImage();
      const src = ni.createFromPath(ctx.resolvePath(a.source));
      if (src.isEmpty()) throw new Error('Could not read source image');
      const size = src.getSize();
      const x = Math.max(0, Math.min(Number(a.x) || 0, size.width - 1));
      const y = Math.max(0, Math.min(Number(a.y) || 0, size.height - 1));
      const width = Math.max(1, Math.min(Number(a.width) || size.width, size.width - x));
      const height = Math.max(1, Math.min(Number(a.height) || size.height, size.height - y));
      const cropped = src.crop({ x, y, width, height });
      const dest = ctx.resolvePath(a.destination);
      const buf = await encode(cropped, dest);
      await ensureDir(path.dirname(dest));
      await fsp.writeFile(dest, buf);
      return { path: dest, crop: { x, y, width, height }, bytes: buf.length };
    },
  }),
  defineTool({
    name: 'media_image_convert', category: 'Media', risk: 'write',
    description: 'Convert an image between PNG and JPEG.',
    params: S({ source: pStr('Input image'), destination: pStr('Output image') }, ['source', 'destination']),
    async run(a, ctx) {
      const ni = await nativeImage();
      const src = ni.createFromPath(ctx.resolvePath(a.source));
      if (src.isEmpty()) throw new Error('Could not read source image');
      const dest = ctx.resolvePath(a.destination);
      const buf = await encode(src, dest);
      await ensureDir(path.dirname(dest));
      await fsp.writeFile(dest, buf);
      return { path: dest, bytes: buf.length, human: humanBytes(buf.length), format: ext(dest) };
    },
  }),
  defineTool({
    name: 'media_image_placeholder', category: 'Media', risk: 'write',
    description: 'Generate a solid-colour or vertical-gradient PNG image, useful for placeholders and mockups.',
    params: S({ destination: pStr('Output .png'), width: pNum('Width, default 800'), height: pNum('Height, default 600'), color: pStr('Hex colour like #52b37d'), color2: pStr('Second hex colour for a vertical gradient') }, ['destination']),
    async run(a, ctx) {
      const ni = await nativeImage();
      const width = Math.min(Math.max(Number(a.width) || 800, 1), 6000);
      const height = Math.min(Math.max(Number(a.height) || 600, 1), 6000);
      const parse = (hex: string, fallback: [number, number, number]) => {
        const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
        if (!m) return fallback;
        const n = parseInt(m[1], 16);
        return [(n >> 16) & 255, (n >> 8) & 255, n & 255] as [number, number, number];
      };
      const c1 = parse(String(a.color || '#1b1f26'), [27, 31, 38]);
      const c2 = a.color2 ? parse(String(a.color2), c1) : c1;
      const buf = Buffer.alloc(width * height * 4);
      for (let y = 0; y < height; y++) {
        const t = height > 1 ? y / (height - 1) : 0;
        const r = Math.round(c1[0] + (c2[0] - c1[0]) * t);
        const g = Math.round(c1[1] + (c2[1] - c1[1]) * t);
        const b = Math.round(c1[2] + (c2[2] - c1[2]) * t);
        for (let x = 0; x < width; x++) {
          const i = (y * width + x) * 4;
          buf[i] = b; buf[i + 1] = g; buf[i + 2] = r; buf[i + 3] = 255;
        }
      }
      const image = ni.createFromBitmap(buf, { width, height });
      const png = image.toPNG();
      const dest = ctx.resolvePath(a.destination);
      await ensureDir(path.dirname(dest));
      await fsp.writeFile(dest, png);
      return { path: dest, width, height, bytes: png.length, human: humanBytes(png.length) };
    },
  }),
  defineTool({
    name: 'media_image_data_uri', category: 'Media', risk: 'safe',
    description: 'Return a data URI and base64 payload for an image, for embedding in HTML or CSS.',
    params: S({ path: pStr('Image file'), maxBytes: pNum('Refuse files larger than this. Default 8MB.') }, ['path']),
    async run(a, ctx) {
      const file = ctx.resolvePath(a.path);
      const st = await fsp.stat(file);
      const max = Number(a.maxBytes) || 8 * 1024 * 1024;
      if (st.size > max) throw new Error(`Image is ${humanBytes(st.size)}, over the ${humanBytes(max)} limit`);
      const buf = await fsp.readFile(file);
      const mime = ext(file) === 'jpg' || ext(file) === 'jpeg' ? 'image/jpeg' : ext(file) === 'webp' ? 'image/webp' : ext(file) === 'gif' ? 'image/gif' : 'image/png';
      const dataUri = `data:${mime};base64,${buf.toString('base64')}`;
      return { path: file, mime, bytes: st.size, dataUri: dataUri.length > 100000 ? `${dataUri.slice(0, 100000)}…` : dataUri, base64: buf.toString('base64') };
    },
  }),
  defineTool({
    name: 'media_thumbnail', category: 'Media', risk: 'write',
    description: 'Create a square thumbnail (default 320px) cropped from the centre of an image.',
    params: S({ source: pStr('Input image'), destination: pStr('Output .png'), size: pNum('Edge length, default 320') }, ['source', 'destination']),
    async run(a, ctx) {
      const ni = await nativeImage();
      const src = ni.createFromPath(ctx.resolvePath(a.source));
      if (src.isEmpty()) throw new Error('Could not read source image');
      const size = Math.min(Math.max(Number(a.size) || 320, 16), 2048);
      const s = src.getSize();
      const edge = Math.min(s.width, s.height);
      const cropped = src.crop({ x: Math.round((s.width - edge) / 2), y: Math.round((s.height - edge) / 2), width: edge, height: edge });
      const resized = cropped.resize({ width: size, height: size, quality: 'best' });
      const dest = ctx.resolvePath(a.destination);
      const png = resized.toPNG();
      await ensureDir(path.dirname(dest));
      await fsp.writeFile(dest, png);
      return { path: dest, size, bytes: png.length, human: humanBytes(png.length) };
    },
  }),
  defineTool({
    name: 'media_ffmpeg', category: 'Media', risk: 'write',
    description: 'Run ffmpeg to convert, trim, compress or extract audio/video. Provide raw ffmpeg arguments or a preset operation.',
    params: S({ input: pStr('Input media file'), output: pStr('Output file'), operation: pStr('Preset: convert | trim | extract_audio | compress_video | gif'), start: pStr('Trim start, e.g. 00:00:05'), duration: pStr('Trim duration, e.g. 10'), args: pStr('Extra raw ffmpeg arguments') }, ['input', 'output']),
    async run(a, ctx) {
      const input = ctx.resolvePath(a.input);
      const output = ctx.resolvePath(a.output);
      if (!await pathExists(input)) throw new Error(`Input not found: ${input}`);
      const probe = await runProcess('ffmpeg', ['-version']);
      if (probe.code !== 0) throw new Error('ffmpeg is not installed or not on PATH. Install it and try again.');
      await ensureDir(path.dirname(output));
      const args: string[] = ['-y', '-i', input];
      switch (a.operation) {
        case 'trim': {
          if (a.start) args.push('-ss', String(a.start));
          if (a.duration) args.push('-t', String(a.duration));
          args.push('-c', 'copy');
          break;
        }
        case 'extract_audio': args.push('-vn', '-acodec', 'libmp3lame', '-q:a', '3'); break;
        case 'compress_video': args.push('-vcodec', 'libx264', '-crf', '28', '-preset', 'medium'); break;
        case 'gif': args.push('-vf', 'fps=12,scale=680:-1:flags=lanczos', '-loop', '0'); break;
        default: break;
      }
      if (a.args) args.push(...String(a.args).split(/\s+/).filter(Boolean));
      args.push(output);
      const res = await runProcess('ffmpeg', args, { timeoutMs: 600000 });
      if (res.code !== 0) throw new Error(`ffmpeg failed: ${res.stderr.slice(-1200)}`);
      const st = await fsp.stat(output).catch(() => null);
      return { output, bytes: st?.size, human: st ? humanBytes(st.size) : undefined, log: res.stderr.slice(-600) };
    },
  }),
  defineTool({
    name: 'media_audio_info', category: 'Media', risk: 'safe',
    description: 'Inspect a media file with ffprobe: duration, codecs, resolution, bitrate.',
    params: S({ path: pStr('Media file') }, ['path']),
    async run(a, ctx) {
      const file = ctx.resolvePath(a.path);
      const res = await runProcess('ffprobe', ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', file]);
      if (res.code !== 0) throw new Error('ffprobe is not installed or the file is unreadable');
      const data = JSON.parse(res.stdout || '{}');
      return {
        path: file,
        duration: data.format?.duration ? +Number(data.format.duration).toFixed(2) : undefined,
        bitrate: data.format?.bit_rate ? Math.round(Number(data.format.bit_rate) / 1000) : undefined,
        format: data.format?.format_name,
        streams: (data.streams || []).map((s: any) => ({ type: s.codec_type, codec: s.codec_name, width: s.width, height: s.height, sampleRate: s.sample_rate, channels: s.channels })),
      };
    },
  }),
];
