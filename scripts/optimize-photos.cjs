#!/usr/bin/env node
"use strict";

const crypto = require("node:crypto");
const { createReadStream } = require("node:fs");
const fs = require("node:fs/promises");
const path = require("node:path");
const sharp = require("sharp");

const PROJECT_ROOT = path.resolve(__dirname, "..");
const PHOTO_ROOT = path.join(PROJECT_ROOT, "assets", "photos");
const ORIGINALS_DIR = path.join(PHOTO_ROOT, "originals");
const MANIFEST_PATH = path.join(PHOTO_ROOT, "photos.json");
const SUPPORTED = new Set([".jpg", ".jpeg", ".png", ".webp"]);
const VIEW_WIDTHS = [800, 1600];
const THUMB_WIDTH = 400;
const PIPELINE_VERSION = "v1";

function naturalCompare(left, right) {
  return left.localeCompare(right, undefined, { numeric: true, sensitivity: "base" });
}

function outputStem(filename, digest) {
  const base = path.parse(filename).name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64) || "memory";
  return `${base}-${digest.slice(0, 12)}`;
}

async function readExistingMetadata() {
  try {
    const content = (await fs.readFile(MANIFEST_PATH, "utf8")).replace(/^\uFEFF/, "");
    const manifest = JSON.parse(content);
    const records = Array.isArray(manifest) ? manifest : manifest.photos;
    if (!Array.isArray(records)) throw new Error("The existing manifest must have a photos array.");
    return new Map(records
      .filter((record) => record && typeof record.filename === "string")
      .map((record) => [record.filename, record]));
  } catch (error) {
    if (error.code === "ENOENT") return new Map();
    throw new Error(`Could not read existing metadata in ${MANIFEST_PATH}: ${error.message}`);
  }
}

async function imageFiles(directory) {
  const entries = await fs.readdir(directory, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && SUPPORTED.has(path.extname(entry.name).toLowerCase()))
    .map((entry) => entry.name)
    .sort(naturalCompare);
}

async function digestFile(filePath) {
  const hash = crypto.createHash("sha256");
  hash.update(PIPELINE_VERSION);
  for await (const chunk of createReadStream(filePath)) {
    hash.update(chunk);
  }
  return hash.digest("hex");
}

async function writeImageIfMissing(filePath, pipeline) {
  try {
    await fs.access(filePath);
    return false;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }

  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const temporaryPath = `${filePath}.${process.pid}.tmp`;
  try {
    await pipeline.toFile(temporaryPath);
    await fs.rename(temporaryPath, filePath);
    return true;
  } catch (error) {
    await fs.rm(temporaryPath, { force: true });
    throw error;
  }
}

function relativeToPhotoRoot(filePath) {
  return path.relative(PHOTO_ROOT, filePath).split(path.sep).join("/");
}

async function buildPhoto(sourcePath, sourceRelativePath, previous) {
  const filename = path.basename(sourcePath);
  const digest = await digestFile(sourcePath);
  const stem = outputStem(filename, digest);
  const metadata = await sharp(sourcePath, { failOn: "error" }).metadata();
  if (!metadata.width || !metadata.height) throw new Error(`Image has no readable dimensions: ${filename}`);

  const swapsDimensions = [5, 6, 7, 8].includes(metadata.orientation);
  const sourceWidth = swapsDimensions ? metadata.height : metadata.width;
  const sourceHeight = swapsDimensions ? metadata.width : metadata.height;
  const thumbnailRelative = `thumbnails/${stem}-${Math.min(sourceWidth, THUMB_WIDTH)}.webp`;
  const thumbnailPath = path.join(PHOTO_ROOT, ...thumbnailRelative.split("/"));

  await writeImageIfMissing(
    thumbnailPath,
    sharp(sourcePath, { failOn: "error" })
      .rotate()
      .resize({ width: THUMB_WIDTH, withoutEnlargement: true })
      .webp({ quality: 70, effort: 4 })
  );

  const viewWidths = [...new Set([
    ...VIEW_WIDTHS.filter((width) => width < sourceWidth),
    Math.min(sourceWidth, VIEW_WIDTHS[VIEW_WIDTHS.length - 1])
  ])].sort((left, right) => left - right);
  const variants = { webp: [], avif: [] };

  for (const width of viewWidths) {
    const height = Math.max(1, Math.round(sourceHeight * width / sourceWidth));
    const webpRelative = `optimized/${stem}-${width}.webp`;
    const webpPath = path.join(PHOTO_ROOT, ...webpRelative.split("/"));
    await writeImageIfMissing(
      webpPath,
      sharp(sourcePath, { failOn: "error" })
        .rotate()
        .resize({ width, withoutEnlargement: true })
        .webp({ quality: 82, effort: 4 })
    );
    variants.webp.push({ src: webpRelative, width, height });

    const avifRelative = `optimized/${stem}-${width}.avif`;
    const avifPath = path.join(PHOTO_ROOT, ...avifRelative.split("/"));
    await writeImageIfMissing(
      avifPath,
      sharp(sourcePath, { failOn: "error" })
        .rotate()
        .resize({ width, withoutEnlargement: true })
        .avif({ quality: 55, effort: 3 })
    );
    variants.avif.push({ src: avifRelative, width, height });
  }

  const placeholderBuffer = await sharp(sourcePath, { failOn: "error" })
    .rotate()
    .resize({ width: 24, height: 24, fit: "inside", withoutEnlargement: true })
    .blur(5)
    .webp({ quality: 28, effort: 2 })
    .toBuffer();
  const outputSizes = await Promise.all(
    [
      thumbnailPath,
      ...Object.values(variants).flatMap((formats) =>
        formats.map((variant) => path.join(PHOTO_ROOT, ...variant.src.split("/")))
      )
    ]
      .map(async (filePath) => (await fs.stat(filePath)).size)
  );

  const record = {
    filename,
    original: sourceRelativePath,
    version: digest.slice(0, 12),
    width: sourceWidth,
    height: sourceHeight,
    thumbnail: thumbnailRelative,
    placeholder: `data:image/webp;base64,${placeholderBuffer.toString("base64")}`,
    optimized: {
      webp: {
        src: variants.webp[variants.webp.length - 1].src,
        srcset: variants.webp
      },
      avif: {
        src: variants.avif[variants.avif.length - 1].src,
        srcset: variants.avif
      }
    },
    generatedBytes: outputSizes.reduce((sum, size) => sum + size, 0)
  };

  for (const field of ["caption", "category"]) {
    if (typeof previous[field] === "string" && previous[field].trim()) {
      record[field] = previous[field].trim();
    }
  }
  return record;
}

async function main() {
  const previousMetadata = await readExistingMetadata();
  let sourceDirectory = ORIGINALS_DIR;
  let filenames;

  try {
    filenames = await imageFiles(sourceDirectory);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    filenames = [];
  }
  if (!filenames.length) {
    sourceDirectory = PHOTO_ROOT;
    filenames = await imageFiles(sourceDirectory);
  }
  if (!filenames.length) {
    throw new Error(`No JPG, JPEG, PNG, or WEBP photographs found in ${ORIGINALS_DIR} or ${PHOTO_ROOT}.`);
  }

  const photos = [];
  for (const [index, filename] of filenames.entries()) {
    const sourcePath = path.join(sourceDirectory, filename);
    const sourceRelativePath = relativeToPhotoRoot(sourcePath);
    const record = await buildPhoto(sourcePath, sourceRelativePath, previousMetadata.get(filename) || {});
    photos.push(record);
    console.log(`[${index + 1}/${filenames.length}] ${filename}`);
  }

  const temporaryManifest = `${MANIFEST_PATH}.${process.pid}.tmp`;
  await fs.writeFile(temporaryManifest, `${JSON.stringify({ photos }, null, 2)}\n`, "utf8");
  await fs.rename(temporaryManifest, MANIFEST_PATH);
  const generatedBytes = photos.reduce((sum, photo) => sum + photo.generatedBytes, 0);
  console.log(`\nOptimized ${photos.length} photographs.`);
  console.log(`Generated thumbnails and responsive WebP/AVIF images: ${(generatedBytes / 1024 / 1024).toFixed(1)} MiB.`);
  console.log(`Manifest: ${path.relative(PROJECT_ROOT, MANIFEST_PATH)}`);
}

main().catch((error) => {
  console.error(`Photo optimization failed: ${error.stack || error.message}`);
  process.exitCode = 1;
});
