// Keep the top layer and focus trap until the exit animation has finished.
export async function dismissPopup(element: HTMLElement) {
  if (element.classList.contains('closing')) return;
  element.classList.add('closing');
  element.inert = true;
  await Promise.allSettled(element.getAnimations().map(animation => animation.finished));
  if (element instanceof HTMLDialogElement) element.close();
  else element.remove();
}

export function showPopup(dialog: HTMLDialogElement) {
  dialog.oncancel = event => {
    event.preventDefault();
    void dismissPopup(dialog);
  };
  dialog.showModal();
}
