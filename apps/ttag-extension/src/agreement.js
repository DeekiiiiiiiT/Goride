/** The person's yes to what the reader collects. Kept in this browser only. */
export const AGREE_PAGE = 'src/agree.html';
const KEY = 'roamTtagAgreed';
/** Raise this when what the reader collects or does with it changes, so people are asked again. */
const VERSION = 1;

export async function hasAgreed() {
  const saved = (await chrome.storage.local.get(KEY))[KEY];
  return saved?.version === VERSION;
}

export async function saveAgreed() {
  await chrome.storage.local.set({ [KEY]: { version: VERSION, at: new Date().toISOString() } });
}

export async function clearAgreed() {
  await chrome.storage.local.remove(KEY);
}
