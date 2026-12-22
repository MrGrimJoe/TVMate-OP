// Receives the Google sign-in result and hands it to the TVmate OP window, then closes.
// It lives in its own file because the site's Content-Security-Policy does not allow inline scripts.
(function () {
  var hash = window.location.hash.replace(/^#/, '');
  // Take the token out of the address bar and history straight away.
  try { window.history.replaceState(null, '', window.location.pathname); } catch (e) {}
  try {
    var channel = new BroadcastChannel('tvmate-oauth');
    channel.postMessage({ hash: hash });
    channel.close();
  } catch (e) {}
  try {
    if (window.opener) window.opener.postMessage({ type: 'tvmate-oauth', hash: hash }, window.location.origin);
  } catch (e) {}
  setTimeout(function () { window.close(); }, 200);
})();
