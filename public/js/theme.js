// Runs before the page draws, so a learner who chose Dark never sees a flash of light.
// The account holds the real choice; this browser keeps a copy so it is known before anything loads.
(function applySavedTheme() {
  try {
    if (localStorage.getItem('theme') === 'dark') {
      document.documentElement.dataset.theme = 'dark';
      document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', 'dark');
    }
  } catch { /* storage blocked: stay light */ }
}());
