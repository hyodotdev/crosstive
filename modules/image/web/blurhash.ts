// Turns a BlurHash into a small picture, as the format at blurha.sh describes it.

const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz#$%*+,-.:;=?@[]^_{|}~';

/** Decoded placeholders by hash, kept while the page runs. */
const pictures = new Map<string, string | null>();

/** A PNG data URL of the picture `hash` describes, 32 pixels across, or `null` when it is malformed. */
export function blurhashPicture(hash: string): string | null {
  const known = pictures.get(hash);
  if (known !== undefined) return known;
  const picture = draw(hash, 32, 32);
  // Keeps the last 100 hashes.
  if (pictures.size >= 100) pictures.delete(pictures.keys().next().value as string);
  pictures.set(hash, picture);
  return picture;
}

function draw(hash: string, width: number, height: number): string | null {
  const pixels = decode(hash, width, height);
  if (pixels === null || typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (context === null) return null;
  context.putImageData(new ImageData(pixels, width, height), 0, 0);
  return canvas.toDataURL('image/png');
}

/** RGBA bytes, row by row. */
function decode(hash: string, width: number, height: number): Uint8ClampedArray<ArrayBuffer> | null {
  const number = (start: number, end: number): number | null => {
    let value = 0;
    for (let index = start; index < end; index += 1) {
      const digit = DIGITS.indexOf(hash[index]);
      if (digit < 0) return null;
      value = value * 83 + digit;
    }
    return value;
  };
  const linear = (value: number): number => {
    const v = value / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const srgb = (value: number): number => {
    const v = Math.min(Math.max(value, 0), 1);
    return Math.round((v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055) * 255);
  };
  const signedSquare = (value: number): number => Math.sign(value) * value * value;

  if (hash.length < 6) return null;
  const size = number(0, 1);
  const quantized = number(1, 2);
  if (size === null || quantized === null) return null;
  const columns = (size % 9) + 1;
  const rows = Math.floor(size / 9) + 1;
  const dc = number(2, 6);
  if (hash.length !== 4 + 2 * columns * rows || dc === null) return null;
  const maximum = (quantized + 1) / 166;
  const colors = [[linear(dc >> 16), linear((dc >> 8) & 255), linear(dc & 255)]];
  for (let index = 1; index < columns * rows; index += 1) {
    const ac = number(4 + index * 2, 6 + index * 2);
    if (ac === null) return null;
    colors.push(
      [Math.floor(ac / 361), Math.floor(ac / 19) % 19, ac % 19].map((value) => signedSquare((value - 9) / 9) * maximum),
    );
  }
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const rgb = [0, 0, 0];
      for (let row = 0; row < rows; row += 1) {
        const vertical = Math.cos((Math.PI * y * row) / height);
        for (let column = 0; column < columns; column += 1) {
          const basis = Math.cos((Math.PI * x * column) / width) * vertical;
          const color = colors[column + row * columns];
          for (let channel = 0; channel < 3; channel += 1) rgb[channel] += color[channel] * basis;
        }
      }
      const offset = (y * width + x) * 4;
      for (let channel = 0; channel < 3; channel += 1) pixels[offset + channel] = srgb(rgb[channel]);
      pixels[offset + 3] = 255;
    }
  }
  return pixels;
}
