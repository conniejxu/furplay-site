// Frame-buster: a meta Content-Security-Policy can't set frame-ancestors, so this page refuses to
// work inside someone else's frame (clickjacking). It tries to move the top window here; browsers
// that block that (Chrome does without a tap) get a blank page with one link that opens Furplay itself.
if (window.top !== window.self) {
  document.documentElement.style.display = 'none';
  try { window.top.location = window.location; } catch (e) { /* blocked: fall through to the link */ }
  document.addEventListener('DOMContentLoaded', function () {
    document.body.replaceChildren();
    var a = document.createElement('a');
    a.href = window.location.href;
    a.target = '_top';
    a.rel = 'noopener';
    a.textContent = 'Open Furplay';
    document.body.appendChild(a);
    document.documentElement.style.display = '';
  });
}
