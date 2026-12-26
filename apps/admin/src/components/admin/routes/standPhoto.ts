const HOME = (import.meta.env.VITE_PARTNERS_MEDIA || "https://media.roamfleet.co").replace(/\/+$/, "");
export const standPhotoUrl = (key: string) => `${HOME}/${key.split("/").map(encodeURIComponent).join("/")}`;

/** Drawn afresh and smaller: the place and time a camera hides in a photo aren't in it. */
export async function smallPhoto(file: File, most = 1280): Promise<string> {
  let picture: ImageBitmap;
  try { picture = await createImageBitmap(file); } catch { throw new Error("That photo can't be opened. Choose another one"); }
  const by = Math.min(1, most / Math.max(picture.width, picture.height)), canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(picture.width * by)); canvas.height = Math.max(1, Math.round(picture.height * by));
  canvas.getContext("2d")!.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  return canvas.toDataURL("image/jpeg", 0.8);
}
