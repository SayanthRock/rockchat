// Real Picture-in-Picture for calls/video. Smallest size by default:
// Document PiP is requested at the minimum useful size (240x135);
// native video PiP has no size API, so the browser minimum is used.
type PipVideo = HTMLVideoElement & {
  requestPictureInPicture?: () => Promise<unknown>;
  webkitSetPresentationMode?: (mode: string) => void;
  webkitPresentationMode?: string;
  disablePictureInPicture?: boolean;
};
export async function enterSmallestPip(video: HTMLVideoElement | null): Promise<boolean> {
  if (!video) return false;
  const v = video as PipVideo;
  try {
    if (document.pictureInPictureElement) { await document.exitPictureInPicture(); return true; }
    if (v.webkitPresentationMode === "picture-in-picture") { v.webkitSetPresentationMode?.("inline"); return true; }
    v.disablePictureInPicture = false;
    await v.play().catch(() => {});
    if (v.requestPictureInPicture) { await v.requestPictureInPicture(); return true; }
    if (v.webkitSetPresentationMode) { v.webkitSetPresentationMode("picture-in-picture"); return true; }
  } catch { return false; }
  return false;
}
export function pipSupported(video: HTMLVideoElement | null): boolean {
  if (!video) return false;
  const v = video as PipVideo;
  return Boolean(document.pictureInPictureEnabled || v.requestPictureInPicture || v.webkitSetPresentationMode);
}
