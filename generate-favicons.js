import fs from "fs";
import path from "path";
import sharp from "sharp";

async function generateFavicons() {
  const sourceSvg = path.join(process.cwd(), "logo-source.svg");
  const publicDir = path.join(process.cwd(), "public");

  if (!fs.existsSync(publicDir)) {
    fs.mkdirSync(publicDir, { recursive: true });
  }

  const sizes = {
    "favicon-16x16.png": 16,
    "favicon-32x32.png": 32,
    "favicon-48x48.png": 48,
    "apple-touch-icon.png": 180,
    "android-chrome-192x192.png": 192,
    "android-chrome-512x512.png": 512,
  };

  const pngBuffers = {};

  for (const [filename, size] of Object.entries(sizes)) {
    const outputPath = path.join(publicDir, filename);
    console.log(`Generating ${filename} (${size}x${size})...`);
    
    // Read the SVG source and convert to resized PNG with Sharp
    const buffer = await sharp(sourceSvg)
      .resize(size, size)
      .png()
      .toBuffer();
    
    fs.writeFileSync(outputPath, buffer);
    pngBuffers[size] = buffer;
  }

  // Generate multi-resolution favicon.ico containing 16x16, 32x32, and 48x48 PNGs
  const icoSizes = [16, 32, 48];
  const icoPath = path.join(publicDir, "favicon.ico");
  console.log("Generating multi-resolution favicon.ico...");

  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // Reserved
  header.writeUInt16LE(1, 2); // Type (1 = ICO)
  header.writeUInt16LE(icoSizes.length, 4); // Number of images

  const directories = [];
  const dataBuffers = [];
  let currentOffset = 6 + icoSizes.length * 16;

  for (const size of icoSizes) {
    const pngBuffer = pngBuffers[size];
    const dir = Buffer.alloc(16);
    
    dir.writeUInt8(size, 0); // Width
    dir.writeUInt8(size, 1); // Height
    dir.writeUInt8(0, 2); // Color palette
    dir.writeUInt8(0, 3); // Reserved
    dir.writeUInt16LE(1, 4); // Color planes
    dir.writeUInt16LE(32, 6); // Bits per pixel
    dir.writeUInt32LE(pngBuffer.length, 8); // Size of image data
    dir.writeUInt32LE(currentOffset, 12); // Offset to image data

    directories.push(dir);
    dataBuffers.push(pngBuffer);
    currentOffset += pngBuffer.length;
  }

  const icoBuffer = Buffer.concat([header, ...directories, ...dataBuffers]);
  fs.writeFileSync(icoPath, icoBuffer);
  console.log("All favicons and favicon.ico generated successfully!");
}

generateFavicons().catch((err) => {
  console.error("Favicon generation failed:", err);
  process.exit(1);
});
