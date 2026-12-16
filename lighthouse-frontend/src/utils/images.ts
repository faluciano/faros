// Wikimedia only serves thumbnails at fixed widths; 500px covers the 300px
// popup and the list cards on high-density screens at a fraction of the
// original file size.
const THUMBNAIL_WIDTH = 500;
const IMAGE_HOSTS = new Set(["commons.wikimedia.org", "upload.wikimedia.org", "thumb.wikimedia.org"]);
const THUMBNAIL_EXTENSIONS = /\.(jpe?g|png|gif|webp)$/i;
const UPLOAD_COMMONS_PATH =
  /^\/wikipedia\/commons\/(?:thumb\/)?([0-9a-f])\/(\1[0-9a-f])\/([^/]+)(?:\/[^/]+)?$/;

// Returns the URLs to try in order for a stored lighthouse image: a right-sized
// thumbnail first where one can be derived, then fallbacks. An empty list
// means there is no real photo and the caller should draw its placeholder.
export const getLighthouseImageCandidates = (image: string): string[] => {
  if (!image) {
    return [];
  }

  let url: URL;
  try {
    url = new URL(image);
  } catch {
    return [];
  }
  if (url.protocol !== "https:") {
    return [];
  }
  // Photos only come from Wikimedia. Everything else in the dataset is a
  // placeholder service or a link to a web page, not an image, and the
  // Content-Security-Policy in public/_headers allows only these hosts.
  if (!IMAGE_HOSTS.has(url.hostname)) {
    return [];
  }

  if (url.hostname === "commons.wikimedia.org" && url.pathname.includes("/Special:FilePath/")) {
    const thumbnail = new URL(url);
    thumbnail.searchParams.set("width", String(THUMBNAIL_WIDTH));
    return [thumbnail.toString(), image];
  }

  if (url.hostname === "upload.wikimedia.org" || url.hostname === "thumb.wikimedia.org") {
    const match = UPLOAD_COMMONS_PATH.exec(url.pathname);
    if (match) {
      const [, first, second, file] = match;
      const redirectUrl = `https://commons.wikimedia.org/wiki/Special:FilePath/${file}?width=${THUMBNAIL_WIDTH}`;
      if (THUMBNAIL_EXTENSIONS.test(file)) {
        // Wikimedia serves resized thumbnails via thumb.wikimedia.org and
        // rate-limits direct upload.wikimedia.org requests. Fall back to
        // Special:FilePath (which handles originals narrower than 500px) and
        // finally to the stored URL.
        const candidates = [
          `https://thumb.wikimedia.org/wikipedia/commons/thumb/${first}/${second}/${file}/${THUMBNAIL_WIDTH}px-${file}`,
          redirectUrl,
        ];
        if (!candidates.includes(image)) {
          candidates.push(image);
        }
        return candidates;
      }
      // Browsers cannot show formats such as TIFF. Commons converts them
      // when asked for a width, so go through its file redirect instead.
      return [redirectUrl];
    }
  }

  return [image];
};

// Only link out to http(s) pages; stored attribution URLs come from imported data.
export const getSafeExternalUrl = (value: string): string | null => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
};
