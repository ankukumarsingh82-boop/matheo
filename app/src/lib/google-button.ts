export const GOOGLE_BUTTON_MAX_WIDTH = 360;

export function getGoogleButtonWidth(container: HTMLElement, maxWidth = GOOGLE_BUTTON_MAX_WIDTH) {
  const availableWidth = container.parentElement?.clientWidth ?? container.clientWidth ?? maxWidth;
  return Math.max(220, Math.min(maxWidth, Math.floor(availableWidth)));
}

export function observeGoogleButtonResize(container: HTMLElement, onResize: () => void) {
  if (typeof ResizeObserver === 'undefined') {
    return () => {};
  }

  let frame = 0;
  const observer = new ResizeObserver(() => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(onResize);
  });

  observer.observe(container);

  return () => {
    cancelAnimationFrame(frame);
    observer.disconnect();
  };
}
