export function useImeGuard() {
  let composing = false;
  let endedAt = -Infinity;
  const onCompositionStart = () => {
    composing = true;
  };
  const onCompositionEnd = () => {
    composing = false;
    endedAt = Date.now();
  };
  const isImeKey = (event: KeyboardEvent) => {
    // Some IMEs end composition before the confirming Enter keydown,
    // with neither isComposing nor keyCode 229 set on that event.
    return (
      composing ||
      event.isComposing ||
      event.keyCode === 229 ||
      (event.key === 'Enter' && Date.now() - endedAt < 100)
    );
  };
  return { onCompositionStart, onCompositionEnd, isImeKey };
}
