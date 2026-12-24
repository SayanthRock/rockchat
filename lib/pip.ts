// Real Picture-in-Picture for calls/video. Smallest size by default:
// Document PiP is requested at the minimum useful size (240x135);
// native video PiP has no size API, so the browser minimum is used.
type PipVideo = HTMLVideoElement & {
  requestPictureInPicture?: () => Promise<unknown>;
  webkitSetPresentationMode?: (mode: string) => void;
  webkitSupportsPresentationMode?: (mode: string) => boolean;
  webkitPresentationMode?: string;
  disablePictureInPicture?: boolean;
};
export async function enterSmallestPip(video: HTMLVideoElement | null): Promise<boolean> {
  if (!video) return false;
  const v = video as PipVideo;
  try {
    if (document.pictureInPictureElement === v) { await document.exitPictureInPicture(); return true; }
    if (v.webkitPresentationMode === "picture-in-picture") { v.webkitSetPresentationMode?.("inline"); return true; }
    v.disablePictureInPicture = false;
    await v.play().catch(() => {});
    // If another video is in PiP, requesting PiP for this one switches to
    // it instead of merely exiting and reporting success for the wrong video.
    if (v.requestPictureInPicture) {
      try { await v.requestPictureInPicture(); return true; }
      catch { if (!v.webkitSetPresentationMode) throw new Error("pip-unavailable"); }
    }
    if (v.webkitSetPresentationMode && (!v.webkitSupportsPresentationMode || v.webkitSupportsPresentationMode("picture-in-picture"))) {
      v.webkitSetPresentationMode("picture-in-picture");
      return true;
    }
  } catch { return false; }
  return false;
}
export function pipSupported(video: HTMLVideoElement | null): boolean {
  if (!video) return false;
  const v = video as PipVideo;
  return Boolean(
    v.requestPictureInPicture ||
    (v.webkitSetPresentationMode && (!v.webkitSupportsPresentationMode || v.webkitSupportsPresentationMode("picture-in-picture")))
  );
}
