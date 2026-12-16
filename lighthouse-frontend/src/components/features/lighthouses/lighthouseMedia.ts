import { ApiRequestError } from "../../../utils/api";
import { getLighthouseImageCandidates } from "../../../utils/images";

// Official Wikimedia thumbnail step large enough for full-screen viewing on
// phones and desktop screens without fetching multi-megabyte raw uploads first.
const FULLSCREEN_IMAGE_WIDTH = 1280;
const IMAGE_HOSTS = new Set(["commons.wikimedia.org", "upload.wikimedia.org", "thumb.wikimedia.org"]);
const BROWSER_IMAGE_EXTENSIONS = /\.(jpe?g|png|gif|webp)$/i;
const UPLOAD_COMMONS_PATH =
  /^\/wikipedia\/commons\/(?:thumb\/)?([0-9a-f])\/(\1[0-9a-f])\/([^/]+)(?:\/[^/]+)?$/;

export const copyTextToClipboard = async (text: string): Promise<boolean> => {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to the textarea copy path when Clipboard API is blocked.
    }
  }

  if (typeof document === "undefined" || !document.body) {
    return false;
  }

  const activeElement = document.activeElement as HTMLElement | null;
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.left = "-9999px";
  textarea.style.top = "0";
  textarea.style.opacity = "0";
  textarea.style.fontSize = "16px";
  document.body.appendChild(textarea);

  try {
    textarea.focus({ preventScroll: true });
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    document.body.removeChild(textarea);
    activeElement?.focus?.({ preventScroll: true });
  }
};

// Returns high-resolution URLs to try in order for the full-screen viewer,
// staying strictly within the Wikimedia hosts allowed by our CSP and falling
// back to the standard popup thumbnail candidates if needed.
export const getFullScreenImageCandidates = (image: string): string[] => {
  const fallbackCandidates = getLighthouseImageCandidates(image);
  if (fallbackCandidates.length === 0) {
    return [];
  }

  let url: URL;
  try {
    url = new URL(image);
  } catch {
    return fallbackCandidates;
  }
  if (url.protocol !== "https:" || !IMAGE_HOSTS.has(url.hostname)) {
    return [];
  }

  const ordered: string[] = [];
  const pushUnique = (candidate: string) => {
    if (candidate && !ordered.includes(candidate)) {
      ordered.push(candidate);
    }
  };

  if (
    url.hostname === "commons.wikimedia.org" &&
    url.pathname.includes("/Special:FilePath/")
  ) {
    const highRes = new URL(url);
    highRes.searchParams.set("width", String(FULLSCREEN_IMAGE_WIDTH));
    pushUnique(highRes.toString());
    pushUnique(image);
  } else if (url.hostname === "upload.wikimedia.org" || url.hostname === "thumb.wikimedia.org") {
    const match = UPLOAD_COMMONS_PATH.exec(url.pathname);
    if (match) {
      const [, first, second, file] = match;
      const redirectUrl = `https://commons.wikimedia.org/wiki/Special:FilePath/${file}?width=${FULLSCREEN_IMAGE_WIDTH}`;
      if (BROWSER_IMAGE_EXTENSIONS.test(file)) {
        pushUnique(
          `https://thumb.wikimedia.org/wikipedia/commons/thumb/${first}/${second}/${file}/${FULLSCREEN_IMAGE_WIDTH}px-${file}`,
        );
        pushUnique(redirectUrl);
        pushUnique(image);
      } else {
        pushUnique(redirectUrl);
      }
    } else {
      pushUnique(image);
    }
  } else {
    pushUnique(image);
  }

  for (const candidate of fallbackCandidates) {
    pushUnique(candidate);
  }

  return ordered;
};

export interface ActionErrorResult {
  message: string;
  isAlreadyVisitedConflict: boolean;
}

export const formatLighthouseActionError = (
  error: unknown,
  fallbackMessage: string,
): ActionErrorResult => {
  if (error instanceof ApiRequestError) {
    if (error.status === 401) {
      return {
        message: "Your session expired. Sign in again to save changes.",
        isAlreadyVisitedConflict: false,
      };
    }
    if (error.status === 409) {
      return {
        message: "This lighthouse is already marked as visited.",
        isAlreadyVisitedConflict: true,
      };
    }
    if (error.status === 400 && error.message.trim()) {
      return {
        message: error.message.trim(),
        isAlreadyVisitedConflict: false,
      };
    }
    return {
      message: fallbackMessage,
      isAlreadyVisitedConflict: false,
    };
  }

  if (error instanceof TypeError) {
    return {
      message: "Couldn't reach Faros. Check your connection and try again.",
      isAlreadyVisitedConflict: false,
    };
  }

  return {
    message: fallbackMessage,
    isAlreadyVisitedConflict: false,
  };
};
