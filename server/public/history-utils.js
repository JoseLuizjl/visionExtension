(function (global) {
  function canCopyImage(imageUrl, isCopying) {
    return Boolean(imageUrl) && !isCopying;
  }

  const api = { canCopyImage };
  global.HistoryUtils = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof globalThis === 'undefined' ? this : globalThis);
