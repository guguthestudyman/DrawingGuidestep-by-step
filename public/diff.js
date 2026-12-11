export function diffPixels(previous, current, width, height, options = {}) {
  const radius = options.radius ?? 4;
  const threshold = options.threshold ?? 180;
  const pixelCount = width * height;

  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    previous.length !== pixelCount * 4 ||
    current.length !== pixelCount * 4
  ) {
    throw new RangeError("Pixel buffers must match the specified image dimensions.");
  }
  if (!Number.isInteger(radius) || radius < 0 || radius > 8) {
    throw new RangeError("Dilation radius must be an integer from 0 to 8.");
  }

  const sourceMask = new Uint8Array(pixelCount);
  for (let pixel = 0; pixel < pixelCount; pixel += 1) {
    const offset = pixel * 4;
    const luminance =
      0.299 * previous[offset] +
      0.587 * previous[offset + 1] +
      0.114 * previous[offset + 2];
    sourceMask[pixel] = luminance < threshold ? 1 : 0;
  }

  const horizontal = new Uint8Array(pixelCount);
  for (let y = 0; y < height; y += 1) {
    let active = 0;
    for (let x = 0; x <= Math.min(radius, width - 1); x += 1) {
      active += sourceMask[y * width + x];
    }

    for (let x = 0; x < width; x += 1) {
      horizontal[y * width + x] = active > 0 ? 1 : 0;
      const leaving = x - radius;
      const entering = x + radius + 1;
      if (leaving >= 0) active -= sourceMask[y * width + leaving];
      if (entering < width) active += sourceMask[y * width + entering];
    }
  }

  const dilated = new Uint8Array(pixelCount);
  for (let x = 0; x < width; x += 1) {
    let active = 0;
    for (let y = 0; y <= Math.min(radius, height - 1); y += 1) {
      active += horizontal[y * width + x];
    }

    for (let y = 0; y < height; y += 1) {
      dilated[y * width + x] = active > 0 ? 1 : 0;
      const leaving = y - radius;
      const entering = y + radius + 1;
      if (leaving >= 0) active -= horizontal[leaving * width + x];
      if (entering < height) active += horizontal[entering * width + x];
    }
  }

  const output = new Uint8ClampedArray(pixelCount * 4);
  for (let pixel = 0; pixel < pixelCount; pixel += 1) {
    const offset = pixel * 4;
    const luminance =
      0.299 * current[offset] +
      0.587 * current[offset + 1] +
      0.114 * current[offset + 2];
    if (luminance < threshold) {
      const color = dilated[pixel] ? 0 : 229;
      output[offset] = color;
      output[offset + 1] = dilated[pixel] ? 0 : 57;
      output[offset + 2] = dilated[pixel] ? 0 : 53;
    } else {
      output[offset] = 255;
      output[offset + 1] = 255;
      output[offset + 2] = 255;
    }
    output[offset + 3] = 255;
  }

  return output;
}

export async function makeDifferenceImage(previousSource, currentSource, size = 1024) {
  const [previousImage, currentImage] = await Promise.all([
    loadImage(previousSource),
    loadImage(currentSource),
  ]);
  const previousCanvas = imageToCanvas(previousImage, size);
  const currentCanvas = imageToCanvas(currentImage, size);
  const previousPixels = previousCanvas
    .getContext("2d", { willReadFrequently: true })
    .getImageData(0, 0, size, size).data;
  const currentContext = currentCanvas.getContext("2d", { willReadFrequently: true });
  const currentPixels = currentContext.getImageData(0, 0, size, size);
  currentPixels.data.set(
    diffPixels(previousPixels, currentPixels.data, size, size, { radius: 4 }),
  );
  currentContext.putImageData(currentPixels, 0, 0);
  return currentCanvas.toDataURL("image/png");
}

function loadImage(source) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Não foi possível carregar uma imagem gerada."));
    image.src = source;
  });
}

function imageToCanvas(image, size) {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.fillStyle = "#fff";
  context.fillRect(0, 0, size, size);
  const scale = Math.min(size / image.width, size / image.height);
  const width = image.width * scale;
  const height = image.height * scale;
  context.drawImage(image, (size - width) / 2, (size - height) / 2, width, height);
  return canvas;
}
