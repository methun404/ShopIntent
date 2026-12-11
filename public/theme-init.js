// Applies the saved theme before first paint (external file: CSP forbids inline scripts).
(function () {
  try {
    var t = localStorage.getItem('si:theme') || 'system';
    var light = t === 'light' || (t === 'system' && matchMedia('(prefers-color-scheme: light)').matches);
    if (light) document.documentElement.setAttribute('data-theme', 'light');
  } catch (e) {}
})();
