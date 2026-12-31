// Applies the saved appearance before the first paint so a light-theme user never sees a dark flash.
// A separate file because the Content-Security-Policy does not allow inline scripts.
(function () {
  try {
    var saved = localStorage.getItem('tvmate_theme') || 'system';
    var prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    var light = saved === 'light' || (saved === 'system' && !prefersDark);
    document.documentElement.setAttribute('data-theme', light ? 'light' : 'dark');
  } catch (e) {
    document.documentElement.setAttribute('data-theme', 'dark');
  }
})();
