(() => {
  'use strict';

  const nativeScrollIntoView = Element.prototype.scrollIntoView;
  let suppressCardsScrollUntil = 0;

  document.addEventListener('click', (event) => {
    if (!event.target.closest?.('.category-button')) return;
    suppressCardsScrollUntil = performance.now() + 2500;
  }, true);

  Element.prototype.scrollIntoView = function scrollIntoViewWithoutCategoryJump(...args) {
    if (this.id === 'cardsScroll' && performance.now() < suppressCardsScrollUntil) return;
    return nativeScrollIntoView.apply(this, args);
  };
})();
