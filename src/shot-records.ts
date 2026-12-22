const key = 'ata.one-shot.v1';
type RecordBook = Record<number, number[]>;
let memory: RecordBook = {};
export function read(): RecordBook {
  try {
    const book = JSON.parse(localStorage.getItem(key) || '{}');
    if (book && typeof book === 'object') return book;
  } catch { /* Private browsing */ }
  return memory;
}
export function clearOneShot() {
  memory = {};
  try { localStorage.removeItem(key); } catch { /* Storage unavailable */ }
}
export function saveBook(book: RecordBook) {
  memory = book;
  try { localStorage.setItem(key,JSON.stringify(book)); } catch { /* Session only */ }
}
