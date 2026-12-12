// Lets the user move and enlarge a picture behind a frame.

const MAX_ZOOM = 4;

const STYLE = `
  dialog { box-sizing: border-box; width: 100vw; height: 100dvh; max-width: none; max-height: none;
    margin: 0; padding: 20px; border: 0; background: #000; color: #fff; }
  dialog[open] { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 24px; }
  canvas { border-radius: 4px; outline: 2px solid #fff; cursor: grab; touch-action: none; }
  input { width: min(320px, 100%); accent-color: #fff; }
  div { display: flex; gap: 32px; }
  button { width: 56px; height: 56px; border: 0; border-radius: 28px; background: #333; color: #fff; font-size: 22px; cursor: pointer; }
  button[value] { background: #fff; color: #000; }
`;

/** Returns the part in the frame as a JPEG, or `null` when the user gave up. */
export async function crop(picture: ImageBitmap, ratio: number): Promise<Blob | null> {
  const host = document.createElement('div');
  // Its own tree, so neither the app's styles nor these reach the other.
  const root = host.attachShadow({mode: 'open'});
  root.innerHTML = `<style>${STYLE}</style>
    <dialog aria-label="Crop">
      <canvas></canvas>
      <input type="range" min="1" max="${MAX_ZOOM}" step="0.01" value="1" aria-label="Zoom">
      <div><button type="button" aria-label="Cancel">✕</button><button type="button" value="crop" aria-label="Crop">✓</button></div>
    </dialog>`;
  const dialog = root.querySelector('dialog')!;
  const frame = root.querySelector('canvas')!;
  const zoom = root.querySelector('input')!;
  const [cancel, accept] = root.querySelectorAll('button');

  const width = Math.min(innerWidth - 40, (innerHeight - 220) * ratio, 560);
  frame.style.width = `${width}px`;
  frame.width = Math.round(width * devicePixelRatio);
  frame.height = Math.max(1, Math.round(frame.width / ratio));

  // The middle of the frame, in the picture's pixels.
  const middle = {x: picture.width / 2, y: picture.height / 2};
  const visible = () => {
    const part = Math.min(picture.width, picture.height * ratio) / zoom.valueAsNumber;
    const size = {width: part, height: part / ratio};
    middle.x = Math.min(Math.max(middle.x, size.width / 2), picture.width - size.width / 2);
    middle.y = Math.min(Math.max(middle.y, size.height / 2), picture.height - size.height / 2);
    return {x: middle.x - size.width / 2, y: middle.y - size.height / 2, ...size};
  };
  const draw = (canvas: HTMLCanvasElement) => {
    const part = visible();
    const context = canvas.getContext('2d')!;
    context.drawImage(
      picture,
      part.x,
      part.y,
      part.width,
      part.height,
      0,
      0,
      canvas.width,
      canvas.height,
    );
  };

  zoom.oninput = () => draw(frame);
  frame.onpointerdown = (event) => frame.setPointerCapture(event.pointerId);
  frame.onpointermove = (event) => {
    if (frame.hasPointerCapture(event.pointerId)) {
      const pixels = visible().width / width;
      middle.x -= event.movementX * pixels;
      middle.y -= event.movementY * pixels;
      draw(frame);
    }
  };

  document.body.append(host);
  dialog.showModal();
  draw(frame);
  const accepted = await new Promise<boolean>((resolve) => {
    accept.onclick = () => resolve(true);
    cancel.onclick = () => resolve(false);
    // The Escape key.
    dialog.oncancel = () => resolve(false);
  });
  let blob: Blob | null = null;
  if (accepted) {
    const part = visible();
    const output = document.createElement('canvas');
    output.width = Math.max(1, Math.round(part.width));
    output.height = Math.max(1, Math.round(part.height));
    draw(output);
    blob = await new Promise<Blob | null>((resolve) => output.toBlob(resolve, 'image/jpeg', 0.9));
  }
  host.remove();
  picture.close();
  return blob;
}
