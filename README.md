# A Christmas to Remember

## Photo gallery image pipeline

Keep the full-resolution source photographs in `assets/photos/originals/`. The original files remain untouched and are ignored by Git so the 933 MB source collection does not have to be uploaded to the website repository. The generated thumbnails, optimized viewing images, and `assets/photos/photos.json` are the files the gallery needs in production.

Requirements: Node.js 20 or later.

1. Add JPG, JPEG, PNG, or WEBP files to `assets/photos/originals/`.
2. Install the build dependency once with `npm install`.
3. Build the images and update the manifest with `npm run optimize:photos`.
4. Add captions or categories to the matching photo objects in `assets/photos/photos.json` if wanted. Running the optimizer again preserves this metadata.
5. Commit and push the website and generated files:

   ```powershell
   git add index.html style.css script.js package.json package-lock.json scripts assets/audio assets/photos/photos.json assets/photos/thumbnails assets/photos/optimized
   git commit -m "Update Christmas photo gallery"
   git push
   ```

6. After the first push, open **Settings → Pages** and set the build and deployment source to **GitHub Actions**. The `.github/workflows/pages.yml` workflow deploys the site on pushes to `main`.

The build scans filenames in natural order, keeps originals in place, fingerprints derivative filenames from source content, and skips image conversions already generated for unchanged files. It makes 400 px WebP thumbnails, responsive 800/1600 px WebP and AVIF viewing images (never enlarging smaller originals), and tiny blurred placeholders. If the `originals/` directory has no photos, it can also process supported image files directly in `assets/photos/` for compatibility with an existing photo folder.

The browser fetches the manifest with `cache: "no-cache"`; image derivatives use content-fingerprinted names so updated photos receive new URLs. GitHub Pages does not expose per-file cache-header configuration, so the application uses revalidation for its manifest and immutable-style URLs for versioned images.

For local preview, use VS Code Live Server or run `npx serve .`. A `file://` page cannot fetch the manifest in browsers that enforce local-file origin restrictions.

## Background music

The player attempts to start `assets/audio/Background Music.mp3` on page load; browsers may block audible autoplay until the visitor interacts with the page. The header toggle can pause and resume the track. Keep the audio file in the repository and include `assets/audio/` when deploying. Only publish recordings you have permission to distribute.
